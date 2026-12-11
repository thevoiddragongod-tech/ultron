import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UltronDB } from '../db.mjs';

function tempDb() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ultron-db-'));
  return new UltronDB(path.join(dir, 'test.db'));
}

test('conversation lifecycle: create, list, get with messages', () => {
  const db = tempDb();
  const conv = db.upsertConversation({ id: 'conv-1', title: 'First', brain: 'opencode', model: 'm1' });
  assert.equal(conv.id, 'conv-1');
  assert.equal(conv.title, 'First');

  db.addMessage({ id: 'msg-1', conversationId: 'conv-1', role: 'user', content: 'hello' });
  db.addMessage({ id: 'msg-2', conversationId: 'conv-1', role: 'assistant', content: 'boss' });

  const listed = db.listConversations(10);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, 'conv-1');

  const full = db.getConversation('conv-1');
  assert.equal(full.messages.length, 2);
  assert.equal(full.messages[0].content, 'hello');
  assert.equal(full.messages[1].role, 'assistant');
});

test('conversation delete removes its messages too', () => {
  const db = tempDb();
  db.upsertConversation({ id: 'conv-del', title: 'Bye' });
  db.addMessage({ id: 'm1', conversationId: 'conv-del', role: 'user', content: 'x' });
  db.deleteConversation('conv-del');
  assert.equal(db.getConversation('conv-del'), null);
});

test('upsert updates existing conversation without losing id', () => {
  const db = tempDb();
  db.upsertConversation({ id: 'conv-u', title: 'Old' });
  const updated = db.upsertConversation({ id: 'conv-u', title: 'New', cliSessionId: 'ses_1' });
  assert.equal(updated.title, 'New');
  assert.equal(updated.cli_session_id, 'ses_1');
});

test('memory save, search and delete', () => {
  const db = tempDb();
  const mem = db.saveMemory({ key: 'wifi', content: 'Home network is UltronNet', importance: 8 });
  assert.equal(mem.key, 'wifi');
  assert.equal(mem.importance, 8);

  assert.equal(db.searchMemories('UltronNet').length, 1);
  assert.equal(db.listMemories().length, 1);

  db.deleteMemory(mem.id);
  assert.equal(db.listMemories().length, 0);
});

test('memory upsert by key', () => {
  const db = tempDb();
  db.saveMemory({ key: 'boss', content: 'likes fast work' });
  const updated = db.saveMemory({ key: 'boss', content: 'hates slow work' });
  assert.equal(updated.content, 'hates slow work');
  assert.equal(db.listMemories().length, 1);
});

test('routine create, update, delete', () => {
  const db = tempDb();
  const r = db.createRoutine({ name: 'Ping', command: 'echo hi', intervalMinutes: 15 });
  assert.equal(r.name, 'Ping');
  assert.equal(r.interval_minutes, 15);
  assert.equal(r.enabled, 1);

  const upd = db.updateRoutine(r.id, { enabled: false });
  assert.equal(upd.enabled, 0);

  db.deleteRoutine(r.id);
  assert.equal(db.getRoutine(r.id), undefined);
});
