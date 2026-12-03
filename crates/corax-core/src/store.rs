use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::{Context, Result};
use rusqlite::{params, Connection};
use serde::Serialize;

const SCHEMA: &str = r#"
CREATE TABLE IF NOT EXISTS sessions (
    id         TEXT PRIMARY KEY,
    title      TEXT NOT NULL,
    mode       TEXT,
    persona    TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS messages (
    id         TEXT PRIMARY KEY,
    session_id TEXT NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    role       TEXT NOT NULL,
    origin     TEXT,
    content    TEXT NOT NULL,
    meta       TEXT,
    created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_messages_session
    ON messages(session_id, created_at);
"#;

#[derive(Debug, Clone, Serialize)]
pub struct Session {
    pub id: String,
    pub title: String,
    pub mode: Option<String>,
    pub persona: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct Message {
    pub id: String,
    pub session_id: String,
    pub role: String,
    pub origin: Option<String>,
    pub content: String,
    pub meta: Option<String>,
    pub created_at: i64,
}

/// SQLite-backed history. One connection behind a mutex is enough for a
/// single-user desktop app; WAL keeps readers from blocking the writer.
#[derive(Clone)]
pub struct Store {
    conn: Arc<Mutex<Connection>>,
}

impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)
                .with_context(|| format!("cannot create {}", parent.display()))?;
        }

        let conn = Connection::open(path)
            .with_context(|| format!("cannot open {}", path.display()))?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;")
            .context("cannot configure sqlite")?;

        Self::init(conn)
    }

    pub fn open_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch("PRAGMA foreign_keys=ON;")?;
        Self::init(conn)
    }

    fn init(conn: Connection) -> Result<Self> {
        conn.execute_batch(SCHEMA)?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn default_path() -> PathBuf {
        std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."))
            .join("Corax")
            .join("corax.db")
    }

    pub fn create_session(
        &self,
        title: &str,
        mode: Option<&str>,
        persona: Option<&str>,
    ) -> Result<String> {
        let id = new_id("ses");
        let now = now();

        let conn = self.conn.lock().expect("sqlite mutex");
        conn.execute(
            "INSERT INTO sessions (id, title, mode, persona, created_at, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![id, title, mode, persona, now, now],
        )?;

        Ok(id)
    }

    pub fn list_sessions(&self, limit: usize) -> Result<Vec<Session>> {
        let conn = self.conn.lock().expect("sqlite mutex");
        let mut statement = conn.prepare(
            "SELECT id, title, mode, persona, created_at, updated_at
             FROM sessions
             ORDER BY updated_at DESC, rowid DESC
             LIMIT ?1",
        )?;

        let rows = statement.query_map(params![limit as i64], |row| {
            Ok(Session {
                id: row.get(0)?,
                title: row.get(1)?,
                mode: row.get(2)?,
                persona: row.get(3)?,
                created_at: row.get(4)?,
                updated_at: row.get(5)?,
            })
        })?;

        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn append_message(
        &self,
        session_id: &str,
        role: &str,
        origin: Option<&str>,
        content: &str,
        meta: Option<&str>,
    ) -> Result<String> {
        let id = new_id("msg");
        let now = now();

        let conn = self.conn.lock().expect("sqlite mutex");
        conn.execute(
            "INSERT INTO messages (id, session_id, role, origin, content, meta, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![id, session_id, role, origin, content, meta, now],
        )?;
        conn.execute(
            "UPDATE sessions SET updated_at = ?1 WHERE id = ?2",
            params![now, session_id],
        )?;

        Ok(id)
    }

    pub fn messages(&self, session_id: &str, limit: usize) -> Result<Vec<Message>> {
        let conn = self.conn.lock().expect("sqlite mutex");
        let mut statement = conn.prepare(
            "SELECT id, session_id, role, origin, content, meta, created_at
             FROM messages
             WHERE session_id = ?1
             ORDER BY created_at ASC, rowid ASC
             LIMIT ?2",
        )?;

        let rows = statement.query_map(params![session_id, limit as i64], |row| {
            Ok(Message {
                id: row.get(0)?,
                session_id: row.get(1)?,
                role: row.get(2)?,
                origin: row.get(3)?,
                content: row.get(4)?,
                meta: row.get(5)?,
                created_at: row.get(6)?,
            })
        })?;

        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }

    pub fn delete_session(&self, session_id: &str) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex");
        conn.execute("DELETE FROM sessions WHERE id = ?1", params![session_id])?;
        Ok(())
    }

    /// Drop untitled chats that never received a message. The UI no longer
    /// persists empty conversations, so leftovers from older builds are safe
    /// to remove on startup.
    pub fn prune_empty_sessions(&self) -> Result<usize> {
        let conn = self.conn.lock().expect("sqlite mutex");
        let removed = conn.execute(
            "DELETE FROM sessions
             WHERE title = 'Новый разговор'
               AND NOT EXISTS (
                   SELECT 1 FROM messages WHERE messages.session_id = sessions.id
               )",
            [],
        )?;
        Ok(removed)
    }

    /// Give a still-unnamed session a title from its first user message.
    pub fn autotitle(&self, session_id: &str, title: &str) -> Result<()> {
        let conn = self.conn.lock().expect("sqlite mutex");
        conn.execute(
            "UPDATE sessions
             SET title = ?1, updated_at = ?2
             WHERE id = ?3 AND (title = 'Новый разговор' OR title = '')",
            params![title, now(), session_id],
        )?;
        Ok(())
    }

    pub fn session_exists(&self, session_id: &str) -> Result<bool> {
        let conn = self.conn.lock().expect("sqlite mutex");
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM sessions WHERE id = ?1",
            params![session_id],
            |row| row.get(0),
        )?;
        Ok(count > 0)
    }
}

fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

fn new_id(prefix: &str) -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    format!("{prefix}_{nanos:x}_{:x}", std::process::id())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_and_lists_sessions() {
        let store = Store::open_memory().unwrap();
        let id = store
            .create_session("Test", Some("code"), Some("operator"))
            .unwrap();

        let sessions = store.list_sessions(10).unwrap();
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].id, id);
        assert_eq!(sessions[0].title, "Test");
        assert_eq!(sessions[0].mode.as_deref(), Some("code"));
    }

    #[test]
    fn appends_messages_in_order() {
        let store = Store::open_memory().unwrap();
        let id = store.create_session("Chat", None, None).unwrap();

        store
            .append_message(&id, "user", Some("chat"), "hello", None)
            .unwrap();
        store
            .append_message(
                &id,
                "assistant",
                Some("chat"),
                "hi",
                Some("{\"model\":\"test\"}"),
            )
            .unwrap();

        let messages = store.messages(&id, 10).unwrap();
        assert_eq!(messages.len(), 2);
        assert_eq!(messages[0].role, "user");
        assert_eq!(messages[1].content, "hi");
        assert_eq!(messages[1].meta.as_deref(), Some("{\"model\":\"test\"}"));
    }

    #[test]
    fn rejects_message_for_unknown_session() {
        let store = Store::open_memory().unwrap();
        let error = store
            .append_message("missing", "user", None, "x", None)
            .unwrap_err()
            .to_string();

        assert!(error.to_lowercase().contains("foreign key"));
    }

    #[test]
    fn deletes_messages_with_session() {
        let store = Store::open_memory().unwrap();
        let id = store.create_session("Temp", None, None).unwrap();
        store
            .append_message(&id, "user", None, "x", None)
            .unwrap();

        store.delete_session(&id).unwrap();

        assert!(store.messages(&id, 10).unwrap().is_empty());
        assert!(!store.session_exists(&id).unwrap());
    }

    #[test]
    fn prunes_only_untitled_empty_sessions() {
        let store = Store::open_memory().unwrap();
        let empty = store.create_session("Новый разговор", None, None).unwrap();
        let used = store.create_session("Новый разговор", None, None).unwrap();
        let named = store.create_session("План", None, None).unwrap();

        store
            .append_message(&used, "user", None, "hi", None)
            .unwrap();

        let removed = store.prune_empty_sessions().unwrap();

        assert_eq!(removed, 1);
        assert!(!store.session_exists(&empty).unwrap());
        assert!(store.session_exists(&used).unwrap());
        assert!(store.session_exists(&named).unwrap());
    }

    #[test]
    fn autotitles_only_the_default_session() {
        let store = Store::open_memory().unwrap();
        let id = store.create_session("Новый разговор", None, None).unwrap();

        store.autotitle(&id, "Первый вопрос").unwrap();
        assert_eq!(store.list_sessions(10).unwrap()[0].title, "Первый вопрос");

        store.autotitle(&id, "Второй вопрос").unwrap();
        assert_eq!(store.list_sessions(10).unwrap()[0].title, "Первый вопрос");
    }
}
