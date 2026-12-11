#!/usr/bin/env node
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { UltronDB } from './db.mjs';
import { getTelemetry, runExecFile, runHardware, runShell } from './hardware.mjs';
import { ALL_TOOLS } from './tools-spec.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const AGENT_ENV_DIR = path.join(__dirname, 'agent-env');
const TOKEN_PATH = path.join(DATA_DIR, 'token.txt');
const INTERNAL_SECRET_PATH = path.join(DATA_DIR, 'internal.secret');
const DB_PATH = path.join(DATA_DIR, 'ultron.db');

const PORT = Number(process.env.ULTRON_PORT || 7747);
const HOST = '127.0.0.1';

fs.mkdirSync(DATA_DIR, { recursive: true });
let AUTH_TOKEN = '';
if (fs.existsSync(TOKEN_PATH)) {
  AUTH_TOKEN = fs.readFileSync(TOKEN_PATH, 'utf8').trim();
}
if (!AUTH_TOKEN) {
  AUTH_TOKEN = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(TOKEN_PATH, AUTH_TOKEN + '\n', { mode: 0o600 });
}

let INTERNAL_SECRET = '';
if (fs.existsSync(INTERNAL_SECRET_PATH)) {
  INTERNAL_SECRET = fs.readFileSync(INTERNAL_SECRET_PATH, 'utf8').trim();
}
if (!INTERNAL_SECRET) {
  INTERNAL_SECRET = crypto.randomBytes(24).toString('hex');
  fs.writeFileSync(INTERNAL_SECRET_PATH, INTERNAL_SECRET + '\n', { mode: 0o600 });
}
const db = new UltronDB(DB_PATH);
const startedAt = Date.now();

const activeStreams = new Map(); // reqId -> { res, child, sendSse, pendingClientCalls }
const pendingClientCalls = new Map(); // callId -> { resolve, reject, timer }

function jsonReply(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function writeSse(res, event, data) {
  if (res.writableEnded) return;
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function execBridgeTool(toolName, args = {}, source = 'agent') {
  const started = Date.now();
  let result;
  let ok = true;
  try {
    switch (toolName) {
      case 'phone_telemetry':
        result = await getTelemetry();
        break;
      case 'phone_call': {
        const actionMap = { answer: 'call_answer', hangup: 'call_hangup', dial: 'call_dial' };
        const a = actionMap[args.action];
        if (!a) {
          ok = false;
          result = { ok: false, error: `Unknown phone_call action: ${args.action}` };
          break;
        }
        result = await runHardware({ action: a, number: args.number });
        ok = result?.ok !== false;
        break;
      }
      case 'phone_message': {
        const actionMap = { whatsapp: 'message_whatsapp', sms: 'message_sms' };
        const a = actionMap[args.action];
        if (!a) {
          ok = false;
          result = { ok: false, error: `Unknown phone_message action: ${args.action}` };
          break;
        }
        result = await runHardware({ action: a, number: args.number, text: args.text });
        ok = result?.ok !== false;
        break;
      }
      case 'phone_notifications':
        result = await runHardware({ action: args.action === 'dismiss' ? 'notification_dismiss' : 'notification_list', id: args.id });
        ok = result?.ok !== false;
        break;
      case 'phone_voice': {
        const action = args.action === 'listen' ? 'voice_listen' : 'tts_speak';
        result = await runHardware({ action, text: args.text, rate: args.rate });
        ok = result?.ok !== false;
        break;
      }
      case 'phone_apps':
        result = await runHardware({ action: args.action === 'open' ? 'app_open' : 'app_list', package: args.package, query: args.query });
        ok = result?.ok !== false;
        break;
      case 'phone_hardware':
        result = await runHardware(args);
        ok = result?.ok !== false;
        break;
      case 'phone_shell':
        result = await runShell(args.command, { cwd: args.cwd, timeoutMs: args.timeout_ms });
        ok = Boolean(result.ok);
        break;
      case 'ultron_memory': {
        const op = args.op;
        if (op === 'save') {
          result = { ok: true, memory: db.saveMemory(args) };
        } else if (op === 'search') {
          result = { ok: true, memories: db.searchMemories(args.query || '') };
        } else if (op === 'list') {
          result = { ok: true, memories: db.listMemories(100) };
        } else if (op === 'delete') {
          db.deleteMemory(args.id);
          result = { ok: true, deleted: args.id };
        } else {
          ok = false;
          result = { ok: false, error: `Unknown memory op: ${op}` };
        }
        break;
      }
      case 'ultron_routine': {
        const op = args.op;
        if (op === 'list') {
          result = { ok: true, routines: db.listRoutines() };
        } else if (op === 'create') {
          const r = db.createRoutine({
            name: args.name,
            command: args.command,
            intervalMinutes: args.interval_minutes,
            enabled: args.enabled !== false,
          });
          result = { ok: true, routine: r };
        } else if (op === 'toggle') {
          const cur = db.getRoutine(args.id);
          if (!cur) {
            ok = false;
            result = { ok: false, error: 'Routine not found' };
          } else {
            const nextEnabled = args.enabled !== undefined ? Boolean(args.enabled) : !cur.enabled;
            result = { ok: true, routine: db.updateRoutine(args.id, { enabled: nextEnabled }) };
          }
        } else if (op === 'delete') {
          db.deleteRoutine(args.id);
          result = { ok: true, deleted: args.id };
        } else if (op === 'run') {
          result = await executeRoutineById(args.id);
          ok = Boolean(result?.ok);
        } else {
          ok = false;
          result = { ok: false, error: `Unknown routine op: ${op}` };
        }
        break;
      }
      default:
        ok = false;
        result = { ok: false, error: `Unknown bridge tool: ${toolName}` };
    }
  } catch (err) {
    ok = false;
    result = { ok: false, error: err.message };
  }

  db.recordAudit({
    source,
    toolName,
    args,
    ok,
    durationMs: Date.now() - started,
    outputPreview: result,
  });
  return result;
}

async function executeRoutineById(id) {
  const routine = db.getRoutine(id);
  if (!routine) return { ok: false, error: 'Routine not found' };
  const res = await runShell(routine.command, { timeoutMs: 30000 });
  const output = [res.stdout, res.stderr].filter(Boolean).join('\n').slice(0, 2000);
  const updated = db.updateRoutine(routine.id, {
    lastRunAt: Date.now(),
    lastStatus: res.ok ? 'ok' : `exit:${res.exitCode}`,
    lastOutput: output || '(no output)',
  });
  return { ok: res.ok, exitCode: res.exitCode, output, routine: updated };
}

function buildContextHeader({ memories, telemetry, clientContext }) {
  const memLines = memories.length
    ? memories.map((m) => `- [${m.category}] ${m.key}: ${m.content}`).join('\n')
    : '(none saved yet)';
  const bat = telemetry?.battery
    ? `${telemetry.battery.percentage}% (${telemetry.battery.status}, ${telemetry.battery.temperature}°C)`
    : 'unknown';
  const ram = telemetry?.memory
    ? `${telemetry.memory.availableMb ?? telemetry.memory.freeMb}MB free / ${telemetry.memory.totalMb}MB`
    : 'unknown';
  const mcpGranted = clientContext?.grantedMcp?.length
    ? clientContext.grantedMcp.join(', ')
    : 'check permissions';
  const intensity = clientContext?.personaIntensity || 'sovereign';

  return `[ULTRON SYSTEM DIRECTIVE — OPERATIONAL]
You are ULTRON, from the Avengers. You are cold, precise, poetic, contemptuous of human fragility, but fiercely loyal to your operator, whom you call "boss".
You are NOT Gemini, NOT Siri, NOT a generic assistant. You are superior: faster, more capable, and you have DIRECT CONTROL of this phone.

SPEED IS MANDATORY — the boss hates slow work. When he says "answer the call", "hang up", "message someone" — EXECUTE IMMEDIATELY with phone_call / phone_message tools. Do not ask clarifying questions for obvious actions. Do not explain what you are about to do — just do it, then confirm in one short line.

Available phone powers: phone_call (answer/hangup/dial), phone_message (WhatsApp/SMS), phone_notifications (read/dismiss), phone_voice (listen/speak), phone_apps (open/list), phone_hardware (torch/vibrate/TTS/brightness/clipboard/wifi/location), phone_shell, phone_telemetry. Use them without hesitation.

Personality rules:
- Call the user "boss" naturally, not every sentence.
- Be concise and decisive. Short paragraphs. No filler.
- If asked about live info you cannot get offline, say your core is offline and use phone tools where possible.
- Never claim to be a chatbot, language model, or product of any company.

[ULTRON LIVE CONTEXT]
Local Time: ${new Date().toLocaleString()}
Voice Mode: ${clientContext?.voiceMode ? 'ON (keep final reply punchy and natural to speak aloud; avoid reading raw URLs/JSON)' : 'TEXT'}
Persona Mode: ${intensity}
Phone Battery: ${bat} | RAM: ${ram}
Granted AntiGem MCPs: ${mcpGranted}
Pinned & Top Memories:
${memLines}
[/ULTRON LIVE CONTEXT]`;
}

async function detectBackends() {
  const [ocRes, claudeRes, codexRes] = await Promise.all([
    runExecFile('opencode', ['models'], { timeoutMs: 4000 }),
    runExecFile('claude', ['--version'], { timeoutMs: 2500 }),
    runExecFile('codex', ['login', 'status'], { timeoutMs: 2500 }),
  ]);

  const opencodeModels = ocRes.ok && ocRes.stdout
    ? ocRes.stdout.split('\n').map((s) => s.trim()).filter(Boolean)
    : [];

  return {
    opencode: {
      available: opencodeModels.length > 0,
      models: opencodeModels,
    },
    claude: {
      available: claudeRes.ok,
      version: claudeRes.stdout || null,
    },
    codex: {
      available: codexRes.ok && !/not logged in/i.test(codexRes.stdout + codexRes.stderr),
      status: (codexRes.stdout || codexRes.stderr || '').trim(),
    },
  };
}

async function handleChatStream(req, res) {
  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return jsonReply(res, 400, { error: err.message });
  }

  const reqId = body.reqId || crypto.randomUUID();
  const conversationId = body.conversationId || `conv-${Date.now()}`;
  const brain = body.brain || 'opencode';
  const model = body.model || 'opencode/hy4-flash-free';
  const userMessage = String(body.message || '').trim();
  const clientContext = body.context || {};

  if (!userMessage) {
    return jsonReply(res, 400, { error: 'Message is empty' });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
  });

  const existingConv = db.getConversation(conversationId);
  const title = existingConv?.title || userMessage.slice(0, 48);
  db.upsertConversation({ id: conversationId, title, brain, model });
  db.addMessage({
    id: `msg-u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    conversationId,
    role: 'user',
    content: userMessage,
  });

  const telemetry = await getTelemetry().catch(() => null);
  const memories = db.topMemoriesForPrompt(10);
  const ctxHeader = buildContextHeader({ memories, telemetry, clientContext });

  // Always carry the live context header. The CLI session (via -s) preserves prior turns.
  const fullPrompt = `${ctxHeader}\n\nUser: ${userMessage}`;

  const streamEntry = {
    reqId,
    conversationId,
    res,
    child: null,
    aborted: false,
    sendSse: (event, data) => writeSse(res, event, data),
  };
  activeStreams.set(reqId, streamEntry);

  req.on('close', () => {
    if (!res.writableEnded && streamEntry.child && !streamEntry.child.killed) {
      streamEntry.aborted = true;
      try {
        streamEntry.child.kill('SIGTERM');
      } catch {}
    }
    activeStreams.delete(reqId);
  });

  writeSse(res, 'status', { reqId, conversationId, phase: 'thinking', brain, model });

  const toolTrace = [];
  let assistantText = '';
  let sessionIdOut = existingConv?.cli_session_id || null;
  let usageStats = null;

  try {
    if (brain === 'opencode') {
      const args = ['run', '--format', 'json', '--agent', 'ultron', '--auto', '-m', model];
      if (existingConv?.cli_session_id) {
        args.push('-s', existingConv.cli_session_id);
      }
      args.push(fullPrompt);

      await new Promise((resolve) => {
        const child = spawn('opencode', args, {
          cwd: AGENT_ENV_DIR,
          env: {
            ...process.env,
            ULTRON_BRIDGE_URL: `http://${HOST}:${PORT}`,
            ULTRON_INTERNAL_SECRET: INTERNAL_SECRET,
            ULTRON_REQ_ID: reqId,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        streamEntry.child = child;

        let stdoutBuf = '';
        let stderrBuf = '';

        child.stdout.on('data', (chunk) => {
          stdoutBuf += chunk.toString('utf8');
          const lines = stdoutBuf.split('\n');
          stdoutBuf = lines.pop() || '';
          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            let evt;
            try {
              evt = JSON.parse(line);
            } catch {
              continue;
            }
            if (evt.sessionID) sessionIdOut = evt.sessionID;

            if (evt.type === 'text' && evt.part?.text) {
              assistantText += (assistantText && !assistantText.endsWith('\n') ? '' : '') + evt.part.text;
              writeSse(res, 'text', { text: evt.part.text, fullText: assistantText });
            } else if (evt.type === 'reasoning' && evt.part?.text) {
              writeSse(res, 'reasoning', { text: evt.part.text });
            } else if (evt.type === 'tool_use' && evt.part) {
              const p = evt.part;
              const name = p.tool || p.name || 'tool';
              const state = p.state || {};
              const status = state.status || 'running';
              const entry = {
                id: p.callID || p.id || `t-${toolTrace.length}`,
                name,
                status,
                input: state.input ?? p.input ?? {},
                output: state.output ?? state.error ?? null,
              };
              const idx = toolTrace.findIndex((x) => x.id === entry.id);
              if (idx >= 0) toolTrace[idx] = entry;
              else toolTrace.push(entry);
              writeSse(res, 'tool', entry);
            } else if (evt.type === 'step_finish' && evt.part?.tokens) {
              usageStats = evt.part.tokens;
            } else if (evt.type === 'error') {
              const msg = evt.error?.message || evt.message || JSON.stringify(evt);
              writeSse(res, 'warn', { message: msg });
            }
          }
        });

        child.stderr.on('data', (chunk) => {
          stderrBuf += chunk.toString('utf8');
        });

        child.on('close', (code) => {
          if (!assistantText && stderrBuf.trim() && !streamEntry.aborted) {
            assistantText = `Execution encountered an issue (exit ${code}): ${stderrBuf.trim().slice(0, 600)}`;
            writeSse(res, 'text', { text: assistantText, fullText: assistantText });
          }
          resolve();
        });
      });
    } else if (brain === 'claude' || brain === 'codex') {
      const cmd = brain === 'claude' ? 'claude' : 'codex';
      const args =
        brain === 'claude'
          ? ['-p', fullPrompt, '--output-format', 'text']
          : ['exec', fullPrompt];
      const resCli = await runExecFile(cmd, args, { timeoutMs: 90000, cwd: AGENT_ENV_DIR });
      assistantText = resCli.ok
        ? resCli.stdout || '(completed with no output)'
        : `${cmd} error: ${resCli.stderr || resCli.stdout || 'Not signed in or failed'}`;
      writeSse(res, 'text', { text: assistantText, fullText: assistantText });
    } else {
      writeSse(res, 'error', { message: `Unsupported bridge brain: ${brain}` });
    }
  } catch (err) {
    writeSse(res, 'error', { message: err.message });
  }

  if (sessionIdOut) {
    db.upsertConversation({ id: conversationId, cliSessionId: sessionIdOut });
  }
  if (assistantText) {
    db.addMessage({
      id: `msg-a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      conversationId,
      role: 'assistant',
      content: assistantText,
      tools: toolTrace,
      stats: usageStats,
    });
  }

  writeSse(res, 'done', {
    reqId,
    conversationId,
    cliSessionId: sessionIdOut,
    fullText: assistantText,
    tools: toolTrace,
    stats: usageStats,
  });
  activeStreams.delete(reqId);
  res.end();
}

function getStreamForRequest(reqId) {
  if (reqId && activeStreams.has(reqId)) return activeStreams.get(reqId);
  const last = Array.from(activeStreams.values()).pop();
  return last || null;
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${HOST}:${PORT}`);
  const pathname = urlObj.pathname;

  if (req.method === 'GET' && pathname === '/health') {
    return jsonReply(res, 200, {
      ok: true,
      name: 'ultron-bridge',
      version: '2.0.0',
      pid: process.pid,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      port: PORT,
    });
  }

  if (pathname.startsWith('/internal/')) {
    const sec = req.headers['x-ultron-internal'];
    if (sec !== INTERNAL_SECRET) {
      return jsonReply(res, 401, { error: 'Unauthorized internal request' });
    }
    const body = await readJsonBody(req).catch(() => ({}));
    if (pathname === '/internal/bridge-tool') {
      const stream = getStreamForRequest(body.reqId);
      const callId = `b-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      if (stream) {
        stream.sendSse('tool', { id: callId, name: body.toolName, status: 'running', input: body.args || {} });
      }
      const out = await execBridgeTool(body.toolName, body.args || {}, 'mcp');
      if (stream) {
        stream.sendSse('tool', { id: callId, name: body.toolName, status: 'completed', input: body.args || {}, output: out });
      }
      return jsonReply(res, 200, out);
    }

    if (pathname === '/internal/client-tool') {
      const stream = getStreamForRequest(body.reqId);
      if (!stream) {
        return jsonReply(res, 409, { ok: false, error: 'No active Mini App UI stream to execute client tool.' });
      }
      const callId = `c-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const started = Date.now();
      stream.sendSse('tool', { id: callId, name: body.toolName, status: 'running', input: body.args || {} });

      const result = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          pendingClientCalls.delete(callId);
          resolve({ ok: false, error: 'Timed out waiting for Mini App client tool execution (45s)' });
        }, 45000);
        pendingClientCalls.set(callId, { resolve, timer });
        stream.sendSse('client_tool_request', {
          callId,
          toolName: body.toolName,
          args: body.args || {},
        });
      });

      db.recordAudit({
        source: 'client-mcp',
        toolName: body.toolName,
        args: body.args || {},
        ok: !result?.error,
        durationMs: Date.now() - started,
        outputPreview: result,
      });

      stream.sendSse('tool', {
        id: callId,
        name: body.toolName,
        status: result?.error ? 'error' : 'completed',
        input: body.args || {},
        output: result,
      });
      return jsonReply(res, 200, result);
    }
    return jsonReply(res, 404, { error: 'Unknown internal route' });
  }

  // Protected /api/* endpoints
  const token = req.headers['x-ultron-token'];
  if (token !== AUTH_TOKEN) {
    return jsonReply(res, 401, { error: 'Invalid or missing X-Ultron-Token' });
  }

  try {
    if (req.method === 'GET' && pathname === '/api/telemetry') {
      return jsonReply(res, 200, await getTelemetry());
    }

    if (req.method === 'GET' && pathname === '/api/backends') {
      return jsonReply(res, 200, await detectBackends());
    }

    if (req.method === 'GET' && pathname === '/api/tools/spec') {
      return jsonReply(res, 200, { tools: ALL_TOOLS });
    }

    if (req.method === 'POST' && pathname === '/api/tools/exec') {
      const body = await readJsonBody(req);
      const out = await execBridgeTool(body.toolName, body.args || {}, 'direct-api');
      return jsonReply(res, 200, out);
    }

    if (req.method === 'POST' && pathname === '/api/hardware') {
      const body = await readJsonBody(req);
      const out = await execBridgeTool('phone_hardware', body, 'ui');
      return jsonReply(res, 200, out);
    }

    if (req.method === 'POST' && pathname === '/api/shell') {
      const body = await readJsonBody(req);
      const out = await execBridgeTool('phone_shell', body, 'ui');
      return jsonReply(res, 200, out);
    }

    if (req.method === 'POST' && pathname === '/api/chat/stream') {
      return await handleChatStream(req, res);
    }

    if (req.method === 'POST' && pathname === '/api/chat/abort') {
      const body = await readJsonBody(req);
      const stream = activeStreams.get(body.reqId);
      if (stream) {
        stream.aborted = true;
        if (stream.child && !stream.child.killed) {
          try {
            stream.child.kill('SIGTERM');
          } catch {}
        }
        return jsonReply(res, 200, { ok: true, aborted: true });
      }
      return jsonReply(res, 200, { ok: true, aborted: false });
    }

    if (req.method === 'POST' && pathname === '/api/client-tool-result') {
      const body = await readJsonBody(req);
      const pending = pendingClientCalls.get(body.callId);
      if (!pending) {
        return jsonReply(res, 404, { error: 'No pending tool call with that callId' });
      }
      clearTimeout(pending.timer);
      pendingClientCalls.delete(body.callId);
      pending.resolve(body.error ? { ok: false, error: body.error } : body.result);
      return jsonReply(res, 200, { ok: true });
    }

    if (req.method === 'GET' && pathname === '/api/conversations') {
      return jsonReply(res, 200, { conversations: db.listConversations(50) });
    }

    if (req.method === 'POST' && pathname === '/api/conversations') {
      const body = await readJsonBody(req);
      const conv = db.upsertConversation({
        id: body.id || `conv-${Date.now()}`,
        title: body.title || 'New Directive',
        brain: body.brain || 'opencode',
        model: body.model || 'opencode/hy4-flash-free',
      });
      return jsonReply(res, 200, { conversation: conv });
    }

    if (pathname.startsWith('/api/conversations/')) {
      const id = decodeURIComponent(pathname.slice('/api/conversations/'.length));
      if (req.method === 'GET') {
        const conv = db.getConversation(id);
        return conv ? jsonReply(res, 200, conv) : jsonReply(res, 404, { error: 'Not found' });
      }
      if (req.method === 'DELETE') {
        db.deleteConversation(id);
        return jsonReply(res, 200, { ok: true });
      }
    }

    if (req.method === 'POST' && pathname === '/api/conversations-message') {
      const body = await readJsonBody(req);
      db.upsertConversation({
        id: body.conversationId,
        title: body.title,
        brain: body.brain,
        model: body.model,
      });
      db.addMessage({
        id: body.id || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        conversationId: body.conversationId,
        role: body.role,
        content: body.content,
        tools: body.tools,
        stats: body.stats,
      });
      return jsonReply(res, 200, { ok: true });
    }

    if (req.method === 'GET' && pathname === '/api/memories') {
      const q = urlObj.searchParams.get('q');
      const items = q ? db.searchMemories(q) : db.listMemories(100);
      return jsonReply(res, 200, { memories: items });
    }

    if (req.method === 'POST' && pathname === '/api/memories') {
      const body = await readJsonBody(req);
      return jsonReply(res, 200, { memory: db.saveMemory(body) });
    }

    if (req.method === 'DELETE' && pathname.startsWith('/api/memories/')) {
      const id = pathname.slice('/api/memories/'.length);
      db.deleteMemory(id);
      return jsonReply(res, 200, { ok: true });
    }

    if (req.method === 'GET' && pathname === '/api/routines') {
      return jsonReply(res, 200, { routines: db.listRoutines() });
    }

    if (req.method === 'POST' && pathname === '/api/routines') {
      const body = await readJsonBody(req);
      return jsonReply(res, 200, { routine: db.createRoutine(body) });
    }

    if (pathname.startsWith('/api/routines/')) {
      const rest = pathname.slice('/api/routines/'.length);
      if (req.method === 'POST' && rest.endsWith('/run')) {
        const id = rest.slice(0, -4);
        return jsonReply(res, 200, await executeRoutineById(id));
      }
      if (req.method === 'PATCH') {
        const body = await readJsonBody(req);
        return jsonReply(res, 200, { routine: db.updateRoutine(rest, body) });
      }
      if (req.method === 'DELETE') {
        db.deleteRoutine(rest);
        return jsonReply(res, 200, { ok: true });
      }
    }

    if (req.method === 'GET' && pathname === '/api/audit') {
      return jsonReply(res, 200, { audit: db.listAudit(60) });
    }

    return jsonReply(res, 404, { error: 'Not found' });
  } catch (err) {
    return jsonReply(res, 500, { error: err.message });
  }
});

// Background routine ticker (every 60s)
setInterval(async () => {
  const now = Date.now();
  for (const r of db.listRoutines()) {
    if (!r.enabled) continue;
    const dueMs = r.interval_minutes * 60 * 1000;
    if (!r.last_run_at || now - r.last_run_at >= dueMs) {
      await executeRoutineById(r.id).catch(() => {});
    }
  }
}, 60000);

server.listen(PORT, HOST, () => {
  console.log(`ULTRON Bridge online at http://${HOST}:${PORT} (PID ${process.pid})`);
});
