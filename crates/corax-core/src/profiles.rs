use serde_json::{json, Value};

/// A routing profile: the name clients see, and where it actually goes.
#[derive(Clone, Copy, Debug)]
pub struct Profile {
    pub id: &'static str,
    pub provider: &'static str,
    pub upstream: &'static str,
    pub temperature: f32,
    pub description: &'static str,
    pub context: u64,
}

pub const PROFILES: &[Profile] = &[
    Profile {
        id: "corax/chat",
        provider: "deepseek",
        upstream: "deepseek-flash",
        temperature: 0.7,
        description: "General conversation",
        context: 1_000_000,
    },
    Profile {
        id: "corax/code",
        provider: "deepseek",
        upstream: "deepseek-flash",
        temperature: 0.2,
        description: "Coding, fast path",
        context: 1_000_000,
    },
    Profile {
        id: "corax/code-deep",
        provider: "deepseek",
        upstream: "deepseek-v4-pro",
        temperature: 0.2,
        description: "Coding, deep path",
        context: 1_000_000,
    },
    Profile {
        id: "corax/fast",
        provider: "deepseek",
        upstream: "deepseek-flash",
        temperature: 0.3,
        description: "Short, cheap answers",
        context: 1_000_000,
    },
    Profile {
        id: "corax/raw",
        provider: "local",
        upstream: "general-8b-abl",
        temperature: 0.85,
        description: "Local uncensored model",
        context: 32_768,
    },
];

pub fn resolve(model: &str) -> Option<&'static Profile> {
    let bare = model.strip_prefix("corax/").unwrap_or(model);
    PROFILES.iter().find(|profile| {
        profile.id == model || profile.id.strip_prefix("corax/") == Some(bare)
    })
}

pub fn models_json() -> Value {
    let data: Vec<Value> = PROFILES
        .iter()
        .map(|profile| {
            json!({
                "id": profile.id,
                "object": "model",
                "created": 0,
                "owned_by": "corax",
                "context_length": profile.context,
                "description": profile.description,
            })
        })
        .collect();

    json!({ "object": "list", "data": data })
}
