// ULTRON Mini App — core logic
// Wires the 4-tab UI to the Ultron bridge (port 7747) and AntiGem APIs.

const AG = window.AntiGem || {};

const $ = (id) => document.getElementById(id);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const state = {
  bridgeUrl: 'http://127.0.0.1:7747',
  token: '',
  brain: 'opencode',
  model: 'opencode/hy4-flash-free',
  persona: 'sovereign',
  ttsEngine: 'auto',
  autoSpeak: false,
  conversationId: null,
  reqId: null,
  abortController: null,
  streaming: false,
  lastReply: '',
  handsFree: false,
  liveMode: false,
  listening: false,
  torchOn: false,
  bridgeOnline: false,
  telemetry: null,
};

function store(key, value) {
  try { AG.storage.set(key, value); } catch {}
}
function load(key, fallback) {
  try { const v = AG.storage.get(key, fallback); return v === undefined || v === null ? fallback : v; } catch { return fallback; }
}
function toast(msg) {
  try { AG.ui && AG.ui.toast && AG.ui.toast(msg); } catch { console.log('[ULTRON]', msg); }
}

/* ------------------------------------------------------------------ bridge */

async function api(path, options = {}, useToken = true) {
  const headers = Object.assign({}, options.headers || {});
  if (useToken && state.token) headers['X-Ultron-Token'] = state.token;
  if (options.body && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${state.bridgeUrl}${path}`, { ...options, headers });
  if (!res.ok) {
    let err = `${res.status}`;
    try { const j = await res.json(); err = j.error || err; } catch {}
    throw new Error(err);
  }
  return res;
}

async function apiJson(path, options = {}) {
  const res = await api(path, options);
  return res.json();
}

async function bridgeTool(toolName, args = {}) {
  return apiJson('/api/tools/exec', {
    method: 'POST',
    body: JSON.stringify({ toolName, args }),
  });
}

async function checkBridge() {
  try {
    const res = await fetch(`${state.bridgeUrl}/health`);
    const data = await res.json();
    state.bridgeOnline = Boolean(data.ok);
    setBridgeDot(state.bridgeOnline);
    setHeaderSub(state.bridgeOnline ? 'CORE LINK ACTIVE · LOCAL BRIDGE' : 'BRIDGE OFFLINE · BOOT REQUIRED');
    return state.bridgeOnline;
  } catch {
    state.bridgeOnline = false;
    setBridgeDot(false);
    setHeaderSub('BRIDGE OFFLINE · BOOT REQUIRED');
    return false;
  }
}

function setBridgeDot(online) {
  const dot = $('bridgeDot');
  if (dot) dot.classList.toggle('is-online', online);
}

function setHeaderSub(text) {
  const el = $('headerSub');
  if (el) el.textContent = text;
}

async function autoPairToken() {
  if (state.token) return true;
  const candidates = ['token.txt', 'data/token.txt', 'ultron-bridge/data/token.txt'];
  for (const p of candidates) {
    try {
      if (AG.fs && AG.fs.read) {
        const text = String(await AG.fs.read(p)).trim();
        if (/^[a-f0-9]{32,}$/i.test(text)) {
          state.token = text;
          store('bridgeToken', text);
          const el = $('cfgBridgeToken');
          if (el) el.value = text;
          return true;
        }
      }
    } catch {}
  }
  return false;
}

/* ------------------------------------------------------------------ tabs */

function switchNav(name) {
  $$('.tab-panel').forEach((p) => p.classList.toggle('is-active', p.dataset.tab === name));
  $$('.ag-navbar-item').forEach((b) => b.classList.toggle('is-active', b.dataset.nav === name));
  if (name === 'systems') loadTelemetry();
  if (name === 'cortex') { loadMemories(); loadRoutines(); loadAudit(); }
  if (name === 'matrix') scrollChat();
}

function switchSubtab(rootId, sub) {
  const root = $(rootId);
  if (!root) return;
  $$('button[data-sub]', root).forEach((b) => b.classList.toggle('is-selected', b.dataset.sub === sub));
  const panelRoot = rootId === 'systemsSubtabs' ? $('tab-systems') : $('tab-cortex');
  if (!panelRoot) return;
  $$('.subpanel', panelRoot).forEach((p) => p.classList.toggle('is-active', p.id === `sub-${sub}`));
}

/* ------------------------------------------------------------------ core canvas */

let canvasCtx = null;
let canvasPhase = 0;
function initCoreCanvas() {
  const canvas = $('coreCanvas');
  if (!canvas) return;
  canvasCtx = canvas.getContext('2d');
  function draw() {
    const ctx = canvasCtx;
    if (!ctx) return;
    const w = canvas.width, h = canvas.height, cx = w / 2, cy = h / 2;
    ctx.clearRect(0, 0, w, h);
    canvasPhase += 0.02;
    for (let ring = 0; ring < 4; ring++) {
      const r = 40 + ring * 26 + Math.sin(canvasPhase + ring) * 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = ring % 2 ? 'rgba(183,28,28,0.25)' : 'rgba(255,60,60,0.55)';
      ctx.lineWidth = ring === 0 ? 2 : 1;
      ctx.stroke();
    }
    // rotating arcs
    for (let a = 0; a < 6; a++) {
      const start = canvasPhase * (a % 2 ? 1 : -1) + (a * Math.PI) / 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 108, start, start + 0.35);
      ctx.strokeStyle = 'rgba(255,80,80,0.8)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(cx, cy, 16 + Math.sin(canvasPhase * 2) * 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,40,40,0.9)';
    ctx.fill();
    requestAnimationFrame(draw);
  }
  draw();
}

function setCoreState(text) {
  const el = $('coreStateBadge');
  if (el) el.textContent = text;
}

/* ------------------------------------------------------------------ telemetry */

async function refreshTelemetry() {
  if (!state.bridgeOnline) return null;
  try {
    const t = await apiJson('/api/telemetry');
    state.telemetry = t;
    updateTelemetryChips(t);
    renderTelemetryCards(t);
    return t;
  } catch { return null; }
}

function updateTelemetryChips(t) {
  const bat = t.battery;
  const set = (id, text) => { const el = $(id); if (el) el.textContent = text; };
  set('chipBat', `🔋 ${bat ? bat.percentage + '%' : '--'}`);
  set('chipTemp', `🌡 ${bat ? bat.temperature + '°C' : '--'}`);
  const mem = t.memory || {};
  const avail = mem.availableMb ?? mem.freeMb;
  set('chipRam', `🧠 ${avail ? (avail / 1024).toFixed(1) + ' GB' : '--'}`);
  const wifi = t.wifi;
  set('chipNet', `📡 ${wifi && wifi.ssid ? wifi.ssid : (wifi ? 'Wi-Fi' : '--')}`);
}

function renderTelemetryCards(t) {
  const box = $('telemetryCards');
  if (!box) return;
  const items = [
    { label: 'Battery', value: t.battery ? `${t.battery.percentage}%` : '--', sub: t.battery ? `${t.battery.status} · ${t.battery.temperature}°C` : '' },
    { label: 'Memory', value: t.memory ? `${Math.round((t.memory.availableMb ?? t.memory.freeMb) / 1024)} GB free` : '--', sub: t.memory ? `${t.memory.totalMb} MB total` : '' },
    { label: 'CPU Load', value: (t.loadavg || []).map((n) => n.toFixed(2)).join(' / ') || '--', sub: `${t.cpus || '--'} cores · ${t.arch || ''}` },
    { label: 'Uptime', value: t.uptimeSec ? `${Math.round(t.uptimeSec / 3600)}h` : '--', sub: `${t.hostname || 'phone'}` },
  ];
  (t.storage || []).forEach((s) => items.push({ label: `Disk ${s.mount}`, value: `${s.freeGb} GB free`, sub: `${s.usePct} used` }));
  box.innerHTML = items.map((i) => `<div class="ag-card ag-card-outlined tele-card"><div class="ag-caption ag-muted">${i.label}</div><div class="tele-value">${i.value}</div><div class="ag-caption ag-muted">${i.sub}</div></div>`).join('');
}

/* ------------------------------------------------------------------ chat stream */

function scrollChat() {
  const feed = $('chatFeed');
  if (feed) feed.scrollTop = feed.scrollHeight;
}

function addChatMessage(role, text, tools = []) {
  const feed = $('chatFeed');
  if (!feed) return null;
  const wrap = document.createElement('div');
  wrap.className = `chat-msg ${role}`;
  const label = document.createElement('div');
  label.className = 'chat-role';
  label.textContent = role === 'user' ? 'BOSS' : 'ULTRON';
  const body = document.createElement('div');
  body.className = 'chat-body';
  body.textContent = text || '';
  wrap.appendChild(label);
  wrap.appendChild(body);
  if (tools && tools.length) {
    const trace = document.createElement('div');
    trace.className = 'chat-tools';
    trace.textContent = tools.map((t) => `${t.status === 'completed' ? '✓' : '▸'} ${t.name}`).join('  ');
    wrap.appendChild(trace);
  }
  feed.appendChild(wrap);
  scrollChat();
  return body;
}

function setCoreTranscript(text) {
  const el = $('coreTranscript');
  if (el) el.textContent = text;
}

function parseSse(chunk) {
  const lines = chunk.split('\n');
  let event = 'message';
  let data = '';
  for (const line of lines) {
    if (line.startsWith('event:')) event = line.slice(6).trim();
    else if (line.startsWith('data:')) data += line.slice(5).trim();
  }
  if (!data) return null;
  try { return { event, data: JSON.parse(data) }; } catch { return { event, data: { text: data } }; }
}

async function sendDirective(text, { voice = false } = {}) {
  text = String(text || '').trim();
  if (!text) return;
  if (state.streaming) { toast('Ultron is already executing, boss'); return; }
  if (!state.bridgeOnline) { toast('Bridge offline — boot it in Cortex → Brain & Key'); return; }

  state.streaming = true;
  state.reqId = `req-${Date.now()}`;
  state.conversationId = state.conversationId || load('conversationId', `conv-${Date.now()}`);
  store('conversationId', state.conversationId);

  setCoreState('EXECUTING');
  setHeaderSub('DIRECTIVE IN PROGRESS…');
  if (!$('chatFeed').querySelector('.chat-msg')) addChatMessage('user', text);

  let bodyEl = null;
  let full = '';
  const toolTrace = new Map();

  try {
    const res = await api('/api/chat/stream', {
      method: 'POST',
      body: JSON.stringify({
        reqId: state.reqId,
        conversationId: state.conversationId,
        message: text,
        brain: state.brain,
        model: state.model,
        context: {
          voiceMode: voice || state.handsFree,
          personaIntensity: state.persona,
          grantedMcp: (load('settings', {}).grantedMcp) || [],
        },
      }),
    });

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const evt = parseSse(chunk);
        if (!evt) continue;
        const data = evt.data || {};
        if (evt.event === 'text' && data.text) {
          full += data.text;
          if (!bodyEl) bodyEl = addChatMessage('assistant', '');
          bodyEl.textContent = full;
          setCoreTranscript(full);
        } else if (evt.event === 'tool' && data.name) {
          toolTrace.set(data.id || data.name, data);
          if (bodyEl) {
            const trace = bodyEl.parentElement.querySelector('.chat-tools');
            if (trace) trace.textContent = Array.from(toolTrace.values()).map((t) => `${t.status === 'completed' ? '✓' : '▸'} ${t.name}`).join('  ');
          }
          setHeaderSub(`TOOL: ${data.name.toUpperCase()}`);
        } else if (evt.event === 'status' && data.phase) {
          setHeaderSub(`ULTRON: ${data.phase.toUpperCase()}`);
        } else if (evt.event === 'warn' && data.message) {
          toast(data.message);
        } else if (evt.event === 'error' && data.message) {
          full = `⚠ ${data.message}`;
          if (!bodyEl) bodyEl = addChatMessage('assistant', full);
          else bodyEl.textContent = full;
        }
      }
    }
  } catch (err) {
    full = `⚠ Core fault: ${err.message}`;
    if (!bodyEl) bodyEl = addChatMessage('assistant', full);
    else bodyEl.textContent = full;
  } finally {
    state.streaming = false;
    state.reqId = null;
    state.lastReply = full;
    setCoreState('STANDBY');
    setHeaderSub(state.bridgeOnline ? 'CORE LINK ACTIVE · LOCAL BRIDGE' : 'BRIDGE OFFLINE');
    if (full && (state.autoSpeak || state.liveMode) && state.ttsEngine !== 'off') speak(full, voice);
    if ((state.liveMode || state.handsFree) && full) {
      const delay = state.liveMode ? 1600 : 800;
      setTimeout(() => { if (state.liveMode || state.handsFree) startVoiceCommand(); }, delay);
    }
  }
}

/* ------------------------------------------------------------------ conversations */

async function loadConversations() {
  if (!state.bridgeOnline) return [];
  try {
    const data = await apiJson('/api/conversations');
    return data.conversations || [];
  } catch { return []; }
}

async function openConversation(id) {
  try {
    const data = await apiJson(`/api/conversations/${encodeURIComponent(id)}`);
    state.conversationId = id;
    store('conversationId', id);
    if (data.brain) state.brain = data.brain;
    if (data.model) state.model = data.model;
    const s = load('settings', {});
    s.brain = state.brain; s.model = state.model; store('settings', s);
    const brainEl = $('cfgBrain'); if (brainEl) brainEl.value = state.brain;
    const modelEl = $('cfgModel'); if (modelEl) modelEl.value = state.model;
    updateBrainPill();
    const titleEl = $('activeConvTitle');
    if (titleEl) titleEl.textContent = data.title || 'Directive';
    const feed = $('chatFeed');
    if (feed) feed.innerHTML = '';
    (data.messages || []).forEach((m) => {
      addChatMessage(m.role === 'user' ? 'user' : 'assistant', m.content || '');
    });
    toast(`Loaded: ${data.title || id}`);
  } catch (err) { toast(`Load failed: ${err.message}`); }
}

async function deleteConversation(id) {
  if (!id) return;
  try {
    await api(`/api/conversations/${encodeURIComponent(id)}`, { method: 'DELETE' });
    toast('Chat deleted, boss');
    if (state.conversationId === id) {
      state.conversationId = `conv-${Date.now()}`;
      store('conversationId', state.conversationId);
      const feed = $('chatFeed');
      if (feed) feed.innerHTML = '';
      const titleEl = $('activeConvTitle');
      if (titleEl) titleEl.textContent = 'New Directive';
    }
  } catch (err) { toast(`Delete failed: ${err.message}`); }
}

async function showConversationPicker() {
  const convs = await loadConversations();
  const overlay = $('convPickerOverlay');
  const list = $('convPickerList');
  if (!overlay || !list) { toast(`${convs.length} saved chats`); return; }
  list.innerHTML = convs.map((c) => `
    <div class="ag-card ag-card-outlined conv-item" data-conv-id="${escapeHtml(c.id)}">
      <div class="conv-item-main">
        <span class="ag-title-m">${escapeHtml(c.title || 'Directive')}</span>
        <span class="ag-caption ag-muted">${escapeHtml(c.brain || '')} · ${escapeHtml(c.model || '')}</span>
      </div>
      <div class="ag-row" style="gap:6px">
        <button class="ag-btn ag-btn-sm" data-conv-open="${escapeHtml(c.id)}" type="button">Open</button>
        <button class="ag-btn ag-btn-outlined ag-btn-sm" data-conv-delete="${escapeHtml(c.id)}" type="button">Delete</button>
      </div>
    </div>`).join('') || '<div class="ag-caption ag-muted">No saved chats yet, boss.</div>';
  overlay.hidden = false;
}

function hideConversationPicker() {
  const overlay = $('convPickerOverlay');
  if (overlay) overlay.hidden = true;
}



const WAKE_PHRASES = ['hey ultron', 'hi ultron', 'okay ultron', 'ok ultron'];

function stripWakePhrase(text) {
  const lower = text.toLowerCase();
  for (const w of WAKE_PHRASES) {
    if (lower.startsWith(w)) return text.slice(w.length).replace(/^[\s,.:!?-]+/, '');
  }
  return null;
}

async function startVoiceCommand() {
  if (!state.bridgeOnline) { toast('Bridge offline'); return; }
  if (state.listening) return;
  state.listening = true;
  setCoreState('LISTENING');
  setHeaderSub('AWAITING VOICE DIRECTIVE…');
  try {
    const out = await bridgeTool('phone_voice', { action: 'listen' });
    const transcript = String(out.transcript || out.stdout || '').trim();
    if (transcript) {
      setCoreTranscript(`Heard: "${transcript}"`);
      const rest = stripWakePhrase(transcript);
      if (rest !== null && rest.length === 0) {
        // Wake phrase alone: acknowledge and keep listening
        setCoreTranscript('"Yes, boss?"');
        await speak('Yes, boss?');
        if (state.liveMode) setTimeout(() => startVoiceCommand(), 900);
      } else {
        sendDirective(rest !== null && rest.length > 0 ? rest : transcript, { voice: true });
      }
    } else {
      setCoreState('STANDBY');
      setHeaderSub('NO VOICE DETECTED');
      setCoreTranscript('No speech detected. Tap the mic and try again, boss.');
      if (state.liveMode) setTimeout(() => startVoiceCommand(), 1200);
    }
  } catch (err) {
    setCoreState('STANDBY');
    toast(`STT failed: ${err.message}`);
    if (state.liveMode) setTimeout(() => startVoiceCommand(), 2000);
  } finally {
    state.listening = false;
  }
}

/* Gemini Live / Panda AI style continuous voice session */
function toggleLiveMode(on) {
  const next = on === undefined ? !state.liveMode : Boolean(on);
  state.liveMode = next;
  state.handsFree = next;
  const b = $('btnLiveMode');
  if (b) {
    b.setAttribute('aria-pressed', String(next));
    b.textContent = next ? '◉ LIVE ON' : '◉ Live';
    b.classList.toggle('is-live', next);
  }
  if (next) {
    setHeaderSub('LIVE SESSION · SPEAK FREELY…');
    toast('Live voice online, boss');
    startVoiceCommand();
  } else {
    stopSpeaking();
    setCoreState('STANDBY');
    setHeaderSub(state.bridgeOnline ? 'CORE LINK ACTIVE · LOCAL BRIDGE' : 'BRIDGE OFFLINE');
    toast('Live session ended');
  }
}

function stopSpeaking() {
  try { window.speechSynthesis?.cancel(); } catch {}
  if (state.bridgeOnline) bridgeTool('phone_voice', { action: 'speak', text: '' }).catch(() => {});
}

function getVoiceConfig() {
  const s = load('settings', {});
  return {
    engine: s.ttsEngine || 'auto',
    autoSpeak: Boolean(s.autoSpeak),
    grantedMcp: s.grantedMcp || [],
  };
}

async function speak(text, forceNative = false) {
  text = String(text || '').trim();
  if (!text) return;
  if (state.ttsEngine === 'off') return;
  // Strip markdown/code noise so speech sounds natural
  const clean = text
    .replace(/```[\s\S]*?```/g, ' code block omitted. ')
    .replace(/[#*_`>]/g, '')
    .replace(/https?:\/\/\S+/g, ' link ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 800);
  if (!clean) return;
  const ttsEngine = state.ttsEngine;
  const useNative = ttsEngine === 'termux' || (ttsEngine === 'auto' && !forceNative);
  if (useNative && state.bridgeOnline) {
    try {
      await bridgeTool('phone_voice', { action: 'speak', text: clean });
      return;
    } catch {}
  }
  if (ttsEngine === 'termux') return;
  try {
    const u = new SpeechSynthesisUtterance(clean);
    u.rate = 1.02;
    u.pitch = 0.95;
    u.voice = pickFemaleVoice();
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  } catch {}
}

function pickFemaleVoice() {
  try {
    const voices = window.speechSynthesis?.getVoices?.() || [];
    const preferred = ['female', 'samantha', 'zira', 'aria', 'jenny', 'sonia', 'victoria', 'google uk english female', 'google us english'];
    for (const name of preferred) {
      const v = voices.find((v) => (v.name || '').toLowerCase().includes(name));
      if (v) return v;
    }
  } catch {}
  return null;
}

/* ------------------------------------------------------------------ hardware */

async function hwAction(action, extra = {}) {
  if (!state.bridgeOnline) { toast('Bridge offline'); return null; }
  try {
    const res = await bridgeTool('phone_hardware', { action, ...extra });
    const out = $('hwOutput');
    if (out) { out.hidden = false; out.textContent = JSON.stringify(res, null, 2); }
    return res;
  } catch (err) {
    toast(`Hardware failed: ${err.message}`);
    return null;
  }
}

async function loadTelemetry() {
  const t = await refreshTelemetry();
  if (!t && !state.bridgeOnline) {
    const box = $('telemetryCards');
    if (box) box.innerHTML = '<div class="ag-caption ag-muted">Bridge offline. Boot the bridge in Cortex → Brain & Key.</div>';
  }
}

/* ------------------------------------------------------------------ memory */

async function loadMemories(query = '') {
  if (!state.bridgeOnline) return;
  try {
    const data = await apiJson(`/api/memories${query ? '?q=' + encodeURIComponent(query) : ''}`);
    const box = $('memoriesList');
    if (!box) return;
    box.innerHTML = (data.memories || []).map((m) => `
      <div class="ag-card ag-card-outlined mem-item">
        <div class="ag-row" style="justify-content:space-between"><span class="ag-title-m">${escapeHtml(m.key)}</span><span class="ag-chip">${escapeHtml(m.category)} · ${m.importance}</span></div>
        <div class="ag-body-s">${escapeHtml(m.content)}</div>
      </div>`).join('') || '<div class="ag-caption ag-muted">No memories saved yet.</div>';
  } catch {}
}

async function saveMemory() {
  const key = await promptText('Memory key/topic');
  if (!key) return;
  const content = await promptText('Memory content');
  if (!content) return;
  try {
    await apiJson('/api/memories', { method: 'POST', body: JSON.stringify({ key, content, category: 'fact', importance: 6 }) });
    toast('Memory saved');
    loadMemories();
  } catch (err) { toast(err.message); }
}

function promptText(label) {
  try { return AG.ui && AG.ui.prompt ? AG.ui.prompt(label) : window.prompt(label); } catch { return window.prompt(label); }
}

/* ------------------------------------------------------------------ routines */

async function loadRoutines() {
  if (!state.bridgeOnline) return;
  try {
    const data = await apiJson('/api/routines');
    const box = $('routinesList');
    if (!box) return;
    box.innerHTML = (data.routines || []).map((r) => `
      <div class="ag-card ag-card-outlined routine-item">
        <div class="ag-row" style="justify-content:space-between"><span class="ag-title-m">${escapeHtml(r.name)}</span><span class="ag-chip">${r.enabled ? 'ON' : 'OFF'} · ${r.interval_minutes}m</span></div>
        <div class="ag-caption ag-muted ag-mono">${escapeHtml(r.command)}</div>
        <div class="ag-row" style="gap:6px;margin-top:6px">
          <button class="ag-btn ag-btn-sm" data-routine-run="${r.id}" type="button">Run</button>
          <button class="ag-btn ag-btn-outlined ag-btn-sm" data-routine-toggle="${r.id}" data-enabled="${r.enabled}" type="button">Toggle</button>
        </div>
      </div>`).join('') || '<div class="ag-caption ag-muted">No routines.</div>';
  } catch {}
}

async function addRoutine() {
  const name = await promptText('Routine name');
  if (!name) return;
  const command = await promptText('Shell command');
  if (!command) return;
  const minutes = Number(await promptText('Interval in minutes')) || 60;
  try {
    await apiJson('/api/routines', { method: 'POST', body: JSON.stringify({ name, command, interval_minutes: minutes, enabled: true }) });
    toast('Routine created');
    loadRoutines();
  } catch (err) { toast(err.message); }
}

async function loadAudit() {
  if (!state.bridgeOnline) return;
  try {
    const data = await apiJson('/api/audit');
    const box = $('auditList');
    if (!box) return;
    box.innerHTML = (data.audit || []).slice(0, 20).map((a) => `
      <div class="ag-card ag-card-outlined audit-item">
        <span class="ag-chip ${a.ok ? 'ok' : 'err'}">${a.ok ? '✓' : '✕'}</span>
        <span class="ag-body-s ag-mono">${escapeHtml(a.tool_name)} · ${a.duration_ms}ms</span>
        <span class="ag-caption ag-muted">${escapeHtml(String(a.args_json || '').slice(0, 120))}</span>
      </div>`).join('') || '<div class="ag-caption ag-muted">No tool calls recorded.</div>';
  } catch {}
}

/* ------------------------------------------------------------------ settings */

function loadSettingsUI() {
  const s = load('settings', {});
  state.bridgeUrl = s.bridgeUrl || state.bridgeUrl;
  state.brain = s.brain || state.brain;
  state.model = s.model || state.model;
  state.persona = s.persona || state.persona;
  state.ttsEngine = s.ttsEngine || state.ttsEngine;
  state.autoSpeak = Boolean(s.autoSpeak);
  state.token = load('bridgeToken', '');

  const setVal = (id, v) => { const el = $(id); if (el && v !== undefined) el.value = v; };
  setVal('cfgBrain', state.brain);
  setVal('cfgModel', state.model);
  setVal('cfgPersona', state.persona);
  setVal('cfgTtsEngine', state.ttsEngine);
  setVal('cfgBridgeUrl', state.bridgeUrl);
  setVal('cfgBridgeToken', state.token);
  const auto = $('cfgAutoSpeak');
  if (auto) auto.checked = state.autoSpeak;
  updateBrainPill();
}

function saveSettingsUI() {
  const s = {
    bridgeUrl: ($('cfgBridgeUrl')?.value || state.bridgeUrl).replace(/\/+$/, ''),
    brain: $('cfgBrain')?.value || state.brain,
    model: $('cfgModel')?.value || state.model,
    persona: $('cfgPersona')?.value || state.persona,
    ttsEngine: $('cfgTtsEngine')?.value || state.ttsEngine,
    autoSpeak: Boolean($('cfgAutoSpeak')?.checked),
    geminiKey: $('cfgGeminiKey')?.value || '',
    openaiKey: $('cfgOpenaiKey')?.value || '',
    openaiBase: $('cfgOpenaiBase')?.value || '',
    anthropicKey: $('cfgAnthropicKey')?.value || '',
  };
  state.bridgeUrl = s.bridgeUrl;
  state.brain = s.brain;
  state.model = s.model;
  state.persona = s.persona;
  state.ttsEngine = s.ttsEngine;
  state.autoSpeak = s.autoSpeak;
  const token = $('cfgBridgeToken')?.value.trim();
  if (token) { state.token = token; store('bridgeToken', token); }
  store('settings', s);
  updateBrainPill();
  toast('Configuration saved');
  checkBridge();
}

function updateBrainPill() {
  const label = $('brainPillLabel');
  if (label) label.textContent = state.brain === 'opencode' ? 'OpenCode' : state.brain;
}

/* ------------------------------------------------------------------ client tools */

async function handleClientToolRequest(data) {
  // The bridge asks the Mini App to execute an AntiGem client tool.
  // Report an honest failure when a handler is not available, so the agent can continue.
  const callId = data.callId;
  try {
    const res = await api('/api/client-tool-result', {
      method: 'POST',
      body: JSON.stringify({ callId, error: 'Client tool execution is not wired in this Mini App build.' }),
    });
    return res;
  } catch {}
}

/* ------------------------------------------------------------------ helpers */

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ------------------------------------------------------------------ wiring */

function wireEvents() {
  // Nav tabs
  $$('.ag-navbar-item').forEach((b) => b.addEventListener('click', () => switchNav(b.dataset.nav)));

  // Subtabs
  $$('#systemsSubtabs button[data-sub]').forEach((b) => b.addEventListener('click', () => switchSubtab('systemsSubtabs', b.dataset.sub)));
  $$('#cortexSubtabs button[data-sub]').forEach((b) => b.addEventListener('click', () => switchSubtab('cortexSubtabs', b.dataset.sub)));

  // Core
  $('btnVoiceMic')?.addEventListener('click', startVoiceCommand);
  $('coreCanvas')?.addEventListener('click', startVoiceCommand);
  $('btnLiveMode')?.addEventListener('click', () => toggleLiveMode());
  $('btnHandsFree')?.addEventListener('click', () => {
    state.handsFree = !state.handsFree;
    const b = $('btnHandsFree');
    if (b) { b.setAttribute('aria-pressed', String(state.handsFree)); b.textContent = state.handsFree ? '♾ Loop: On' : '♾ Loop: Off'; }
    if (state.handsFree) startVoiceCommand();
  });
  $('btnStopVoice')?.addEventListener('click', () => {
    state.handsFree = false;
    state.liveMode = false;
    state.autoSpeak = false;
    stopSpeaking();
    const live = $('btnLiveMode');
    if (live) { live.setAttribute('aria-pressed', 'false'); live.textContent = '◉ Live'; live.classList.remove('is-live'); }
    const b = $('btnHandsFree');
    if (b) { b.setAttribute('aria-pressed', 'false'); b.textContent = '♾ Loop: Off'; }
    toast('Voice muted');
  });
  $('btnReplaySpeech')?.addEventListener('click', () => speak(state.lastReply || 'Ultron core ready, boss.'));
  $('btnTermuxStt')?.addEventListener('click', startVoiceCommand);
  $('coreQuickForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('coreQuickInput');
    const text = input?.value || '';
    if (input) input.value = '';
    sendDirective(text);
  });
  $$('.directive-btn').forEach((b) => b.addEventListener('click', () => {
    if (b.dataset.directive) sendDirective(b.dataset.directive);
    else if (b.dataset.action === 'toggle-torch') hwAction(state.torchOn ? 'torch_off' : 'torch_on').then(() => { state.torchOn = !state.torchOn; });
    else if (b.dataset.action === 'morning-briefing') sendDirective('Post an Android notification with a short ULTRON systems briefing.');
  }));

  // Matrix
  $('matrixForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('matrixInput');
    const text = input?.value || '';
    if (input) input.value = '';
    sendDirective(text);
  });
  $('btnMatrixMic')?.addEventListener('click', startVoiceCommand);
  $('btnNewChat')?.addEventListener('click', () => {
    state.conversationId = `conv-${Date.now()}`;
    store('conversationId', state.conversationId);
    const feed = $('chatFeed');
    if (feed) feed.innerHTML = '';
    const title = $('activeConvTitle');
    if (title) title.textContent = 'New Directive';
  });
  $('btnClearChat')?.addEventListener('click', () => deleteConversation(state.conversationId));
  $('btnConvPicker')?.addEventListener('click', showConversationPicker);
  $('btnConvPickerClose')?.addEventListener('click', hideConversationPicker);
  $('convPickerOverlay')?.addEventListener('click', (e) => {
    if (e.target === $('convPickerOverlay')) hideConversationPicker();
    const open = e.target.closest('[data-conv-open]');
    if (open) { hideConversationPicker(); openConversation(open.dataset.convOpen); }
    const del = e.target.closest('[data-conv-delete]');
    if (del) {
      deleteConversation(del.dataset.convDelete).then(() => {
        const item = del.closest('.conv-item');
        if (item) item.remove();
      });
    }
  });
  $('brainPill')?.addEventListener('click', () => {
    const brains = ['opencode', 'claude', 'codex'];
    const next = brains[(brains.indexOf(state.brain) + 1) % brains.length];
    state.brain = next;
    const s = load('settings', {}); s.brain = next; store('settings', s);
    updateBrainPill();
    toast(`Brain: ${next}`);
  });

  // Systems: hardware
  $('btnRefreshTelemetry')?.addEventListener('click', loadTelemetry);
  $('hwTorchBtn')?.addEventListener('click', () => hwAction(state.torchOn ? 'torch_off' : 'torch_on').then(() => { state.torchOn = !state.torchOn; }));
  $('hwVibrateBtn')?.addEventListener('click', () => hwAction('vibrate', { duration_ms: 250 }));
  $('hwWifiScanBtn')?.addEventListener('click', () => hwAction('wifi_scan'));
  $('hwLocationBtn')?.addEventListener('click', () => hwAction('location'));
  $('hwClipReadBtn')?.addEventListener('click', () => hwAction('clipboard_get'));
  $('hwNotifyBtn')?.addEventListener('click', () => hwAction('termux_notify', { title: 'ULTRON', text: 'Systems online, boss.' }));
  $('sliderBrightness')?.addEventListener('change', (e) => {
    const v = Number(e.target.value);
    const label = $('valBrightness'); if (label) label.textContent = String(v);
    hwAction('brightness', { level: v });
  });
  $('sliderVolume')?.addEventListener('change', (e) => {
    const v = Number(e.target.value);
    const label = $('valVolume'); if (label) label.textContent = String(v);
    hwAction('set_volume', { stream: 'music', volume: v });
  });
  $('ttsTestForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = $('ttsTestInput')?.value || '';
    speak(text, true);
  });
  $('shellRunForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const cmd = $('shellCmdInput')?.value || '';
    const out = $('shellOutput');
    if (out) out.textContent = '$ executing…';
    try {
      const r = await apiJson('/api/shell', { method: 'POST', body: JSON.stringify({ command: cmd }) });
      if (out) out.textContent = `$ ${cmd}\n${r.stdout || ''}${r.stderr || ''}`;
    } catch (err) { if (out) out.textContent = `$ ${cmd}\n⚠ ${err.message}`; }
  });

  // Cortex: memory / routines / audit / settings
  $('btnAddMemory')?.addEventListener('click', saveMemory);
  $('memSearchInput')?.addEventListener('input', (e) => loadMemories(e.target.value.trim()));
  $('btnAddRoutine')?.addEventListener('click', addRoutine);
  $('btnRefreshAudit')?.addEventListener('click', loadAudit);
  $('btnSaveSettings')?.addEventListener('click', saveSettingsUI);
  $('btnAutoPairBridge')?.addEventListener('click', async () => {
    const ok = await autoPairToken();
    toast(ok ? 'Bridge token auto-paired' : 'Token not found — paste it manually');
    checkBridge();
  });
  $('btnBootBridge')?.addEventListener('click', async () => {
    toast('Boot bridge from Termux: bash ~/projects/ultron-bridge/start.sh');
    await checkBridge();
  });

  // Model chips
  $$('#quickModelChips .ag-chip').forEach((b) => b.addEventListener('click', () => {
    state.brain = b.dataset.brain;
    state.model = b.dataset.model;
    const s = load('settings', {}); s.brain = state.brain; s.model = state.model; store('settings', s);
    const brainEl = $('cfgBrain'); if (brainEl) brainEl.value = state.brain;
    const modelEl = $('cfgModel'); if (modelEl) modelEl.value = state.model;
    updateBrainPill();
    toast(`Model: ${state.model}`);
  }));
}

/* ------------------------------------------------------------------ boot */

async function init() {
  loadSettingsUI();
  initCoreCanvas();
  wireEvents();
  await autoPairToken();
  const online = await checkBridge();
  if (online) {
    refreshTelemetry();
    loadMemories();
    loadRoutines();
    loadAudit();
  }
  // Poll telemetry every 15s on core tab
  setInterval(() => {
    if (state.bridgeOnline && $('tab-core')?.classList.contains('is-active')) refreshTelemetry();
  }, 15000);
}

init();