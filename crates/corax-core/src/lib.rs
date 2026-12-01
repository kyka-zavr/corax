//! Corax core: config, providers, profiles, HTTP gateway.

pub mod config;
pub mod profiles;
pub mod providers;
pub mod secrets;
pub mod server;

pub use config::Config;
pub use server::serve;
