import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_TOOLS } from '../tools-spec.mjs';

const PHONE_TOOLS = [
  'phone_call',
  'phone_message',
  'phone_notifications',
  'phone_voice',
  'phone_apps',
  'phone_telemetry',
  'phone_hardware',
  'phone_shell',
];

test('exposes the full tool set', () => {
  assert.equal(ALL_TOOLS.length, 17);
});

test('every phone tool is present', () => {
  const names = new Set(ALL_TOOLS.map((t) => t.name));
  for (const n of PHONE_TOOLS) assert.ok(names.has(n), `missing ${n}`);
});

test('tool names are unique', () => {
  const names = ALL_TOOLS.map((t) => t.name);
  assert.equal(new Set(names).size, names.length);
});

test('every tool has a name, description and object schema', () => {
  for (const t of ALL_TOOLS) {
    assert.ok(t.name && typeof t.name === 'string', 'name');
    assert.ok(t.description && t.description.length > 10, `description for ${t.name}`);
    assert.equal(t.parameters?.type, 'object', `parameters for ${t.name}`);
  }
});

test('phone_voice supports listen and speak', () => {
  const v = ALL_TOOLS.find((t) => t.name === 'phone_voice');
  assert.deepEqual(v.parameters.properties.action.enum.sort(), ['listen', 'speak']);
});
