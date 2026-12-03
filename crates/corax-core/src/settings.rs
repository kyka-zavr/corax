use std::{fs, path::PathBuf};

use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default)]
    pub agent: AgentSettings,
    #[serde(default)]
    pub models: ModelSettings,
    #[serde(default)]
    pub voice: VoiceSettings,
    #[serde(default)]
    pub avatar: AvatarSettings,
    #[serde(default)]
    pub proactivity: ProactivitySettings,
    #[serde(default)]
    pub memory: MemorySettings,
    #[serde(default)]
    pub desktop: DesktopSettings,
    #[serde(default)]
    pub extensions: ExtensionSettings,
    #[serde(default)]
    pub updates: UpdateSettings,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VoiceSettings {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_tts")]
    pub tts: String,
    #[serde(default = "default_stt")]
    pub stt: String,
    #[serde(default = "default_voice")]
    pub voice: String,
    #[serde(default = "default_rate")]
    pub rate: f32,
    #[serde(default = "default_true")]
    pub push_to_talk: bool,
    #[serde(default = "default_true")]
    pub barge_in: bool,
    #[serde(default)]
    pub input_device: String,
    #[serde(default)]
    pub output_device: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AvatarSettings {
    #[serde(default = "default_avatar_mode")]
    pub mode: String,
    #[serde(default)]
    pub always_on_top: bool,
    #[serde(default = "default_scale")]
    pub scale: f32,
    #[serde(default = "default_scale")]
    pub opacity: f32,
    #[serde(default = "default_vts")]
    pub vts_url: String,
    #[serde(default)]
    pub model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProactivitySettings {
    #[serde(default = "default_initiative")]
    pub level: String,
    #[serde(default = "default_quiet_from")]
    pub quiet_from: String,
    #[serde(default = "default_quiet_to")]
    pub quiet_to: String,
    #[serde(default = "default_true")]
    pub channel_chat: bool,
    #[serde(default = "default_true")]
    pub channel_tray: bool,
    #[serde(default = "default_true")]
    pub channel_pet: bool,
    #[serde(default = "default_true")]
    pub channel_voice: bool,
    #[serde(default)]
    pub topics_deny: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MemorySettings {
    #[serde(default = "default_retention")]
    pub retention_days: u32,
    #[serde(default = "default_true")]
    pub autosave_facts: bool,
    #[serde(default)]
    pub private_mode: bool,
    #[serde(default = "default_true")]
    pub nest_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopSettings {
    #[serde(default)]
    pub autostart: bool,
    #[serde(default = "default_true")]
    pub tray: bool,
    #[serde(default = "default_true")]
    pub close_to_tray: bool,
    #[serde(default = "default_hotkey")]
    pub hotkey: String,
    #[serde(default = "default_stop_hotkey")]
    pub stop_hotkey: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtensionSettings {
    #[serde(default)]
    pub allow_scripts: bool,
    #[serde(default = "default_true")]
    pub auto_update: bool,
    #[serde(default = "default_true")]
    pub sandbox: bool,
    #[serde(default)]
    pub mcp_enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateSettings {
    #[serde(default = "default_channel")]
    pub channel: String,
    #[serde(default = "default_true")]
    pub check_on_start: bool,
    #[serde(default)]
    pub auto_install: bool,
}

fn default_cwd() -> String {
    "C:\\C-Projects".to_string()
}

fn default_channel() -> String {
    "stable".to_string()
}

fn default_steps() -> usize {
    12
}

fn default_profile() -> String {
    "corax/chat".to_string()
}

fn default_true() -> bool {
    true
}

fn default_tts() -> String {
    "silero".to_string()
}

fn default_stt() -> String {
    "whisper-small".to_string()
}

fn default_voice() -> String {
    "lenore".to_string()
}

fn default_rate() -> f32 {
    1.0
}

fn default_avatar_mode() -> String {
    "live2d".to_string()
}

fn default_scale() -> f32 {
    1.0
}

fn default_vts() -> String {
    "http://127.0.0.1:8001".to_string()
}

fn default_initiative() -> String {
    "talkative".to_string()
}

fn default_quiet_from() -> String {
    "23:00".to_string()
}

fn default_quiet_to() -> String {
    "08:00".to_string()
}

fn default_retention() -> u32 {
    90
}

fn default_hotkey() -> String {
    "Ctrl+Shift+Space".to_string()
}

fn default_stop_hotkey() -> String {
    "Ctrl+Alt+Esc".to_string()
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

impl Default for VoiceSettings {
    fn default() -> Self {
        Self {
            enabled: false,
            tts: default_tts(),
            stt: default_stt(),
            voice: default_voice(),
            rate: default_rate(),
            push_to_talk: true,
            barge_in: true,
            input_device: String::new(),
            output_device: String::new(),
        }
    }
}

impl Default for AvatarSettings {
    fn default() -> Self {
        Self {
            mode: default_avatar_mode(),
            always_on_top: false,
            scale: default_scale(),
            opacity: default_scale(),
            vts_url: default_vts(),
            model: String::new(),
        }
    }
}

impl Default for ProactivitySettings {
    fn default() -> Self {
        Self {
            level: default_initiative(),
            quiet_from: default_quiet_from(),
            quiet_to: default_quiet_to(),
            channel_chat: true,
            channel_tray: true,
            channel_pet: true,
            channel_voice: true,
            topics_deny: String::new(),
        }
    }
}

impl Default for MemorySettings {
    fn default() -> Self {
        Self {
            retention_days: default_retention(),
            autosave_facts: true,
            private_mode: false,
            nest_enabled: true,
        }
    }
}

impl Default for DesktopSettings {
    fn default() -> Self {
        Self {
            autostart: false,
            tray: true,
            close_to_tray: true,
            hotkey: default_hotkey(),
            stop_hotkey: default_stop_hotkey(),
        }
    }
}

impl Default for ExtensionSettings {
    fn default() -> Self {
        Self {
            allow_scripts: false,
            auto_update: true,
            sandbox: true,
            mcp_enabled: false,
        }
    }
}

impl Default for UpdateSettings {
    fn default() -> Self {
        Self {
            channel: default_channel(),
            check_on_start: true,
            auto_install: false,
        }
    }
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            agent: AgentSettings::default(),
            models: ModelSettings::default(),
            voice: VoiceSettings::default(),
            avatar: AvatarSettings::default(),
            proactivity: ProactivitySettings::default(),
            memory: MemorySettings::default(),
            desktop: DesktopSettings::default(),
            extensions: ExtensionSettings::default(),
            updates: UpdateSettings::default(),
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
        assert_eq!(settings.voice.tts, "silero");
        assert_eq!(settings.avatar.mode, "live2d");
        assert_eq!(settings.proactivity.level, "talkative");
        assert_eq!(settings.memory.retention_days, 90);
        assert_eq!(settings.desktop.stop_hotkey, "Ctrl+Alt+Esc");
        assert!(!settings.extensions.allow_scripts);
        assert_eq!(settings.updates.channel, "stable");
        assert!(settings.updates.check_on_start);
        assert!(!settings.updates.auto_install);
    }

    #[test]
    fn round_trips_json() {
        let mut settings = Settings::default();
        settings.agent.cwd = "C:\\tmp".to_string();
        settings.agent.auto_approve = true;
        settings.voice.enabled = true;
        settings.avatar.always_on_top = true;
        settings.extensions.mcp_enabled = true;

        let text = serde_json::to_string(&settings).unwrap();
        let parsed: Settings = serde_json::from_str(&text).unwrap();

        assert_eq!(parsed.agent.cwd, "C:\\tmp");
        assert!(parsed.agent.auto_approve);
        assert!(parsed.voice.enabled);
        assert!(parsed.avatar.always_on_top);
        assert!(parsed.extensions.mcp_enabled);
    }

    #[test]
    fn old_settings_files_get_defaults() {
        let parsed: Settings =
            serde_json::from_str(r#"{"agent":{"max_steps":20},"models":{}}"#).unwrap();
        assert_eq!(parsed.agent.max_steps, 20);
        assert_eq!(parsed.voice.voice, "lenore");
        assert!(parsed.desktop.tray);
    }
}
