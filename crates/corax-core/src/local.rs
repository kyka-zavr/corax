//! On-demand startup of the local llama-swap stack.

use std::{
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::Duration,
};

use reqwest::Client;

const START_TIMEOUT: Duration = Duration::from_secs(45);
const POLL_INTERVAL: Duration = Duration::from_millis(300);

/// True when llama-swap answers on its OpenAI-compatible `/models` endpoint.
pub async fn is_online(base: &str) -> bool {
    let Ok(client) = Client::builder()
        .connect_timeout(Duration::from_millis(400))
        .timeout(Duration::from_millis(900))
        .build()
    else {
        return false;
    };

    match client
        .get(format!("{}/models", base.trim_end_matches('/')))
        .send()
        .await
    {
        Ok(response) => response.status().is_success(),
        Err(_) => false,
    }
}

/// Ensure the local stack is up. Starts it once and waits for readiness.
/// Concurrent callers share one startup through the mutex.
pub async fn ensure_running(
    base: &str,
    starting: &tokio::sync::Mutex<()>,
) -> Result<(), String> {
    if is_online(base).await {
        return Ok(());
    }

    let _guard = starting.lock().await;
    if is_online(base).await {
        return Ok(());
    }

    let script = find_script().ok_or_else(|| {
        "локальная модель не запущена, а scripts/start-models.ps1 не найден".to_string()
    })?;

    tracing::info!("local: starting {}", script.display());
    spawn_background(&script)?;

    let deadline = tokio::time::Instant::now() + START_TIMEOUT;
    while tokio::time::Instant::now() < deadline {
        if is_online(base).await {
            tracing::info!("local: llama-swap is ready");
            return Ok(());
        }
        tokio::time::sleep(POLL_INTERVAL).await;
    }

    Err(format!(
        "llama-swap не поднялся за {} с; проверь scripts/start-models.ps1 и папку models",
        START_TIMEOUT.as_secs()
    ))
}

fn find_script() -> Option<PathBuf> {
    if let Ok(path) = std::env::var("CORAX_LOCAL_SCRIPT") {
        let path = PathBuf::from(path);
        if path.is_file() {
            return Some(path);
        }
    }

    let mut roots = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        roots.push(cwd);
    }
    if let Ok(exe) = std::env::current_exe() {
        let mut current = exe.parent().map(Path::to_path_buf);
        // release: ui/src-tauri/target/release, tests: target/debug/build/<crate>/<hash>/out
        for _ in 0..8 {
            let Some(dir) = current else { break };
            roots.push(dir.clone());
            current = dir.parent().map(Path::to_path_buf);
        }
    }

    roots
        .into_iter()
        .map(|root| root.join("scripts").join("start-models.ps1"))
        .find(|path| path.is_file())
}

fn spawn_background(script: &Path) -> Result<(), String> {
    let working_dir = script
        .parent()
        .and_then(Path::parent)
        .unwrap_or_else(|| Path::new("."));

    let mut last_error = String::new();
    for shell in ["pwsh", "powershell"] {
        let mut command = Command::new(shell);
        command
            .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-File"])
            .arg(script)
            .arg("-Background")
            .current_dir(working_dir)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }

        match command.spawn() {
            Ok(_) => return Ok(()),
            Err(error) => last_error = format!("{shell}: {error}"),
        }
    }

    Err(format!("не удалось запустить start-models.ps1 ({last_error})"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offline_port_is_not_online() {
        let runtime = tokio::runtime::Runtime::new().unwrap();
        assert!(!runtime.block_on(is_online("http://127.0.0.1:9/v1")));
    }

    #[test]
    fn finds_the_repo_script_from_the_workspace() {
        let script = find_script().expect("start-models.ps1");
        assert!(script.ends_with("scripts/start-models.ps1") || script.ends_with("scripts\\start-models.ps1"));
    }
}
