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

    let command = std::env::args().nth(1).unwrap_or_else(|| "serve".to_string());

    if matches!(command.as_str(), "-h" | "--help" | "help") {
        print_usage();
        return Ok(());
    }

    match command.as_str() {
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
            let allow_writes = args.iter().any(|value| value == "--write");
            args.retain(|value| value != "--write");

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

            let model = profiles::resolve("corax/code")
                .map(|profile| profile.upstream)
                .unwrap_or("deepseek-flash");

            let mut agent = corax_core::agent::Agent::new(
                provider,
                model,
                system,
                std::env::current_dir()?,
            );

            if allow_writes {
                let approver: corax_core::agent::Approver =
                    std::sync::Arc::new(|tool: String, args: serde_json::Value| {
                        Box::pin(async move {
                            tokio::task::spawn_blocking(move || {
                                eprintln!("\n[approval] {tool}");
                                eprintln!(
                                    "{}",
                                    serde_json::to_string_pretty(&args).unwrap_or_default()
                                );
                                eprint!("Разрешить? [y/N] ");
                                use std::io::Write;
                                std::io::stderr().flush().ok();

                                let mut line = String::new();
                                std::io::stdin().read_line(&mut line).ok();
                                matches!(
                                    line.trim().to_ascii_lowercase().as_str(),
                                    "y" | "yes" | "д" | "да"
                                )
                            })
                            .await
                            .unwrap_or(false)
                        })
                    });

                agent = agent.with_approver(approver);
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
        "sessions" => {
            let store = corax_core::store::Store::open(&corax_core::store::Store::default_path())?;
            match std::env::args().nth(2).as_deref() {
                Some("new") => {
                    let title = std::env::args().skip(3).collect::<Vec<_>>().join(" ");
                    let title = if title.trim().is_empty() {
                        "Новая сессия".to_string()
                    } else {
                        title
                    };
                    let id = store.create_session(&title, None, None)?;
                    println!("{id}");
                }
                Some("show") => {
                    let id = std::env::args()
                        .nth(3)
                        .ok_or_else(|| anyhow::anyhow!("usage: corax sessions show <id>"))?;
                    for message in store.messages(&id, 200)? {
                        println!("[{}] {}", message.role, message.content);
                    }
                }
                _ => {
                    let sessions = store.list_sessions(20)?;
                    if sessions.is_empty() {
                        println!("(no sessions)");
                    }
                    for session in sessions {
                        println!("{}\t{}\t{}", session.id, session.title, session.updated_at);
                    }
                }
            }
            Ok(())
        }
        other => anyhow::bail!(
            "unknown command: {other} (serve | models | check | agent | sessions | --help)"
        ),
    }
}

fn print_usage() {
    println!(
        "corax — локальный шлюз и агент\n\n\
         Usage:\n  \
         corax serve                     поднять HTTP-шлюз (127.0.0.1:8787)\n  \
         corax models                    список профилей\n  \
         corax check                     диагностика конфига\n  \
         corax agent [--write] <task>    агент в текущей папке\n  \
         corax sessions [new|show <id>]  история\n\n\
         Env: CORAX_BIND, DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, CORAX_LOCAL_BASE, RUST_LOG"
    );
}
