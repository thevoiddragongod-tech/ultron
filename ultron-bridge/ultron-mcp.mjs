#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL_TOOLS, BRIDGE_TOOLS } from './tools-spec.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BRIDGE_URL = process.env.ULTRON_BRIDGE_URL || 'http://127.0.0.1:7747';
const SECRET_PATH = path.join(__dirname, 'data', 'internal.secret');
const REQ_ID = process.env.ULTRON_REQ_ID || '';

function getInternalSecret() {
  try {
    const s = fs.readFileSync(SECRET_PATH, 'utf8').trim();
    if (s) return s;
  } catch {}
  return process.env.ULTRON_INTERNAL_SECRET || '';
}

const BRIDGE_NAMES = new Set(BRIDGE_TOOLS.map((t) => t.name));

let useContentLength = false;

function sendMessage(msg) {
  const json = JSON.stringify(msg);
  if (useContentLength) {
    const bytes = Buffer.byteLength(json, 'utf8');
    process.stdout.write(`Content-Length: ${bytes}\r\n\r\n${json}`);
  } else {
    process.stdout.write(json + '\n');
  }
}

async function callBridge(endpoint, body) {
  const res = await fetch(`${BRIDGE_URL}${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Ultron-Internal': getInternalSecret(),
    },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    throw new Error(data?.error || data?.stderr || `HTTP ${res.status}`);
  }
  return data;
}

async function handleRequest(req) {
  const { id, method, params } = req;

  if (method === 'initialize') {
    sendMessage({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: params?.protocolVersion || '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'ultron-mcp', version: '2.0.0' },
      },
    });
    return;
  }

  if (method === 'notifications/initialized' || method === 'ping') {
    if (id !== undefined) sendMessage({ jsonrpc: '2.0', id, result: {} });
    return;
  }

  if (method === 'tools/list') {
    sendMessage({
      jsonrpc: '2.0',
      id,
      result: {
        tools: ALL_TOOLS.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: t.parameters,
        })),
      },
    });
    return;
  }

  if (method === 'tools/call') {
    const toolName = params?.name;
    const args = params?.arguments || {};
    try {
      const endpoint = BRIDGE_NAMES.has(toolName)
        ? '/internal/bridge-tool'
        : '/internal/client-tool';
      const data = await callBridge(endpoint, {
        reqId: REQ_ID,
        toolName,
        args,
      });
      sendMessage({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          isError: Boolean(data?.error && !data?.ok),
        },
      });
    } catch (err) {
      sendMessage({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify({ error: err.message }) }],
          isError: true,
        },
      });
    }
    return;
  }

  if (id !== undefined) {
    sendMessage({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  }
}

let buffer = Buffer.alloc(0);

function processBuffer() {
  while (buffer.length > 0) {
    const headStr = buffer.slice(0, Math.min(buffer.length, 64)).toString('utf8');
    if (headStr.startsWith('Content-Length:')) {
      useContentLength = true;
      const sepIdx = buffer.indexOf('\r\n\r\n');
      if (sepIdx === -1) return;
      const header = buffer.slice(0, sepIdx).toString('utf8');
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      if (!match) {
        buffer = buffer.slice(sepIdx + 4);
        continue;
      }
      const len = Number(match[1]);
      const total = sepIdx + 4 + len;
      if (buffer.length < total) return;
      const payload = buffer.slice(sepIdx + 4, total).toString('utf8');
      buffer = buffer.slice(total);
      try {
        handleRequest(JSON.parse(payload));
      } catch (err) {
        process.stderr.write(`MCP parse error: ${err.message}\n`);
      }
    } else {
      const nlIdx = buffer.indexOf('\n');
      if (nlIdx === -1) return;
      const line = buffer.slice(0, nlIdx).toString('utf8').trim();
      buffer = buffer.slice(nlIdx + 1);
      if (!line) continue;
      try {
        handleRequest(JSON.parse(line));
      } catch (err) {
        process.stderr.write(`MCP line error: ${err.message}\n`);
      }
    }
  }
}

process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  processBuffer();
});

process.stdin.on('end', () => process.exit(0));
