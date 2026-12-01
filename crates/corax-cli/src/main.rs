use anyhow::Result;
use corax_core::{profiles, Config};

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "info".into()),
        )
        .init();

    match std::env::args().nth(1).as_deref().unwrap_or("serve") {
        "serve" => corax_core::serve(Config::from_env()?).await,
        "models" => {
            println!("{}", serde_json::to_string_pretty(&profiles::models_json())?);
            Ok(())
        }
        "check" => {
            let config = Config::from_env()?;
            println!("bind:     {}", config.bind);
            println!("deepseek: {}", config.deepseek_base);
            println!(
                "key:      {}",
                if config.deepseek_key.is_some() {
                    "ok"
                } else {
                    "missing (DEEPSEEK_API_KEY)"
                }
            );
            println!("local:    {}", config.local_base);
            Ok(())
        }
        other => anyhow::bail!("unknown command: {other} (serve | models | check)"),
    }
}
