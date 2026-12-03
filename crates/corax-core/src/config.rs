use std::{env, net::SocketAddr};

use anyhow::{Context, Result};

use crate::secrets;

/// Runtime configuration. Everything comes from env for phase 0;
/// the model manager will replace this with SQLite-backed config.
#[derive(Clone, Debug)]
pub struct Config {
    /// Where the gateway listens.
    pub bind: SocketAddr,
    /// DeepSeek OpenAI-compatible base URL.
    pub deepseek_base: String,
    /// DeepSeek key, if present.
    pub deepseek_key: Option<String>,
    /// Local llama-swap base URL.
    pub local_base: String,
}

impl Config {
    pub fn from_env() -> Result<Self> {
        let bind = env::var("CORAX_BIND")
            .unwrap_or_else(|_| "127.0.0.1:8787".to_string())
            .parse()
            .context("CORAX_BIND must be host:port")?;

        let deepseek_base = env::var("DEEPSEEK_BASE_URL")
            .unwrap_or_else(|_| "https://api.deepseek.com".to_string());

        let local_base = env::var("CORAX_LOCAL_BASE")
            .unwrap_or_else(|_| "http://127.0.0.1:5800/v1".to_string());

        Ok(Self {
            bind,
            deepseek_base,
            deepseek_key: secrets::load("deepseek"),
            local_base,
        })
    }

    pub fn local_enabled(&self) -> bool {
        self.local_base.starts_with("http")
    }
}
