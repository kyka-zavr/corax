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
        "agent" => {
            let task = std::env::args().skip(2).collect::<Vec<_>>().join(" ");
            if task.trim().is_empty() {
                anyhow::bail!("usage: corax agent <task>");
            }

            let config = Config::from_env()?;
            if config.deepseek_key.is_none() {
                anyhow::bail!("DEEPSEEK_API_KEY is not set");
            }

            let provider = corax_core::providers::OpenAiProvider::new(
                "deepseek",
                config.deepseek_base.clone(),
                config.deepseek_key.clone(),
            );

            let agent = corax_core::agent::Agent::new(
                provider,
                "deepseek-flash",
                "Ты исследуешь репозиторий. Используй инструменты, чтобы найти факты, не угадывай. \
                 Отвечай коротко: что нашёл, где именно (файл:строка), и что это значит.",
                std::env::current_dir()?,
            );

            let outcome = agent.run(&task).await?;

            for step in &outcome.steps {
                eprintln!(
                    "[{}] {} {}",
                    if step.ok { "ok" } else { "err" },
                    step.tool,
                    step.args
                );
            }
            println!("{}", outcome.answer);
            Ok(())
        }
        other => anyhow::bail!("unknown command: {other} (serve | models | check)"),
    }
}
