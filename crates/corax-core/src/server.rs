use std::{convert::Infallible, sync::Arc};

use anyhow::Result;
use axum::{
    extract::State,
    http::StatusCode,
    response::{
        sse::{Event, KeepAlive, Sse},
        IntoResponse, Response,
    },
    routing::{get, post},
    Json, Router,
};
use futures_util::StreamExt;
use serde_json::{json, Value};
use tower_http::cors::CorsLayer;

use crate::{
    config::Config,
    personas::Registry,
    profiles,
    providers::{OpenAiProvider, StreamItem},
};

struct AppState {
    deepseek: OpenAiProvider,
    local: OpenAiProvider,
    personas: Registry,
}

pub async fn serve(config: Config) -> Result<()> {
    if config.deepseek_key.is_none() {
        tracing::warn!("DEEPSEEK_API_KEY is not set; DeepSeek profiles will return 502");
    }

    let personas = Registry::load();
    tracing::info!(
        "personas: {} cards, {} modes",
        personas.cards.len(),
        personas.modes.len()
    );

    let state = Arc::new(AppState {
        deepseek: OpenAiProvider::new(
            "deepseek",
            config.deepseek_base.clone(),
            config.deepseek_key.clone(),
        ),
        local: OpenAiProvider::new("local", config.local_base.clone(), None),
        personas,
    });

    let app = Router::new()
        .route("/health", get(health))
        .route("/v1/models", get(models))
        .route("/v1/chat/completions", post(chat))
        .route("/admin/personas", get(admin_personas))
        .layer(CorsLayer::permissive())
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    tracing::info!("Corax gateway listening on http://{}", config.bind);

    axum::serve(listener, app).await?;
    Ok(())
}

async fn health() -> Json<Value> {
    Json(json!({
        "ok": true,
        "service": "corax",
        "version": env!("CARGO_PKG_VERSION"),
    }))
}

async fn models() -> Json<Value> {
    Json(profiles::models_json())
}

async fn admin_personas(State(state): State<Arc<AppState>>) -> Json<Value> {
    Json(state.personas.json())
}

async fn chat(State(state): State<Arc<AppState>>, Json(body): Json<Value>) -> Response {
    let requested = body
        .get("model")
        .and_then(Value::as_str)
        .unwrap_or("corax/chat")
        .to_string();

    let Some(profile) = profiles::resolve(&requested) else {
        return error(StatusCode::BAD_REQUEST, format!("unknown model: {requested}"));
    };

    let wants_stream = body
        .get("stream")
        .and_then(Value::as_bool)
        .unwrap_or(false);

    let mut upstream = body;
    upstream["model"] = json!(profile.upstream);

    if upstream.get("temperature").is_none() {
        upstream["temperature"] = json!(profile.temperature);
    }

    // Persona layer: the card's prompt wins when a card is bound to the profile,
    // otherwise the profile's built-in prompt is used. The card is data, so it
    // can style the voice but cannot override approvals or tool policy.
    let system = state
        .personas
        .card(card_for_profile(profile.id))
        .and_then(|card| card.prompt.get("system"))
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .unwrap_or(profile.system);

    if !system.is_empty() {
        let mut messages = upstream
            .get("messages")
            .and_then(Value::as_array)
            .cloned()
            .unwrap_or_default();

        if let Some(first) = messages.first_mut() {
            if first.get("role").and_then(Value::as_str) == Some("system") {
                let existing = first
                    .get("content")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                first["content"] = json!(format!("{}\n\n{}", system, existing));
            } else {
                messages.insert(0, json!({ "role": "system", "content": system }));
            }
        } else {
            messages.push(json!({ "role": "system", "content": system }));
        }

        upstream["messages"] = json!(messages);
    }

    let provider = match profile.provider {
        "local" => &state.local,
        _ => &state.deepseek,
    };

    if wants_stream {
        match provider.chat_stream(upstream).await {
            Ok(items) => {
                let requested = requested.clone();
                let out = items.map(move |item| -> Result<Event, Infallible> {
                    match item {
                        Ok(StreamItem::Chunk(mut chunk)) => {
                            chunk["model"] = json!(requested);
                            Ok(Event::default().data(chunk.to_string()))
                        }
                        Ok(StreamItem::Done) => Ok(Event::default().data("[DONE]")),
                        Err(err) => Ok(Event::default()
                            .event("error")
                            .data(json!({ "error": err.to_string() }).to_string())),
                    }
                });

                Sse::new(out).keep_alive(KeepAlive::default()).into_response()
            }
            Err(err) => error(StatusCode::BAD_GATEWAY, err.to_string()),
        }
    } else {
        match provider.chat(upstream).await {
            Ok(mut value) => {
                value["model"] = json!(requested);
                Json(value).into_response()
            }
            Err(err) => error(StatusCode::BAD_GATEWAY, err.to_string()),
        }
    }
}

fn error(status: StatusCode, message: impl Into<String>) -> Response {
    (
        status,
        Json(json!({ "error": { "message": message.into() } })),
    )
        .into_response()
}

/// Which character card drives a given profile. Empty means "no card".
fn card_for_profile(profile: &str) -> &'static str {
    match profile {
        "corax/chat" => "lenore",
        "corax/code" | "corax/code-deep" => "operator",
        _ => "",
    }
}
