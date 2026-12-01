use std::{
    fs,
    path::{Path, PathBuf},
};

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// A character card. Data only: no code, no scripts.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Card {
    pub schema: u32,
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub builtin: bool,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub persona: Value,
    #[serde(default)]
    pub speech: Value,
    #[serde(default)]
    pub behavior: Value,
    #[serde(default)]
    pub voice: Value,
    #[serde(default)]
    pub visual: Value,
    #[serde(default)]
    pub prompt: Value,
    #[serde(default)]
    pub modes: Vec<String>,
}

/// A mode binds a persona to a context: tone overlay, model profile, channels.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Mode {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub persona: String,
    #[serde(default)]
    pub overlay: Value,
    #[serde(default)]
    pub model_profile: Option<String>,
    #[serde(default)]
    pub channels: Vec<String>,
    #[serde(default)]
    pub tools: Value,
    #[serde(default)]
    pub auto: Value,
}

#[derive(Debug, Default, Clone)]
pub struct Registry {
    pub cards: Vec<Card>,
    pub modes: Vec<Mode>,
}

impl Registry {
    /// Built-in cards first, then user cards. First id wins, so a user card
    /// cannot silently replace a built-in one by having the same id.
    pub fn load() -> Self {
        let mut registry = Self::default();

        if let Some(dir) = builtin_dir() {
            registry.read_dir(&dir);
        }
        if let Some(dir) = builtin_modes_dir() {
            registry.read_dir(&dir);
        }
        if let Some(dir) = user_dir() {
            registry.read_dir(&dir);
        }
        if let Some(dir) = user_modes_dir() {
            registry.read_dir(&dir);
        }

        registry.cards.sort_by(|a, b| a.id.cmp(&b.id));
        registry.modes.sort_by(|a, b| a.id.cmp(&b.id));
        registry
    }

    fn read_dir(&mut self, dir: &Path) {
        let Ok(entries) = fs::read_dir(dir) else {
            return;
        };

        for entry in entries.flatten() {
            let path = entry.path();
            let name = path
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or_default();

            let Ok(text) = fs::read_to_string(&path) else {
                continue;
            };

            if name.ends_with(".card.json") {
                match serde_json::from_str::<Card>(&text) {
                    Ok(card) => {
                        if !self.cards.iter().any(|existing| existing.id == card.id) {
                            self.cards.push(card);
                        }
                    }
                    Err(error) => tracing::warn!("persona {}: {error}", path.display()),
                }
            } else if name.ends_with(".mode.json") {
                match serde_json::from_str::<Mode>(&text) {
                    Ok(mode) => {
                        if !self.modes.iter().any(|existing| existing.id == mode.id) {
                            self.modes.push(mode);
                        }
                    }
                    Err(error) => tracing::warn!("mode {}: {error}", path.display()),
                }
            }
        }
    }

    pub fn card(&self, id: &str) -> Option<&Card> {
        self.cards.iter().find(|card| card.id == id)
    }

    /// Resolve what should actually answer: a mode may switch the card,
    /// or keep it and apply a tone overlay.
    pub fn resolve(&self, mode_id: Option<&str>, card_id: Option<&str>) -> Option<(&Card, Value)> {
        let mode = mode_id.and_then(|id| self.modes.iter().find(|m| m.id == id));

        let base_id = card_id
            .map(str::to_string)
            .or_else(|| {
                mode.filter(|m| m.persona != "inherit" && !m.persona.is_empty())
                    .map(|m| m.persona.clone())
            })
            .unwrap_or_else(|| "lenore".to_string());

        let card = self.card(&base_id)?;
        let overlay = mode.map(|m| m.overlay.clone()).unwrap_or(Value::Null);

        Some((card, overlay))
    }

    pub fn json(&self) -> Value {
        json!({ "cards": self.cards, "modes": self.modes })
    }
}

fn builtin_dir() -> Option<PathBuf> {
    if let Ok(root) = std::env::var("CORAX_ROOT") {
        return Some(PathBuf::from(root).join("personas"));
    }

    // Dev fallback: the repo's personas folder, next to the workspace.
    let dev = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../personas");
    if dev.exists() {
        return Some(dev);
    }

    // Packaged fallback: personas next to the executable.
    std::env::current_exe()
        .ok()
        .and_then(|path| path.parent().map(|dir| dir.join("personas")))
}

fn user_dir() -> Option<PathBuf> {
    std::env::var_os("APPDATA")
        .map(PathBuf::from)
        .map(|base| base.join("Corax").join("personas"))
}

fn builtin_modes_dir() -> Option<PathBuf> {
    builtin_dir().and_then(|dir| dir.parent().map(|root| root.join("modes")))
}

fn user_modes_dir() -> Option<PathBuf> {
    user_dir().and_then(|dir| dir.parent().map(|root| root.join("modes")))
}
