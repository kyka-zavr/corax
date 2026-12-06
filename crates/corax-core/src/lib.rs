//! Corax core: config, providers, profiles, HTTP gateway.

pub mod agent;
pub mod config;
pub mod local;
pub mod personas;
pub mod profiles;
pub mod providers;
pub mod secrets;
pub mod server;
pub mod settings;
pub mod store;

pub use config::Config;
pub use server::serve;
