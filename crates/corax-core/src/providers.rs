use std::pin::Pin;
use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use futures_util::{Stream, StreamExt};
use reqwest::Client;
use serde_json::Value;

/// One item from an upstream SSE stream.
#[derive(Debug)]
pub enum StreamItem {
    /// A raw OpenAI-compatible chunk.
    Chunk(Value),
    /// The upstream sent `data: [DONE]`.
    Done,
}

/// OpenAI-compatible provider. Covers DeepSeek, OpenRouter, Ollama,
/// LM Studio and llama-swap — they all speak the same wire format.
#[derive(Clone)]
pub struct OpenAiProvider {
    pub name: String,
    pub base: String,
    pub key: Option<String>,
    client: Client,
}

impl OpenAiProvider {
    pub fn new(name: impl Into<String>, base: impl Into<String>, key: Option<String>) -> Self {
        Self {
            name: name.into(),
            base: base.into().trim_end_matches('/').to_string(),
            key,
            client: Client::builder()
                .connect_timeout(Duration::from_secs(15))
                .timeout(Duration::from_secs(600))
                .build()
                .expect("reqwest client"),
        }
    }

    fn request(&self, body: &Value) -> reqwest::RequestBuilder {
        let mut request = self
            .client
            .post(format!("{}/chat/completions", self.base))
            .json(body);

        if let Some(key) = &self.key {
            request = request.bearer_auth(key);
        }
        request
    }

    pub async fn chat(&self, body: Value) -> Result<Value> {
        let response = self
            .request(&body)
            .send()
            .await
            .with_context(|| format!("{} request failed", self.name))?;

        let status = response.status();
        let text = response.text().await.unwrap_or_default();

        if !status.is_success() {
            return Err(anyhow!("{} upstream {}: {}", self.name, status, text));
        }

        serde_json::from_str(&text)
            .with_context(|| format!("{} returned invalid JSON", self.name))
    }

    pub async fn chat_stream(
        &self,
        body: Value,
    ) -> Result<Pin<Box<dyn Stream<Item = Result<StreamItem>> + Send>>> {
        let response = self
            .request(&body)
            .send()
            .await
            .with_context(|| format!("{} stream request failed", self.name))?;

        let status = response.status();
        if !status.is_success() {
            let text = response.text().await.unwrap_or_default();
            return Err(anyhow!("{} upstream {}: {}", self.name, status, text));
        }

        let mut bytes = Box::pin(response.bytes_stream());

        let stream = async_stream::stream! {
            // Byte buffer, not String: a multi-byte UTF-8 character may be split
            // across network chunks. We only decode complete SSE lines.
            let mut buffer: Vec<u8> = Vec::new();

            while let Some(chunk) = bytes.next().await {
                let chunk = match chunk {
                    Ok(chunk) => chunk,
                    Err(err) => {
                        yield Err(anyhow!("stream error: {err}"));
                        return;
                    }
                };

                buffer.extend_from_slice(&chunk);

                while let Some(position) = buffer.iter().position(|byte| *byte == b'\n') {
                    let mut line: Vec<u8> = buffer.drain(..=position).collect();
                    line.pop();
                    if line.last() == Some(&b'\r') {
                        line.pop();
                    }

                    let line = String::from_utf8_lossy(&line);
                    let Some(data) = line.strip_prefix("data:") else {
                        continue;
                    };
                    let data = data.trim();

                    if data.is_empty() {
                        continue;
                    }
                    if data == "[DONE]" {
                        yield Ok(StreamItem::Done);
                        return;
                    }

                    match serde_json::from_str::<Value>(data) {
                        Ok(value) => yield Ok(StreamItem::Chunk(value)),
                        Err(err) => tracing::debug!("skip malformed SSE chunk: {err}"),
                    }
                }
            }
        };

        Ok(Box::pin(stream))
    }
}
