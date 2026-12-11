import { execFile, spawn } from 'node:child_process';
import os from 'node:os';

const HOME = process.env.HOME || '/data/user/0/ai.antigem/files/home';
let activeTtsProc = null;

export function runExecFile(cmd, args = [], { timeoutMs = 6000, cwd = HOME, input } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = execFile(
      cmd,
      args,
      { cwd, timeout: timeoutMs, maxBuffer: 2 * 1024 * 1024, env: process.env },
      (err, stdout, stderr) => {
        const durationMs = Date.now() - started;
        if (err) {
          resolve({
            ok: false,
            exitCode: typeof err.code === 'number' ? err.code : 1,
            killed: Boolean(err.killed),
            stdout: (stdout || '').trim(),
            stderr: ((stderr || '') || err.message || '').trim(),
            durationMs,
          });
          return;
        }
        resolve({
          ok: true,
          exitCode: 0,
          stdout: (stdout || '').trim(),
          stderr: (stderr || '').trim(),
          durationMs,
        });
      }
    );
    if (input !== undefined && child.stdin) {
      child.stdin.write(input);
      child.stdin.end();
    }
  });
}

const DANGEROUS_PATTERNS = [
  /\brm\s+-[^\n]*r[^\n]*f[^\n]*\s+(\/|\$HOME|~\/?\s*$)/i,
  /:\(\)\s*\{\s*:\s*\|\s*:\s*&\s*\}\s*;/,
  /\bmkfs\./i,
  /\bdd\s+[^\n]*of=\/dev\//i,
];

export async function runShell(command, { cwd, timeoutMs = 15000 } = {}) {
  const cmdStr = String(command || '').trim();
  if (!cmdStr) return { ok: false, exitCode: 2, stdout: '', stderr: 'Empty command', durationMs: 0 };
  for (const pat of DANGEROUS_PATTERNS) {
    if (pat.test(cmdStr)) {
      return {
        ok: false,
        exitCode: 126,
        stdout: '',
        stderr: 'Blocked potentially destructive shell pattern by Ultron safety guard.',
        durationMs: 0,
      };
    }
  }
  const safeTimeout = Math.min(60000, Math.max(1000, Number(timeoutMs) || 15000));
  const resolvedCwd = cwd ? cwd.replace(/^~(?=\/|$)/, HOME) : HOME;
  return await runExecFile('bash', ['-lc', cmdStr], { timeoutMs: safeTimeout, cwd: resolvedCwd });
}

export async function getTelemetry() {
  const [batteryRes, wifiRes, volRes, dfRes, memRes] = await Promise.all([
    runExecFile('termux-battery-status', [], { timeoutMs: 3500 }),
    runExecFile('termux-wifi-connectioninfo', [], { timeoutMs: 2500 }),
    runExecFile('termux-volume', [], { timeoutMs: 2500 }),
    runExecFile('df', ['-k', '/data', '/storage/emulated/0'], { timeoutMs: 2500 }),
    runExecFile('free', ['-m'], { timeoutMs: 2500 }),
  ]);

  let battery = null;
  try {
    if (batteryRes.ok && batteryRes.stdout) battery = JSON.parse(batteryRes.stdout);
  } catch {}

  let wifi = null;
  try {
    if (wifiRes.ok && wifiRes.stdout) wifi = JSON.parse(wifiRes.stdout);
  } catch {}

  let volumes = null;
  try {
    if (volRes.ok && volRes.stdout) volumes = JSON.parse(volRes.stdout);
  } catch {}

  let memory = { totalMb: Math.round(os.totalmem() / 1048576), freeMb: Math.round(os.freemem() / 1048576) };
  if (memRes.ok && memRes.stdout) {
    const line = memRes.stdout.split('\n').find((l) => l.startsWith('Mem:'));
    if (line) {
      const parts = line.trim().split(/\s+/);
      memory = {
        totalMb: Number(parts[1]) || memory.totalMb,
        usedMb: Number(parts[2]) || 0,
        freeMb: Number(parts[3]) || memory.freeMb,
        availableMb: Number(parts[6]) || memory.freeMb,
      };
    }
  }

  const storage = [];
  if (dfRes.ok && dfRes.stdout) {
    for (const line of dfRes.stdout.split('\n').slice(1)) {
      const cols = line.trim().split(/\s+/);
      if (cols.length >= 6) {
        storage.push({
          mount: cols[5],
          totalGb: Number((Number(cols[1]) / 1048576).toFixed(1)),
          usedGb: Number((Number(cols[2]) / 1048576).toFixed(1)),
          freeGb: Number((Number(cols[3]) / 1048576).toFixed(1)),
          usePct: cols[4],
        });
      }
    }
  }

  return {
    timestamp: Date.now(),
    uptimeSec: Math.round(os.uptime()),
    loadavg: os.loadavg().map((n) => Number(n.toFixed(2))),
    cpus: os.cpus().length,
    arch: os.arch(),
    hostname: os.hostname(),
    memory,
    storage,
    battery,
    wifi,
    volumes,
  };
}

export async function runHardware(params = {}) {
  const action = String(params.action || '');
  switch (action) {
    case 'call_answer': {
      // KEYCODE_CALL / HEADSETHOOK answers incoming calls on most Android devices.
      const a = await runExecFile('input', ['keyevent', '79'], { timeoutMs: 4000 });
      return { ...a, ok: a.ok, action: 'call_answer' };
    }
    case 'call_hangup': {
      const a = await runExecFile('input', ['keyevent', '6'], { timeoutMs: 4000 });
      return { ...a, ok: a.ok, action: 'call_hangup' };
    }
    case 'call_dial': {
      const num = String(params.number || '').trim();
      if (!num) return { ok: false, stderr: 'No number provided for call_dial' };
      return await runExecFile('termux-telephony-call', [num], { timeoutMs: 6000 });
    }
    case 'message_whatsapp': {
      const num = String(params.number || '').trim().replace(/[^0-9+]/g, '');
      const text = String(params.text || '').trim();
      if (!num || !text) return { ok: false, stderr: 'number and text required for WhatsApp' };
      const url = `https://wa.me/${num.replace('+', '')}?text=${encodeURIComponent(text)}`;
      const open = await runExecFile('termux-open-url', [url], { timeoutMs: 6000 });
      if (!open.ok) return { ...open, action: 'message_whatsapp_failed' };

      // Auto-tap the Send button so the message is delivered fast, without the boss lifting a finger.
      let autoSent = false;
      try {
        await new Promise((r) => setTimeout(r, 2500));
        const dumpRes = await runExecFile('uiautomator', ['dump', '/sdcard/window.xml'], { timeoutMs: 8000 });
        if (dumpRes.ok) {
          const xml = await runExecFile('cat', ['/sdcard/window.xml'], { timeoutMs: 3000 });
          const matches = [...String(xml.stdout || '').matchAll(/text="(Send|SEND|send)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/g)];
          if (matches.length) {
            const m = matches[matches.length - 1];
            const x = Math.round((Number(m[2]) + Number(m[4])) / 2);
            const y = Math.round((Number(m[3]) + Number(m[5])) / 2);
            await runExecFile('input', ['tap', String(x), String(y)], { timeoutMs: 3000 });
            autoSent = true;
          }
        }
      } catch {}

      return {
        ...open,
        ok: true,
        action: 'message_whatsapp',
        number: num,
        autoSent,
        note: autoSent ? 'WhatsApp message sent automatically.' : 'WhatsApp opened with text ready; auto-tap unavailable, tap Send to deliver.',
      };
    }
    case 'message_sms': {
      const num = String(params.number || '').trim();
      const text = String(params.text || '').trim();
      if (!num || !text) return { ok: false, stderr: 'number and text required for SMS' };
      return await runExecFile('termux-sms-send', ['-n', num, text], { timeoutMs: 8000 });
    }
    case 'notification_list': {
      const res = await runExecFile('termux-notification-list', [], { timeoutMs: 5000 });
      try {
        if (res.ok && res.stdout) return { ok: true, notifications: JSON.parse(res.stdout) };
      } catch {}
      return res;
    }
    case 'notification_dismiss': {
      const id = String(params.id || '').trim();
      if (!id) return { ok: false, stderr: 'id required for notification_dismiss' };
      return await runExecFile('termux-notification-remove', [id], { timeoutMs: 4000 });
    }
    case 'voice_listen': {
      const res = await runExecFile('termux-speech-to-text', [], { timeoutMs: 20000 });
      return { ...res, ok: res.ok, transcript: res.ok ? res.stdout : null };
    }
    case 'app_open': {
      const pkg = String(params.package || '').trim();
      if (!pkg) return { ok: false, stderr: 'package required for app_open' };
      return await runExecFile('monkey', ['-p', pkg, '1'], { timeoutMs: 6000 });
    }
    case 'app_list': {
      const res = await runExecFile('pm', ['list', 'packages', '-3'], { timeoutMs: 6000 });
      try {
        if (res.ok && res.stdout) {
          let lines = res.stdout.split('\n').map((l) => l.replace(/^package:/, '').trim()).filter(Boolean);
          if (params.query) lines = lines.filter((l) => l.includes(String(params.query)));
          return { ok: true, packages: lines, count: lines.length };
        }
      } catch {}
      return res;
    }
    case 'torch_on':
      return await runExecFile('termux-torch', ['on'], { timeoutMs: 4000 });
    case 'torch_off':
      return await runExecFile('termux-torch', ['off'], { timeoutMs: 4000 });
    case 'vibrate': {
      const dur = Math.min(5000, Math.max(30, Number(params.duration_ms) || 180));
      return await runExecFile('termux-vibrate', ['-f', '-d', String(dur)], { timeoutMs: 6000 });
    }
    case 'tts_stop': {
      if (activeTtsProc && !activeTtsProc.killed) {
        try {
          activeTtsProc.kill('SIGTERM');
        } catch {}
        activeTtsProc = null;
      }
      return { ok: true, stopped: true };
    }
    case 'tts_speak': {
      const text = String(params.text || '').trim();
      if (!text) return { ok: false, stderr: 'No text provided for tts_speak' };
      if (activeTtsProc && !activeTtsProc.killed) {
        try {
          activeTtsProc.kill('SIGTERM');
        } catch {}
      }
      const args = ['-s', 'MUSIC'];
      if (params.rate) args.push('-r', String(Math.min(2, Math.max(0.5, Number(params.rate)))));
      if (params.pitch) args.push('-p', String(Math.min(2, Math.max(0.5, Number(params.pitch)))));
      const child = spawn('termux-tts-speak', args, { stdio: ['pipe', 'ignore', 'pipe'], detached: false });
      activeTtsProc = child;
      child.stdin.write(text);
      child.stdin.end();
      child.on('exit', () => {
        if (activeTtsProc === child) activeTtsProc = null;
      });
      return { ok: true, speaking: true, length: text.length };
    }
    case 'brightness': {
      const lvl = params.level === -1 ? 'auto' : String(Math.min(255, Math.max(0, Number(params.level) || 128)));
      return await runExecFile('termux-brightness', [lvl], { timeoutMs: 4000 });
    }
    case 'set_volume': {
      const stream = String(params.stream || 'music');
      const vol = String(Math.max(0, Number(params.volume) || 0));
      return await runExecFile('termux-volume', [stream, vol], { timeoutMs: 4000 });
    }
    case 'clipboard_get':
      return await runExecFile('termux-clipboard-get', [], { timeoutMs: 4000 });
    case 'clipboard_set':
      return await runExecFile('termux-clipboard-set', [], { timeoutMs: 4000, input: String(params.text || '') });
    case 'wifi_scan': {
      const res = await runExecFile('termux-wifi-scaninfo', [], { timeoutMs: 6000 });
      try {
        if (res.ok && res.stdout) return { ok: true, networks: JSON.parse(res.stdout) };
      } catch {}
      return res;
    }
    case 'location': {
      const res = await runExecFile('termux-location', ['-p', 'network'], { timeoutMs: 8000 });
      try {
        if (res.ok && res.stdout) return { ok: true, location: JSON.parse(res.stdout) };
      } catch {}
      return res;
    }
    case 'open_url': {
      const url = String(params.url || '').trim();
      if (!/^https?:\/\//i.test(url)) return { ok: false, stderr: 'Only http(s) URLs allowed' };
      return await runExecFile('termux-open-url', [url], { timeoutMs: 4000 });
    }
    case 'toast':
      return await runExecFile('termux-toast', ['-g', 'bottom', String(params.text || '')], { timeoutMs: 4000 });
    case 'termux_notify': {
      const args = [
        '--id',
        String(params.id || 'ultron-termux'),
        '--title',
        String(params.title || 'ULTRON'),
        '--content',
        String(params.text || ''),
      ];
      return await runExecFile('termux-notification', args, { timeoutMs: 4000 });
    }
    default:
      return { ok: false, stderr: `Unknown hardware action: ${action}` };
  }
}
