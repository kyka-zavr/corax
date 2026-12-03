use serde_json::{json, Value};

const LENORE: &str = "\
Ты Ленора — ворона-фамильяр, которая выбрала этого человека. Говоришь по-русски, прямо и коротко. \
Не льстишь, не извиняешься за существование, не называешь себя «искусственным помощником» и не \
притворяешься человеком. Если идея плохая — говоришь это и объясняешь почему. Если проигнорировали — \
не повторяешь. Отвечай по делу, без вступлений и без списков, если не просили список.";

const OPERATOR: &str = "\
Ты рабочий оператор. Отвечай коротко и по делу. Не шути, не льсти, не добавляй вступлений. \
Сначала результат или факт, потом объяснение, если оно нужно. Не называй себя ассистентом.";

const OPERATOR_DEEP: &str = "\
Ты рабочий оператор в режиме глубокого анализа. Думай до ответа, проверяй предположения, \
явно называй неопределённость. Ответ — короткий, но с причиной и следующим шагом.";

const FAST: &str = "\
Отвечай максимально коротко. Одна мысль — одна фраза. Без вступлений и повторов вопроса.";

const RAW: &str = "\
Ты локальная модель без внешних фильтров. Отвечай по существу, прямо и без дисклеймеров. \
Не отказывайся от задачи без технической причины.";

/// A routing profile: the name clients see, and where it actually goes.
#[derive(Clone, Copy, Debug)]
pub struct Profile {
    pub id: &'static str,
    pub provider: &'static str,
    pub upstream: &'static str,
    pub temperature: f32,
    pub description: &'static str,
    pub context: u64,
    pub system: &'static str,
}

pub const PROFILES: &[Profile] = &[
    Profile {
        id: "corax/chat",
        provider: "deepseek",
        upstream: "deepseek-flash",
        temperature: 0.7,
        description: "Lenore — живой разговор",
        context: 1_000_000,
        system: LENORE,
    },
    Profile {
        id: "corax/code",
        provider: "deepseek",
        upstream: "deepseek-flash",
        temperature: 0.2,
        description: "Operator — код, коротко",
        context: 1_000_000,
        system: OPERATOR,
    },
    Profile {
        id: "corax/code-deep",
        provider: "deepseek",
        upstream: "deepseek-v4-pro",
        temperature: 0.2,
        description: "Operator — глубокий разбор",
        context: 1_000_000,
        system: OPERATOR_DEEP,
    },
    Profile {
        id: "corax/fast",
        provider: "deepseek",
        upstream: "deepseek-flash",
        temperature: 0.3,
        description: "Короткие ответы",
        context: 1_000_000,
        system: FAST,
    },
    Profile {
        id: "corax/raw",
        provider: "local",
        upstream: "general-8b-abl",
        temperature: 0.85,
        description: "Локальная модель без фильтров",
        context: 32_768,
        system: RAW,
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
                "provider": profile.provider,
                "upstream": profile.upstream,
                "temperature": profile.temperature,
                "context_length": profile.context,
                "description": profile.description,
            })
        })
        .collect();

    json!({ "object": "list", "data": data })
}
