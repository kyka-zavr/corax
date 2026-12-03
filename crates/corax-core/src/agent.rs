use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

use anyhow::{anyhow, bail, Context, Result};
use futures_util::future::BoxFuture;
use serde::Serialize;
use serde_json::{json, Value};

use crate::providers::OpenAiProvider;

const MAX_TOOL_OUTPUT: usize = 12_000;
const SKIP_DIRS: &[&str] = &[
    ".git",
    "target",
    "node_modules",
    "models",
    "dist",
    "runtime",
    ".venv",
    "__pycache__",
];

#[derive(Debug, Clone, Serialize)]
pub struct Step {
    pub tool: String,
    pub args: Value,
    pub result: String,
    pub ok: bool,
}

#[derive(Debug, Clone)]
pub struct Outcome {
    pub answer: String,
    pub steps: Vec<Step>,
}

/// Events emitted by the agent loop. Serialized to SSE with a `type` tag.
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AgentEvent {
    ToolCall { tool: String, args: Value },
    ToolResult { tool: String, ok: bool, result: String },
    ApprovalRequired { id: String, tool: String, args: Value },
    Answer { text: String, steps: Vec<Step> },
    Error { message: String },
}

pub type EventSink = Arc<dyn Fn(AgentEvent) + Send + Sync>;

/// Asked before a side-effecting tool runs. Resolving false denies it.
pub type Approver = Arc<dyn Fn(String, Value) -> BoxFuture<'static, bool> + Send + Sync>;

/// Pending approvals, shared between the agent task and the HTTP handler.
#[derive(Default)]
pub struct Gate {
    pending: Mutex<HashMap<String, tokio::sync::oneshot::Sender<bool>>>,
}

impl Gate {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn wait(&self, id: String) -> BoxFuture<'static, bool> {
        let (sender, receiver) = tokio::sync::oneshot::channel();
        self.pending
            .lock()
            .expect("approval mutex")
            .insert(id, sender);
        Box::pin(async move { receiver.await.unwrap_or(false) })
    }

    pub fn resolve(&self, id: &str, allow: bool) -> bool {
        let sender = self.pending.lock().expect("approval mutex").remove(id);
        match sender {
            Some(sender) => {
                let _ = sender.send(allow);
                true
            }
            None => false,
        }
    }

    /// Deny every pending approval. Used when the user cancels a run.
    pub fn deny_all(&self) {
        let mut pending = self.pending.lock().expect("approval mutex");
        for (_, sender) in pending.drain() {
            let _ = sender.send(false);
        }
    }
}

/// A minimal agent loop. Read tools run freely; write and shell need approval.
pub struct Agent {
    provider: OpenAiProvider,
    model: String,
    system: String,
    cwd: PathBuf,
    max_steps: usize,
    approver: Option<Approver>,
    sink: Option<EventSink>,
    cancel: Option<Arc<AtomicBool>>,
}

impl Agent {
    pub fn new(
        provider: OpenAiProvider,
        model: impl Into<String>,
        system: impl Into<String>,
        cwd: impl AsRef<Path>,
    ) -> Self {
        let cwd = cwd
            .as_ref()
            .canonicalize()
            .unwrap_or_else(|_| cwd.as_ref().to_path_buf());

        Self {
            provider,
            model: model.into(),
            system: system.into(),
            cwd,
            max_steps: 12,
            approver: None,
            sink: None,
            cancel: None,
        }
    }

    pub fn with_approver(mut self, approver: Approver) -> Self {
        self.approver = Some(approver);
        self
    }

    pub fn with_events(mut self, sink: EventSink) -> Self {
        self.sink = Some(sink);
        self
    }

    pub fn with_cancel(mut self, cancel: Arc<AtomicBool>) -> Self {
        self.cancel = Some(cancel);
        self
    }

    pub fn with_max_steps(mut self, max_steps: usize) -> Self {
        self.max_steps = max_steps.max(1);
        self
    }

    fn cancelled(&self) -> bool {
        self.cancel
            .as_ref()
            .is_some_and(|flag| flag.load(Ordering::Relaxed))
    }

    fn emit(&self, event: AgentEvent) {
        if let Some(sink) = &self.sink {
            sink(event);
        }
    }

    pub async fn run(&self, task: &str) -> Result<Outcome> {
        let mut messages = vec![
            json!({ "role": "system", "content": self.system }),
            json!({ "role": "user", "content": task }),
        ];
        let mut steps = Vec::new();

        for _ in 0..self.max_steps {
            if self.cancelled() {
                let answer = "Остановлено пользователем.".to_string();
                self.emit(AgentEvent::Answer {
                    text: answer.clone(),
                    steps: steps.clone(),
                });
                return Ok(Outcome { answer, steps });
            }

            let body = json!({
                "model": self.model,
                "messages": messages,
                "tools": tool_specs(),
                "tool_choice": "auto",
                "temperature": 0.2,
                "max_tokens": 4096,
            });

            let response = self.provider.chat(body).await?;
            let message = response
                .get("choices")
                .and_then(Value::as_array)
                .and_then(|choices| choices.first())
                .and_then(|choice| choice.get("message"))
                .cloned()
                .ok_or_else(|| anyhow!("upstream returned no message"))?;

            let calls = message
                .get("tool_calls")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();

            if calls.is_empty() {
                let answer = message
                    .get("content")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                self.emit(AgentEvent::Answer {
                    text: answer.clone(),
                    steps: steps.clone(),
                });
                return Ok(Outcome { answer, steps });
            }

            messages.push(json!({
                "role": "assistant",
                "content": message.get("content").cloned().unwrap_or(Value::Null),
                "tool_calls": calls,
            }));

            for call in calls {
                let id = call
                    .get("id")
                    .and_then(Value::as_str)
                    .unwrap_or("call")
                    .to_string();
                let name = call
                    .get("function")
                    .and_then(|f| f.get("name"))
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                    .to_string();
                let raw_args = call
                    .get("function")
                    .and_then(|f| f.get("arguments"))
                    .and_then(Value::as_str)
                    .unwrap_or("{}");
                let args: Value = serde_json::from_str(raw_args).unwrap_or_else(|_| json!({}));

                self.emit(AgentEvent::ToolCall {
                    tool: name.clone(),
                    args: args.clone(),
                });

                let (ok, content) = match self.execute(&name, &args).await {
                    Ok(value) => (true, value),
                    Err(error) => (false, format!("error: {error}")),
                };

                self.emit(AgentEvent::ToolResult {
                    tool: name.clone(),
                    ok,
                    result: content.clone(),
                });

                steps.push(Step {
                    tool: name.clone(),
                    args: args.clone(),
                    result: content.clone(),
                    ok,
                });

                messages.push(json!({
                    "role": "tool",
                    "tool_call_id": id,
                    "content": content,
                }));
            }
        }

        let answer = "Остановился: превышен лимит шагов.".to_string();
        self.emit(AgentEvent::Answer {
            text: answer.clone(),
            steps: steps.clone(),
        });
        Ok(Outcome { answer, steps })
    }

    async fn execute(&self, name: &str, args: &Value) -> Result<String> {
        match name {
            "fs_read" => self.fs_read(args),
            "fs_list" => self.fs_list(args),
            "fs_grep" => self.fs_grep(args),
            "sysinfo" => Ok(json!({
                "os": std::env::consts::OS,
                "arch": std::env::consts::ARCH,
                "cwd": self.cwd,
                "pid": std::process::id(),
            })
            .to_string()),
            "fs_write" | "fs_patch" | "shell_run" => {
                let Some(approver) = &self.approver else {
                    bail!("tool disabled: read-only mode");
                };
                if !approver(name.to_string(), args.clone()).await {
                    bail!("denied by user");
                }
                match name {
                    "fs_write" => self.fs_write(args),
                    "fs_patch" => self.fs_patch(args),
                    "shell_run" => self.shell_run(args).await,
                    _ => unreachable!(),
                }
            }
            other => bail!("unknown tool: {other}"),
        }
    }

    fn fs_read(&self, args: &Value) -> Result<String> {
        let path = args
            .get("path")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow!("path is required"))?;
        let full = self.resolve(path)?;

        let text = fs::read_to_string(&full)
            .with_context(|| format!("cannot read {}", full.display()))?;

        let start = args.get("start").and_then(Value::as_u64).unwrap_or(1) as usize;
        let end = args
            .get("end")
            .and_then(Value::as_u64)
            .unwrap_or(u64::MAX) as usize;

        let mut out = String::new();
        for (index, line) in text.lines().enumerate() {
            let number = index + 1;
            if number >= start && number <= end {
                out.push_str(&format!("{number:>5}  {line}\n"));
                if out.len() >= MAX_TOOL_OUTPUT {
                    out.push_str("… (truncated)\n");
                    break;
                }
            }
        }

        if out.is_empty() {
            bail!("no lines in range {start}..{end}");
        }
        Ok(out)
    }

    fn fs_list(&self, args: &Value) -> Result<String> {
        let path = args.get("path").and_then(Value::as_str).unwrap_or(".");
        let depth = args.get("depth").and_then(Value::as_u64).unwrap_or(2) as usize;
        let root = self.resolve(path)?;

        let mut out = String::new();
        walk(&root, depth, "", &mut out);
        if out.is_empty() {
            return Ok("(empty)".to_string());
        }
        Ok(truncate(out, MAX_TOOL_OUTPUT))
    }

    fn fs_grep(&self, args: &Value) -> Result<String> {
        let query = args
            .get("query")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow!("query is required"))?;
        let glob = args.get("glob").and_then(Value::as_str).unwrap_or("");
        let max = args
            .get("max_results")
            .and_then(Value::as_u64)
            .unwrap_or(50) as usize;

        let root = self.resolve(args.get("path").and_then(Value::as_str).unwrap_or("."))?;
        let needle = query.to_lowercase();
        let mut hits = Vec::new();
        grep(&root, &needle, glob, max, &mut hits);

        if hits.is_empty() {
            return Ok("no matches".to_string());
        }
        Ok(truncate(hits.join("\n"), MAX_TOOL_OUTPUT))
    }

    fn fs_write(&self, args: &Value) -> Result<String> {
        let path = args
            .get("path")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow!("path is required"))?;
        let content = args
            .get("content")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow!("content is required"))?;

        let full = self.resolve_for_write(path)?;
        if let Some(parent) = full.parent() {
            fs::create_dir_all(parent)
                .with_context(|| format!("cannot create {}", parent.display()))?;
        }
        fs::write(&full, content).with_context(|| format!("cannot write {}", full.display()))?;

        Ok(format!(
            "wrote {} bytes to {}",
            content.len(),
            full.display()
        ))
    }

    fn fs_patch(&self, args: &Value) -> Result<String> {
        let path = args
            .get("path")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow!("path is required"))?;
        let old = args
            .get("old")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow!("old is required"))?;
        let new = args
            .get("new")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow!("new is required"))?;

        let full = self.resolve(path)?;
        let text = fs::read_to_string(&full)
            .with_context(|| format!("cannot read {}", full.display()))?;

        let matches = text.matches(old).count();
        if matches == 0 {
            bail!("old text not found in {}", full.display());
        }
        if matches > 1 {
            bail!("old text is not unique ({matches} matches) in {}", full.display());
        }

        let updated = text.replacen(old, new, 1);
        fs::write(&full, updated).with_context(|| format!("cannot write {}", full.display()))?;

        Ok(format!("patched {}", full.display()))
    }

    async fn shell_run(&self, args: &Value) -> Result<String> {
        let command = args
            .get("command")
            .and_then(Value::as_str)
            .ok_or_else(|| anyhow!("command is required"))?;

        let cwd = match args.get("cwd").and_then(Value::as_str) {
            Some(path) => self.resolve(path)?,
            None => self.cwd.clone(),
        };

        let timeout_ms = args
            .get("timeout_ms")
            .and_then(Value::as_u64)
            .unwrap_or(120_000)
            .min(600_000);

        let mut command_builder = if cfg!(windows) {
            let mut builder = tokio::process::Command::new("pwsh");
            builder.args(["-NoProfile", "-NonInteractive", "-Command", command]);
            builder
        } else {
            let mut builder = tokio::process::Command::new("sh");
            builder.args(["-lc", command]);
            builder
        };

        command_builder
            .current_dir(&cwd)
            .kill_on_drop(true);

        let output = tokio::time::timeout(
            Duration::from_millis(timeout_ms),
            command_builder.output(),
        )
        .await
        .map_err(|_| anyhow!("command timed out after {timeout_ms} ms"))?
        .with_context(|| format!("failed to run command in {}", cwd.display()))?;

        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        let code = output.status.code().unwrap_or(-1);

        Ok(truncate(
            format!("exit {code}\n--- stdout ---\n{stdout}\n--- stderr ---\n{stderr}"),
            MAX_TOOL_OUTPUT,
        ))
    }

    fn resolve(&self, path: &str) -> Result<PathBuf> {
        let raw = Path::new(path);
        let full = if raw.is_absolute() {
            raw.to_path_buf()
        } else {
            self.cwd.join(raw)
        };

        let canonical = full
            .canonicalize()
            .with_context(|| format!("path does not exist: {}", full.display()))?;

        if !canonical.starts_with(&self.cwd) {
            bail!("path is outside the workspace");
        }
        Ok(canonical)
    }

    fn resolve_for_write(&self, path: &str) -> Result<PathBuf> {
        let raw = Path::new(path);
        let full = if raw.is_absolute() {
            raw.to_path_buf()
        } else {
            self.cwd.join(raw)
        };
        let full = normalize(&full);

        if let Ok(canonical) = full.canonicalize() {
            if !canonical.starts_with(&self.cwd) {
                bail!("path is outside the workspace");
            }
            return Ok(canonical);
        }

        if !full.starts_with(&self.cwd) {
            bail!("path is outside the workspace");
        }

        let parent = full.parent().ok_or_else(|| anyhow!("invalid path"))?;
        fs::create_dir_all(parent)
            .with_context(|| format!("cannot create {}", parent.display()))?;

        let canonical_parent = parent
            .canonicalize()
            .with_context(|| format!("cannot resolve {}", parent.display()))?;

        if !canonical_parent.starts_with(&self.cwd) {
            bail!("path is outside the workspace");
        }

        let name = full.file_name().ok_or_else(|| anyhow!("invalid file name"))?;
        Ok(canonical_parent.join(name))
    }
}

fn normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            std::path::Component::ParentDir => {
                out.pop();
            }
            std::path::Component::CurDir => {}
            other => out.push(other.as_os_str()),
        }
    }
    out
}

fn walk(dir: &Path, depth: usize, indent: &str, out: &mut String) {
    if depth == 0 || out.len() >= MAX_TOOL_OUTPUT {
        return;
    }

    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };

    let mut items: Vec<_> = entries.flatten().collect();
    items.sort_by_key(|entry| entry.file_name());

    for entry in items {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();

        if name.starts_with('.') && name != ".env.example" {
            continue;
        }
        if SKIP_DIRS.contains(&name.as_str()) {
            continue;
        }

        let is_dir = path.is_dir();
        out.push_str(&format!("{indent}{name}{}\n", if is_dir { "/" } else { "" }));
        if is_dir {
            walk(&path, depth - 1, &format!("{indent}  "), out);
        }
        if out.len() >= MAX_TOOL_OUTPUT {
            out.push_str("… (truncated)\n");
            return;
        }
    }
}

fn grep(dir: &Path, needle: &str, glob: &str, max: usize, hits: &mut Vec<String>) {
    if hits.len() >= max || dir.to_string_lossy().contains("target") {
        return;
    }

    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };

    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();

        if name.starts_with('.') || SKIP_DIRS.contains(&name.as_str()) {
            continue;
        }

        if path.is_dir() {
            grep(&path, needle, glob, max, hits);
        } else {
            if !glob.is_empty() && !name.ends_with(glob.trim_start_matches('*')) {
                continue;
            }
            let Ok(meta) = entry.metadata() else { continue };
            if meta.len() > 1_500_000 {
                continue;
            }
            let Ok(text) = fs::read_to_string(&path) else {
                continue;
            };
            for (index, line) in text.lines().enumerate() {
                if line.to_lowercase().contains(needle) {
                    let shown = line.trim();
                    let shown = if shown.chars().count() > 220 {
                        format!("{}…", shown.chars().take(220).collect::<String>())
                    } else {
                        shown.to_string()
                    };
                    hits.push(format!(
                        "{}:{}: {}",
                        path.strip_prefix(dir).unwrap_or(&path).display(),
                        index + 1,
                        shown
                    ));
                    if hits.len() >= max {
                        return;
                    }
                }
            }
        }
    }
}

fn truncate(mut value: String, max: usize) -> String {
    if value.len() > max {
        value.truncate(max);
        value.push_str("\n… (truncated)");
    }
    value
}

fn tool_specs() -> Value {    json!([
        {
            "type": "function",
            "function": {
                "name": "fs_read",
                "description": "Read a text file inside the workspace. Returns numbered lines.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string", "description": "Relative path, e.g. src/main.rs" },
                        "start": { "type": "integer", "description": "First line, 1-based" },
                        "end": { "type": "integer", "description": "Last line, inclusive" }
                    },
                    "required": ["path"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "fs_list",
                "description": "List a directory tree inside the workspace.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string", "description": "Relative directory, default ." },
                        "depth": { "type": "integer", "description": "How deep to walk, default 2" }
                    }
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "fs_grep",
                "description": "Case-insensitive text search across the workspace. Returns path:line: text.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": { "type": "string" },
                        "glob": { "type": "string", "description": "Optional suffix filter, e.g. .rs" },
                        "max_results": { "type": "integer", "description": "Default 50" }
                    },
                    "required": ["query"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "sysinfo",
                "description": "Return OS, architecture, workspace path and process id.",
                "parameters": { "type": "object", "properties": {} }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "fs_write",
                "description": "Create or overwrite a text file inside the workspace. Requires user approval.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string" },
                        "content": { "type": "string" }
                    },
                    "required": ["path", "content"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "fs_patch",
                "description": "Replace one unique fragment in a text file. Fails if the fragment is missing or appears more than once. Requires user approval.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "path": { "type": "string" },
                        "old": { "type": "string" },
                        "new": { "type": "string" }
                    },
                    "required": ["path", "old", "new"]
                }
            }
        },
        {
            "type": "function",
            "function": {
                "name": "shell_run",
                "description": "Run a non-interactive shell command in the workspace. Requires user approval. Returns exit code, stdout and stderr, truncated.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "command": { "type": "string" },
                        "cwd": { "type": "string" },
                        "timeout_ms": { "type": "integer", "description": "Default 120000, max 600000" }
                    },
                    "required": ["command"]
                }
            }
        }
    ])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workspace(name: &str) -> PathBuf {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "corax-test-{name}-{}-{stamp}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn agent(dir: &Path) -> Agent {
        Agent::new(
            OpenAiProvider::new("test", "http://127.0.0.1:9", None),
            "test",
            "",
            dir,
        )
    }

    #[test]
    fn fs_read_numbers_lines_and_respects_range() {
        let dir = workspace("read");
        fs::write(dir.join("a.txt"), "one\ntwo\nthree\n").unwrap();

        let out = agent(&dir)
            .fs_read(&json!({ "path": "a.txt", "start": 2, "end": 3 }))
            .unwrap();

        assert!(out.contains("2  two"));
        assert!(out.contains("3  three"));
        assert!(!out.contains("one"));

        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn fs_read_rejects_path_outside_workspace() {
        let dir = workspace("outside-read");
        let outside = std::env::temp_dir().join(format!(
            "corax-outside-{}-{}.txt",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        fs::write(&outside, "secret").unwrap();

        let error = agent(&dir)
            .fs_read(&json!({ "path": outside.to_string_lossy() }))
            .unwrap_err()
            .to_string();

        assert!(error.contains("outside"));

        fs::remove_file(outside).ok();
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn fs_write_creates_nested_directories() {
        let dir = workspace("write");
        let out = agent(&dir)
            .fs_write(&json!({ "path": "nested/deep/note.txt", "content": "hi" }))
            .unwrap();

        assert!(out.contains("wrote"));
        assert_eq!(
            fs::read_to_string(dir.join("nested/deep/note.txt")).unwrap(),
            "hi"
        );

        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn fs_write_rejects_parent_escape() {
        let dir = workspace("escape");
        let error = agent(&dir)
            .fs_write(&json!({ "path": "../escape.txt", "content": "x" }))
            .unwrap_err()
            .to_string();

        assert!(error.contains("outside"));
        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn fs_patch_requires_a_unique_fragment() {
        let dir = workspace("patch");
        fs::write(dir.join("f.txt"), "a a").unwrap();
        let agent = agent(&dir);

        let error = agent
            .fs_patch(&json!({ "path": "f.txt", "old": "a", "new": "b" }))
            .unwrap_err()
            .to_string();
        assert!(error.contains("not unique"));

        fs::write(dir.join("f.txt"), "hello").unwrap();
        agent
            .fs_patch(&json!({ "path": "f.txt", "old": "hello", "new": "bye" }))
            .unwrap();
        assert_eq!(fs::read_to_string(dir.join("f.txt")).unwrap(), "bye");

        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn fs_grep_finds_text_and_skips_noise() {
        let dir = workspace("grep");
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(
            dir.join("src/main.rs"),
            "fn main() { println!(\"needle\"); }\n",
        )
        .unwrap();
        fs::create_dir_all(dir.join("target")).unwrap();
        fs::write(dir.join("target/skip.rs"), "needle").unwrap();

        let out = agent(&dir)
            .fs_grep(&json!({ "query": "needle", "glob": ".rs" }))
            .unwrap();

        assert!(out.contains("main.rs"));
        assert!(!out.contains("skip.rs"));

        fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn fs_list_skips_build_directories() {
        let dir = workspace("list");
        fs::create_dir_all(dir.join("src")).unwrap();
        fs::write(dir.join("src/main.rs"), "").unwrap();
        fs::create_dir_all(dir.join("target")).unwrap();

        let out = agent(&dir)
            .fs_list(&json!({ "path": ".", "depth": 2 }))
            .unwrap();

        assert!(out.contains("src/"));
        assert!(out.contains("main.rs"));
        assert!(!out.contains("target"));

        fs::remove_dir_all(dir).ok();
    }

    #[tokio::test]
    async fn shell_run_returns_output_and_exit_code() {
        let dir = workspace("shell");
        let command = if cfg!(windows) {
            "Write-Output hello"
        } else {
            "echo hello"
        };

        let out = agent(&dir)
            .shell_run(&json!({ "command": command }))
            .await
            .unwrap();

        assert!(out.contains("hello"));
        assert!(out.contains("exit 0"));

        fs::remove_dir_all(dir).ok();
    }

    #[tokio::test]
    async fn gate_resolves_allow_and_deny() {
        let gate = Arc::new(Gate::new());

        let allowed = gate.wait("allow".to_string());
        assert!(gate.resolve("allow", true));
        assert!(allowed.await);

        let denied = gate.wait("deny".to_string());
        assert!(gate.resolve("deny", false));
        assert!(!denied.await);

        assert!(!gate.resolve("missing", true));
    }

    #[tokio::test]
    async fn gate_denies_all_pending() {
        let gate = Arc::new(Gate::new());

        let first = gate.wait("a".to_string());
        let second = gate.wait("b".to_string());
        gate.deny_all();

        assert!(!first.await);
        assert!(!second.await);
        assert!(!gate.resolve("a", true));
    }
}
