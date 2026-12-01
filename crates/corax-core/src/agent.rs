use std::{
    fs,
    path::{Path, PathBuf},
};

use anyhow::{anyhow, bail, Context, Result};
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

#[derive(Debug, Clone)]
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

/// A minimal, read-only agent loop. It can look, but not touch.
pub struct Agent {
    provider: OpenAiProvider,
    model: String,
    system: String,
    cwd: PathBuf,
    max_steps: usize,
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
        }
    }

    pub async fn run(&self, task: &str) -> Result<Outcome> {
        let mut messages = vec![
            json!({ "role": "system", "content": self.system }),
            json!({ "role": "user", "content": task }),
        ];
        let mut steps = Vec::new();

        for _ in 0..self.max_steps {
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

                let (ok, content) = match self.execute(&name, &args) {
                    Ok(value) => (true, value),
                    Err(error) => (false, format!("error: {error}")),
                };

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

        Ok(Outcome {
            answer: "Остановился: превышен лимит шагов.".to_string(),
            steps,
        })
    }

    fn execute(&self, name: &str, args: &Value) -> Result<String> {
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

fn tool_specs() -> Value {
    json!([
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
        }
    ])
}
