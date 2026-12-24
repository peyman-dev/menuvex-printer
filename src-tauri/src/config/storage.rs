use std::path::Path;
use rusqlite::{ Connection, params };
use crate::{ config::Config, discovery::RegisteredDevice, error::{AgentError, Result} };
pub struct Storage {
    pub(crate) db: Connection,
}
impl Storage {
    pub fn open(path: &Path) -> Result<Self> {
        let db = Connection::open(path)?;
        let version: u32 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if version > 2 {
            return Err(
                AgentError::new(
                    "SCHEMA_VERSION_UNSUPPORTED",
                    "Database belongs to a newer Hub; refusing downgrade"
                )
            );
        }
        db.busy_timeout(std::time::Duration::from_secs(5))?;
        db.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
   CREATE TABLE IF NOT EXISTS config (id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS jobs (job_id TEXT PRIMARY KEY, printer_id TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL, created_at INTEGER NOT NULL, next_at INTEGER NOT NULL, document TEXT NOT NULL, profile TEXT NOT NULL, error TEXT);
   CREATE INDEX IF NOT EXISTS jobs_due ON jobs(status,next_at,created_at);"
        )?;
        if version < 2 {
            db.execute_batch(
                "CREATE TABLE IF NOT EXISTS hub_devices (id TEXT PRIMARY KEY, json TEXT NOT NULL);
                 CREATE TABLE IF NOT EXISTS ignored_devices (id TEXT PRIMARY KEY, ignored_at INTEGER NOT NULL);
                 PRAGMA user_version=2;"
            )?;
        }
        // A crash while printing is ambiguous; do not automatically duplicate physical output.
        db.execute(
            "UPDATE jobs SET status='failed', error=?1 WHERE status='printing'",
            params![serde_json::to_string(&crate::error::AgentError::uncertain())?]
        )?;
        Ok(Self { db })
    }
    pub fn config(&self) -> Result<Config> {
        let raw = self.db.query_row("SELECT json FROM config WHERE id=1", [], |r|
            r.get::<_, String>(0)
        );
        match raw {
            Ok(s) => {
                let c: Config = serde_json::from_str(&s)?;
                c.validate()?;
                Ok(c)
            }
            Err(rusqlite::Error::QueryReturnedNoRows) => Ok(Config::default()),
            Err(e) => Err(e.into()),
        }
    }
    pub fn save_config(&self, c: &Config) -> Result<()> {
        c.validate()?;
        self.db.execute(
            "INSERT INTO config VALUES (1,?1) ON CONFLICT(id) DO UPDATE SET json=excluded.json",
            params![serde_json::to_string(c)?]
        )?;
        Ok(())
    }
    pub fn registered_devices(&self) -> Result<Vec<RegisteredDevice>> {
        let mut statement = self.db.prepare("SELECT json FROM hub_devices ORDER BY id")?;
        let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
        rows.map(|row| Ok(serde_json::from_str(&row?)?)).collect()
    }
    pub fn save_device(&self, device: &RegisteredDevice) -> Result<()> {
        self.db.execute(
            "INSERT INTO hub_devices(id,json) VALUES (?1,?2) ON CONFLICT(id) DO UPDATE SET json=excluded.json",
            params![device.id, serde_json::to_string(device)?]
        )?;
        Ok(())
    }
    pub fn remove_device(&self, id: &str) -> Result<()> {
        self.db.execute("DELETE FROM hub_devices WHERE id=?1", [id])?;
        Ok(())
    }
    pub fn remove_registered_device(&mut self, id: &str, printer_id: &str) -> Result<bool> {
        let tx = self.db.transaction()?;
        match tx.query_row("SELECT json FROM config WHERE id=1", [], |row| row.get::<_, String>(0)) {
            Ok(raw) => {
                let mut config: Config = serde_json::from_str(&raw)?;
                let original_count = config.printers.len();
                config.printers.retain(|printer| printer.id != printer_id);
                config.routes.retain(|route| route.printer_id != printer_id);
                if config.printers.len() != original_count {
                    config.validate()?;
                    tx.execute(
                        "UPDATE config SET json=?1 WHERE id=1",
                        params![serde_json::to_string(&config)?],
                    )?;
                }
            }
            Err(rusqlite::Error::QueryReturnedNoRows) => {}
            Err(problem) => return Err(problem.into()),
        }
        let removed = tx.execute("DELETE FROM hub_devices WHERE id=?1", [id])? > 0;
        tx.commit()?;
        Ok(removed)
    }
    pub fn ignored_devices(&self) -> Result<Vec<String>> {
        let mut statement = self.db.prepare("SELECT id FROM ignored_devices ORDER BY ignored_at DESC")?;
        let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<Vec<_>>>()?)
    }
    pub fn ignore_device(&self, id: &str, now: u64) -> Result<()> {
        self.db.execute(
            "INSERT INTO ignored_devices(id,ignored_at) VALUES (?1,?2) ON CONFLICT(id) DO UPDATE SET ignored_at=excluded.ignored_at",
            params![id, now as i64]
        )?;
        Ok(())
    }
    pub fn ignored_device_ids(&self) -> Result<std::collections::HashSet<String>> {
        let mut statement = self.db.prepare("SELECT id FROM ignored_devices")?;
        let rows = statement.query_map([], |row| row.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<std::collections::HashSet<_>>>()?)
    }
    pub fn unignore_device(&self, id: &str) -> Result<()> {
        self.db.execute("DELETE FROM ignored_devices WHERE id=?1", [id])?;
        Ok(())
    }
}
