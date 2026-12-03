use std::{fs, path::PathBuf};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default)]
    pub agent: AgentSettings,
    #[serde(default)]
    pub models: ModelSettings,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentSettings {
    #[serde(default = "default_cwd")]
    pub cwd: String,
    #[serde(default)]
    pub allow_writes: bool,
    #[serde(default)]
    pub auto_approve: bool,
    #[serde(default)]
    pub full_access: bool,
    #[serde(default = "default_steps")]
    pub max_steps: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelSettings {
    #[serde(default = "default_profile")]
    pub default_profile: String,
}

fn default_cwd() -> String {
    "C:\\C-Projects".to_string()
}

fn default_steps() -> usize {
    12
}

fn default_profile() -> String {
    "corax/chat".to_string()
}

impl Default for AgentSettings {
    fn default() -> Self {
        Self {
            cwd: default_cwd(),
            allow_writes: false,
            auto_approve: false,
            full_access: false,
            max_steps: default_steps(),
        }
    }
}

impl Default for ModelSettings {
    fn default() -> Self {
        Self {
            default_profile: default_profile(),
        }
    }
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            agent: AgentSettings::default(),
            models: ModelSettings::default(),
        }
    }
}

impl Settings {
    pub fn path() -> PathBuf {
        std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."))
            .join("Corax")
            .join("settings.json")
    }

    pub fn load() -> Self {
        let path = Self::path();
        let Ok(text) = fs::read_to_string(&path) else {
            return Self::default();
        };
        serde_json::from_str(&text).unwrap_or_else(|error| {
            tracing::warn!("settings: {error}");
            Self::default()
        })
    }

    pub fn save(&self) -> Result<()> {
        let path = Self::path();
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let text = serde_json::to_string_pretty(self)?;
        fs::write(&path, text).with_context(|| format!("cannot write {}", path.display()))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_are_sane() {
        let settings = Settings::default();
        assert_eq!(settings.agent.max_steps, 12);
        assert!(!settings.agent.allow_writes);
        assert!(!settings.agent.auto_approve);
        assert_eq!(settings.models.default_profile, "corax/chat");
    }

    #[test]
    fn round_trips_json() {
        let mut settings = Settings::default();
        settings.agent.cwd = "C:\\tmp".to_string();
        settings.agent.auto_approve = true;

        let text = serde_json::to_string(&settings).unwrap();
        let parsed: Settings = serde_json::from_str(&text).unwrap();

        assert_eq!(parsed.agent.cwd, "C:\\tmp");
        assert!(parsed.agent.auto_approve);
    }
}
