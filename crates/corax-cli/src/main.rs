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
            let mut args: Vec<String> = std::env::args().skip(2).collect();
            let allow_writes = args
                .first()
                .map(|value| value == "--write")
                .unwrap_or(false);
            if allow_writes {
                args.remove(0);
            }

            let task = args.join(" ");
            if task.trim().is_empty() {
                anyhow::bail!("usage: corax agent [--write] <task>");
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

            let system = if allow_writes {
                "Ты работаешь в репозитории. Читай, правь и запускай команды через инструменты. \
                 Каждое изменение или команда требует подтверждения пользователя. \
                 Не угадывай: сначала проверь. Отвечай коротко."
            } else {
                "Ты исследуешь репозиторий. Используй инструменты, чтобы найти факты, не угадывай. \
                 Отвечай коротко: что нашёл, где именно (файл:строка), и что это значит."
            };

            let mut agent = corax_core::agent::Agent::new(
                provider,
                "deepseek-flash",
                system,
                std::env::current_dir()?,
            );

            if allow_writes {
                agent = agent.with_approver(std::sync::Arc::new(|tool, args| {
                    eprintln!("\n[approval] {tool}");
                    eprintln!("{}", serde_json::to_string_pretty(args).unwrap_or_default());
                    eprint!("Разрешить? [y/N] ");
                    use std::io::Write;
                    std::io::stdout().flush().ok();

                    let mut line = String::new();
                    std::io::stdin().read_line(&mut line).ok();
                    matches!(
                        line.trim().to_ascii_lowercase().as_str(),
                        "y" | "yes" | "д" | "да"
                    )
                }));
            }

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
