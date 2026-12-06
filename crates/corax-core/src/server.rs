use std::{convert::Infallible, path::PathBuf, sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex}};

use anyhow::Result;
use axum::{
    extract::{Path, State},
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
    agent::{Agent, AgentEvent, Approver, EventSink, Gate},
    config::Config,
    personas::Registry,
    profiles,
    providers::{OpenAiProvider, StreamItem},
    settings::Settings,
    store::Store,
};

struct AppState {
    deepseek: OpenAiProvider,
    deepseek_ready: bool,
    local: OpenAiProvider,
    local_base: String,
    local_start: tokio::sync::Mutex<()>,
    personas: Registry,
    store: Store,
    gate: Arc<Gate>,
    current_cancel: Mutex<Option<Arc<AtomicBool>>>,
    settings: Mutex<Settings>,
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

    let store = match Store::open(&Store::default_path()) {
        Ok(store) => store,
        Err(error) => {
            tracing::warn!("sqlite unavailable ({error}); sessions are in-memory");
            Store::open_memory().expect("in-memory sqlite")
        }
    };
    tracing::info!("history: {}", Store::default_path().display());
    match store.prune_empty_sessions() {
        Ok(0) => {}
        Ok(removed) => tracing::info!("history: removed {removed} empty chats"),
        Err(error) => tracing::warn!("history: prune failed ({error})"),
    }

    let state = Arc::new(AppState {
        deepseek: OpenAiProvider::new(
            "deepseek",
            config.deepseek_base.clone(),
            config.deepseek_key.clone(),
        ),
        deepseek_ready: config.deepseek_key.is_some(),
        local: OpenAiProvider::new("local", config.local_base.clone(), None),
        local_base: config.local_base.clone(),
        local_start: tokio::sync::Mutex::new(()),
        personas,
        store,
        gate: Arc::new(Gate::new()),
        current_cancel: Mutex::new(None),
        settings: Mutex::new(Settings::load()),
    });

    let app = Router::new()
        .route("/health", get(health))
        .route("/v1/models", get(models))
        .route("/v1/chat/completions", post(chat))
        .route("/admin/personas", get(admin_personas))
        .route("/sessions", get(list_sessions).post(create_session))
        .route(
            "/sessions/{id}/messages",
            get(session_messages).post(append_message),
        )
        .route("/agent/run", post(agent_run))
        .route("/agent/approve/{id}", post(agent_approve))
        .route("/agent/cancel", post(agent_cancel))
        .route("/settings", get(get_settings).put(put_settings))
        .layer(CorsLayer::permissive())
        .with_state(state);

    let listener = tokio::net::TcpListener::bind(config.bind).await?;
    tracing::info!("Corax gateway listening on http://{}", config.bind);

    axum::serve(listener, app).await?;
    Ok(())
}

async fn health(State(state): State<Arc<AppState>>) -> Json<Value> {
    Json(json!({
        "ok": true,
        "service": "corax",
        "version": env!("CARGO_PKG_VERSION"),
        "local_base": state.local_base,
        "deepseek_ready": state.deepseek_ready,
    }))
}

async fn models() -> Json<Value> {
    Json(profiles::models_json())
}

async fn admin_personas(State(state): State<Arc<AppState>>) -> Json<Value> {
    Json(state.personas.json())
}

#[derive(serde::Deserialize)]
struct NewSessionRequest {
    title: Option<String>,
    mode: Option<String>,
    persona: Option<String>,
}

async fn list_sessions(State(state): State<Arc<AppState>>) -> Response {
    match state.store.list_sessions(50) {
        Ok(sessions) => Json(json!({ "sessions": sessions })).into_response(),
        Err(err) => error(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn create_session(
    State(state): State<Arc<AppState>>,
    Json(body): Json<NewSessionRequest>,
) -> Response {
    let title = body
        .title
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| "Новая сессия".to_string());

    match state.store.create_session(
        &title,
        body.mode.as_deref(),
        body.persona.as_deref(),
    ) {
        Ok(id) => Json(json!({ "id": id, "title": title })).into_response(),
        Err(err) => error(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

async fn session_messages(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
) -> Response {
    match state.store.session_exists(&id) {
        Ok(false) => return error(StatusCode::NOT_FOUND, "session not found"),
        Err(err) => return error(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
        Ok(true) => {}
    }

    match state.store.messages(&id, 500) {
        Ok(messages) => Json(json!({ "messages": messages })).into_response(),
        Err(err) => error(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

#[derive(serde::Deserialize)]
struct AppendMessageRequest {
    role: String,
    origin: Option<String>,
    content: String,
    meta: Option<String>,
}

async fn append_message(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(body): Json<AppendMessageRequest>,
) -> Response {
    match state.store.session_exists(&id) {
        Ok(false) => return error(StatusCode::NOT_FOUND, "session not found"),
        Err(err) => return error(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
        Ok(true) => {}
    }

    match state.store.append_message(
        &id,
        &body.role,
        body.origin.as_deref(),
        &body.content,
        body.meta.as_deref(),
    ) {
        Ok(message_id) => Json(json!({ "id": message_id })).into_response(),
        Err(err) => error(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    }
}

#[derive(serde::Deserialize)]
struct AgentRunRequest {
    task: String,
    session_id: Option<String>,
    cwd: Option<String>,
    model: Option<String>,
    allow_writes: Option<bool>,
    auto_approve: Option<bool>,
    full_access: Option<bool>,
    max_steps: Option<usize>,
}

async fn agent_run(
    State(state): State<Arc<AppState>>,
    Json(body): Json<AgentRunRequest>,
) -> Response {
    let task = body.task.trim().to_string();
    if task.is_empty() {
        return error(StatusCode::BAD_REQUEST, "task is required");
    }

    let settings = state.settings.lock().expect("settings mutex").clone();

    let cwd = body
        .cwd
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(&settings.agent.cwd));

    let requested_model = body.model.unwrap_or(settings.models.default_profile);
    let allow_writes = body.allow_writes.unwrap_or(settings.agent.allow_writes);
    let auto_approve = body.auto_approve.unwrap_or(settings.agent.auto_approve);
    let full_access = body.full_access.unwrap_or(settings.agent.full_access);
    let max_steps = body
        .max_steps
        .unwrap_or(settings.agent.max_steps)
        .clamp(1, 40);

    let profile = profiles::resolve(&requested_model);
    if profile.is_some_and(|profile| profile.provider == "local") {
        if let Err(message) =
            crate::local::ensure_running(&state.local_base, &state.local_start).await
        {
            return error(StatusCode::SERVICE_UNAVAILABLE, message);
        }
    }

    let (provider, upstream) = match profile {
        Some(profile) if profile.provider == "local" => {
            (state.local.clone(), profile.upstream.to_string())
        }
        Some(profile) => (state.deepseek.clone(), profile.upstream.to_string()),
        None => (state.deepseek.clone(), "deepseek-flash".to_string()),
    };

    if let Some(session_id) = &body.session_id {
        if let Err(err) =
            state
                .store
                .append_message(session_id, "user", Some("agent"), &task, None)
        {
            tracing::warn!("cannot save agent task: {err}");
        }

        let title = title_from(&task);
        if !title.is_empty() {
            let _ = state.store.autotitle(session_id, &title);
        }
    }

    let (tx, mut rx) = tokio::sync::mpsc::channel::<AgentEvent>(128);
    let tx_events = tx.clone();
    let tx_final = tx.clone();

    let sink: EventSink = Arc::new(move |event| {
        let _ = tx_events.try_send(event);
    });

    let cancel = Arc::new(AtomicBool::new(false));
    *state.current_cancel.lock().expect("cancel mutex") = Some(cancel.clone());

    let mut agent = Agent::new(
        provider,
        upstream,
        "Ты работаешь в репозитории. Используй инструменты, чтобы найти факты, не угадывай. \
         Изменения и команды требуют подтверждения пользователя. Отвечай коротко.",
        cwd,
    )
    .with_events(sink.clone())
    .with_cancel(cancel)
    .with_max_steps(max_steps);

    if allow_writes {
        if auto_approve {
            let gate = state.gate.clone();
            let sink_for_approver = sink.clone();

            let approver: Approver = Arc::new(move |tool, args| {
                if full_access || tool != "shell_run" {
                    return Box::pin(async { true });
                }

                let gate = gate.clone();
                let sink = sink_for_approver.clone();

                Box::pin(async move {
                    let id = format!("apr_{:x}_{:x}", std::process::id(), nanos());
                    sink(AgentEvent::ApprovalRequired {
                        id: id.clone(),
                        tool,
                        args,
                    });
                    gate.wait(id).await
                })
            });

            agent = agent.with_approver(approver);
        } else {
            let gate = state.gate.clone();
            let sink_for_approver = sink.clone();

            let approver: Approver = Arc::new(move |tool, args| {
                let gate = gate.clone();
                let sink = sink_for_approver.clone();

                Box::pin(async move {
                    let id = format!("apr_{:x}_{:x}", std::process::id(), nanos());
                    sink(AgentEvent::ApprovalRequired {
                        id: id.clone(),
                        tool,
                        args,
                    });
                    gate.wait(id).await
                })
            });

            agent = agent.with_approver(approver);
        }
    }

    let store = state.store.clone();
    let session_id = body.session_id.clone();

    tokio::spawn(async move {
        match agent.run(&task).await {
            Ok(outcome) => {
                if let Some(session_id) = &session_id {
                    if let Err(err) = store.append_message(
                        session_id,
                        "assistant",
                        Some("agent"),
                        &outcome.answer,
                        None,
                    ) {
                        tracing::warn!("cannot save agent answer: {err}");
                    }
                }
            }
            Err(err) => {
                let _ = tx_final.try_send(AgentEvent::Error {
                    message: err.to_string(),
                });
            }
        }
        drop(tx_final);
    });

    let stream = async_stream::stream! {
        while let Some(event) = rx.recv().await {
            let data = serde_json::to_string(&event).unwrap_or_default();
            yield Ok::<Event, Infallible>(Event::default().data(data));
        }
        yield Ok::<Event, Infallible>(Event::default().data("[DONE]"));
    };

    Sse::new(stream)
        .keep_alive(KeepAlive::default())
        .into_response()
}

#[derive(serde::Deserialize)]
struct ApprovalDecision {
    #[serde(default)]
    allow: bool,
}

async fn agent_approve(
    State(state): State<Arc<AppState>>,
    Path(id): Path<String>,
    Json(body): Json<ApprovalDecision>,
) -> Response {
    let resolved = state.gate.resolve(&id, body.allow);
    Json(json!({ "ok": resolved })).into_response()
}

async fn agent_cancel(State(state): State<Arc<AppState>>) -> Response {
    if let Some(cancel) = state.current_cancel.lock().expect("cancel mutex").as_ref() {
        cancel.store(true, Ordering::Relaxed);
    }
    state.gate.deny_all();

    Json(json!({ "ok": true })).into_response()
}

async fn get_settings(State(state): State<Arc<AppState>>) -> Json<Value> {
    let settings = state.settings.lock().expect("settings mutex").clone();
    Json(serde_json::to_value(settings).unwrap_or_else(|_| json!({})))
}

async fn put_settings(
    State(state): State<Arc<AppState>>,
    Json(body): Json<Settings>,
) -> Response {
    if let Err(err) = body.save() {
        return error(StatusCode::INTERNAL_SERVER_ERROR, err.to_string());
    }

    *state.settings.lock().expect("settings mutex") = body.clone();
    Json(json!({ "ok": true, "settings": body })).into_response()
}

fn nanos() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos()
}

fn title_from(text: &str) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(60)
        .collect()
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

    if profile.provider == "local" {
        if let Err(message) =
            crate::local::ensure_running(&state.local_base, &state.local_start).await
        {
            return error(StatusCode::SERVICE_UNAVAILABLE, message);
        }
    }

    let wants_stream = body
        .get("stream")
        .and_then(Value::as_bool)
        .unwrap_or(false);

    let session_id = body
        .get("session_id")
        .and_then(Value::as_str)
        .map(str::to_string);

    if let Some(session_id) = &session_id {
        if let Some(content) = body
            .get("messages")
            .and_then(Value::as_array)
            .and_then(|messages| {
                messages
                    .iter()
                    .rev()
                    .find(|message| message.get("role").and_then(Value::as_str) == Some("user"))
            })
            .and_then(|message| message.get("content"))
            .and_then(Value::as_str)
        {
            if let Err(err) =
                state
                    .store
                    .append_message(session_id, "user", Some("chat"), content, None)
            {
                tracing::warn!("cannot save user message: {err}");
            }

            let title = title_from(content);
            if !title.is_empty() {
                let _ = state.store.autotitle(session_id, &title);
            }
        }
    }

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
                let store = state.store.clone();
                let stream_session = session_id.clone();
                let stream_model = requested.clone();

                let out = async_stream::stream! {
                    let mut accumulated = String::new();
                    let mut items = items;

                    while let Some(item) = items.next().await {
                        match item {
                            Ok(StreamItem::Chunk(mut chunk)) => {
                                if let Some(delta) = chunk
                                    .get("choices")
                                    .and_then(Value::as_array)
                                    .and_then(|choices| choices.first())
                                    .and_then(|choice| choice.get("delta"))
                                    .and_then(|delta| delta.get("content"))
                                    .and_then(Value::as_str)
                                {
                                    accumulated.push_str(delta);
                                }

                                chunk["model"] = json!(&stream_model);
                                yield Ok::<Event, Infallible>(
                                    Event::default().data(chunk.to_string()),
                                );
                            }
                            Ok(StreamItem::Done) => {
                                if let Some(session_id) = &stream_session {
                                    if !accumulated.is_empty() {
                                        if let Err(err) = store.append_message(
                                            session_id,
                                            "assistant",
                                            Some("chat"),
                                            &accumulated,
                                            None,
                                        ) {
                                            tracing::warn!("cannot save assistant message: {err}");
                                        }
                                    }
                                }
                                yield Ok::<Event, Infallible>(
                                    Event::default().data("[DONE]"),
                                );
                                return;
                            }
                            Err(err) => {
                                yield Ok::<Event, Infallible>(
                                    Event::default()
                                        .event("error")
                                        .data(json!({ "error": err.to_string() }).to_string()),
                                );
                                return;
                            }
                        }
                    }

                    // Upstream closed without [DONE]: keep what we have.
                    if let Some(session_id) = &stream_session {
                        if !accumulated.is_empty() {
                            let _ = store.append_message(
                                session_id,
                                "assistant",
                                Some("chat"),
                                &accumulated,
                                None,
                            );
                        }
                    }
                };

                Sse::new(out).keep_alive(KeepAlive::default()).into_response()
            }
            Err(err) => error(StatusCode::BAD_GATEWAY, err.to_string()),
        }
    } else {
        match provider.chat(upstream).await {
            Ok(mut value) => {
                if let Some(session_id) = &session_id {
                    let content = value
                        .get("choices")
                        .and_then(Value::as_array)
                        .and_then(|choices| choices.first())
                        .and_then(|choice| choice.get("message"))
                        .and_then(|message| message.get("content"))
                        .and_then(Value::as_str)
                        .unwrap_or_default();

                    if !content.is_empty() {
                        if let Err(err) = state.store.append_message(
                            session_id,
                            "assistant",
                            Some("chat"),
                            content,
                            None,
                        ) {
                            tracing::warn!("cannot save assistant message: {err}");
                        }
                    }
                }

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
