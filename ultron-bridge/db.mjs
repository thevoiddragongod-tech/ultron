import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export class UltronDB {
  constructor(dbPath) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        brain TEXT NOT NULL DEFAULT 'opencode',
        model TEXT NOT NULL DEFAULT 'opencode/hy4-flash-free',
        cli_session_id TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        tools_json TEXT,
        stats_json TEXT,
        created_at INTEGER NOT NULL,
        FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);

      CREATE TABLE IF NOT EXISTS memories (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        key TEXT NOT NULL UNIQUE,
        category TEXT NOT NULL DEFAULT 'fact',
        content TEXT NOT NULL,
        importance INTEGER NOT NULL DEFAULT 5,
        pinned INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS routines (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        command TEXT NOT NULL,
        interval_minutes INTEGER NOT NULL DEFAULT 60,
        enabled INTEGER NOT NULL DEFAULT 0,
        last_run_at INTEGER,
        last_status TEXT,
        last_output TEXT,
        created_at INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tool_audit (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        source TEXT NOT NULL,
        tool_name TEXT NOT NULL,
        args_json TEXT,
        ok INTEGER NOT NULL,
        duration_ms INTEGER NOT NULL,
        output_preview TEXT,
        created_at INTEGER NOT NULL
      );
    `);

    const countRow = this.db.prepare('SELECT COUNT(*) AS cnt FROM routines').get();
    if (countRow.cnt === 0) {
      const now = Date.now();
      const ins = this.db.prepare(
        'INSERT INTO routines (name, command, interval_minutes, enabled, created_at) VALUES (?, ?, ?, ?, ?)'
      );
      ins.run('Phone Health Snapshot', 'bash ~/projects/phonehealth/health.sh', 60, 0, now);
      ins.run('Bridge & Storage Disk Audit', 'df -h /data /storage/emulated/0 && free -m', 120, 0, now);
    }
  }

  listConversations(limit = 40) {
    return this.db
      .prepare('SELECT * FROM conversations ORDER BY updated_at DESC LIMIT ?')
      .all(limit);
  }

  getConversation(id) {
    const conv = this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
    if (!conv) return null;
    const messages = this.db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC')
      .all(id);
    return { ...conv, messages };
  }

  upsertConversation({ id, title, brain, model, cliSessionId }) {
    const now = Date.now();
    const existing = this.db.prepare('SELECT id, cli_session_id FROM conversations WHERE id = ?').get(id);
    if (!existing) {
      this.db
        .prepare(
          'INSERT INTO conversations (id, title, brain, model, cli_session_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
        )
        .run(id, title || 'New Directive', brain || 'opencode', model || 'opencode/hy4-flash-free', cliSessionId || null, now, now);
    } else {
      this.db
        .prepare(
          'UPDATE conversations SET title = COALESCE(?, title), brain = COALESCE(?, brain), model = COALESCE(?, model), cli_session_id = COALESCE(?, cli_session_id), updated_at = ? WHERE id = ?'
        )
        .run(title ?? null, brain ?? null, model ?? null, cliSessionId ?? null, now, id);
    }
    return this.db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  }

  deleteConversation(id) {
    this.db.prepare('DELETE FROM conversations WHERE id = ?').run(id);
  }

  addMessage({ id, conversationId, role, content, tools, stats }) {
    const now = Date.now();
    this.db
      .prepare(
        'INSERT INTO messages (id, conversation_id, role, content, tools_json, stats_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        id,
        conversationId,
        role,
        content,
        tools ? JSON.stringify(tools) : null,
        stats ? JSON.stringify(stats) : null,
        now
      );
    this.db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?').run(now, conversationId);
  }

  saveMemory({ key, category = 'fact', content, importance = 6, pinned = false }) {
    const now = Date.now();
    const cleanKey = String(key || '').trim() || `mem-${now}`;
    const imp = Math.min(10, Math.max(1, Number(importance) || 6));
    const pin = pinned ? 1 : 0;
    this.db
      .prepare(
        `INSERT INTO memories (key, category, content, importance, pinned, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET
           category = excluded.category,
           content = excluded.content,
           importance = excluded.importance,
           pinned = excluded.pinned,
           updated_at = excluded.updated_at`
      )
      .run(cleanKey, String(category || 'fact'), String(content || ''), imp, pin, now, now);
    return this.db.prepare('SELECT * FROM memories WHERE key = ?').get(cleanKey);
  }

  listMemories(limit = 100) {
    return this.db
      .prepare('SELECT * FROM memories ORDER BY pinned DESC, importance DESC, updated_at DESC LIMIT ?')
      .all(limit);
  }

  searchMemories(query, limit = 20) {
    const q = `%${String(query || '').trim()}%`;
    return this.db
      .prepare(
        'SELECT * FROM memories WHERE key LIKE ? OR category LIKE ? OR content LIKE ? ORDER BY pinned DESC, importance DESC, updated_at DESC LIMIT ?'
      )
      .all(q, q, q, limit);
  }

  deleteMemory(id) {
    this.db.prepare('DELETE FROM memories WHERE id = ?').run(Number(id));
  }

  topMemoriesForPrompt(limit = 10) {
    return this.db
      .prepare('SELECT key, category, content, pinned FROM memories ORDER BY pinned DESC, importance DESC, updated_at DESC LIMIT ?')
      .all(limit);
  }

  listRoutines() {
    return this.db.prepare('SELECT * FROM routines ORDER BY id ASC').all();
  }

  getRoutine(id) {
    return this.db.prepare('SELECT * FROM routines WHERE id = ?').get(Number(id));
  }

  createRoutine({ name, command, intervalMinutes = 60, enabled = true }) {
    const now = Date.now();
    const res = this.db
      .prepare(
        'INSERT INTO routines (name, command, interval_minutes, enabled, created_at) VALUES (?, ?, ?, ?, ?)'
      )
      .run(
        String(name || 'Routine'),
        String(command || 'echo ok'),
        Math.max(1, Number(intervalMinutes) || 60),
        enabled ? 1 : 0,
        now
      );
    return this.getRoutine(res.lastInsertRowid);
  }

  updateRoutine(id, patch) {
    const cur = this.getRoutine(id);
    if (!cur) return null;
    this.db
      .prepare(
        'UPDATE routines SET name = ?, command = ?, interval_minutes = ?, enabled = ?, last_run_at = ?, last_status = ?, last_output = ? WHERE id = ?'
      )
      .run(
        patch.name ?? cur.name,
        patch.command ?? cur.command,
        patch.intervalMinutes !== undefined ? Math.max(1, Number(patch.intervalMinutes)) : cur.interval_minutes,
        patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : cur.enabled,
        patch.lastRunAt ?? cur.last_run_at,
        patch.lastStatus ?? cur.last_status,
        patch.lastOutput ?? cur.last_output,
        Number(id)
      );
    return this.getRoutine(id);
  }

  deleteRoutine(id) {
    this.db.prepare('DELETE FROM routines WHERE id = ?').run(Number(id));
  }

  recordAudit({ source, toolName, args, ok, durationMs, outputPreview }) {
    const now = Date.now();
    const preview = typeof outputPreview === 'string'
      ? outputPreview.slice(0, 600)
      : JSON.stringify(outputPreview ?? '').slice(0, 600);
    this.db
      .prepare(
        'INSERT INTO tool_audit (source, tool_name, args_json, ok, duration_ms, output_preview, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      )
      .run(
        String(source || 'bridge'),
        String(toolName || 'unknown'),
        JSON.stringify(args ?? {}),
        ok ? 1 : 0,
        Math.max(0, Math.round(durationMs || 0)),
        preview,
        now
      );
  }

  listAudit(limit = 50) {
    return this.db
      .prepare('SELECT * FROM tool_audit ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(limit);
  }
}
