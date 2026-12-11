const AG = window.AntiGem;

async function ensureChannels() {
  if (AG.permissions.query('notifications') !== 'granted') return;
  await AG.notify.channel({
    id: 'ultron-alerts',
    name: 'ULTRON Alerts',
    description: 'Thermal, battery, and background guardian notifications',
    importance: 'high',
    vibrate: [0, 100, 60, 120],
    lights: '#FF2A4B',
  }).catch(() => {});
  await AG.notify.channel({
    id: 'ultron-briefing',
    name: 'ULTRON Briefings',
    description: 'Scheduled intelligence briefings and directives',
    importance: 'default',
    sound: true,
  }).catch(() => {});
}

AG.background.on('ultron-guardian', async (task) => {
  const status = await AG.device.status().catch(() => null);
  const bridgeUrl = (AG.storage.get('settings', {})?.bridgeUrl || 'http://127.0.0.1:7747').replace(/\/+$/, '');
  const token = AG.storage.get('bridgeToken', '');

  let telemetry = null;
  if (token && AG.permissions.query('localhost') === 'granted') {
    try {
      const r = await fetch(`${bridgeUrl}/api/telemetry`, {
        headers: { 'X-Ultron-Token': token },
      });
      if (r.ok) telemetry = await r.json();
    } catch {}
  }

  const batteryPct = telemetry?.battery?.percentage ?? status?.battery?.level ?? null;
  const tempC = telemetry?.battery?.temperature ?? null;
  const charging = telemetry?.battery?.status === 'CHARGING' || status?.battery?.charging;

  localStorage.setItem(
    'ultron_last_guardian',
    JSON.stringify({
      at: Date.now(),
      reason: task.reason,
      batteryPct,
      tempC,
      charging: Boolean(charging),
      online: Boolean(status?.network?.online),
      bridgeOnline: Boolean(telemetry),
    })
  );

  if (AG.permissions.query('notifications') !== 'granted') return;
  await ensureChannels();

  if (tempC !== null && tempC >= 43) {
    await AG.notify.show({
      id: 'ultron-thermal',
      channel: 'ultron-alerts',
      title: `ULTRON Thermal Warning (${tempC}°C)`,
      body: `Battery temperature hit ${tempC}°C at ${batteryPct ?? '?'}% charge. Reduce heavy workloads.`,
      color: '#E11D48',
      priority: 'high',
    });
  } else if (batteryPct !== null && batteryPct <= 20 && !charging) {
    await AG.notify.show({
      id: 'ultron-low-bat',
      channel: 'ultron-alerts',
      title: `ULTRON Power Alert (${batteryPct}%)`,
      body: 'Battery is running low. Connect power to preserve autonomy.',
      color: '#E11D48',
      priority: 'high',
    });
  }
});

AG.background.on('ultron-briefing', async () => {
  if (AG.permissions.query('notifications') !== 'granted') return;
  await ensureChannels();
  const status = await AG.device.status().catch(() => null);
  const bat = status?.battery?.level != null ? `${status.battery.level}%` : 'unknown';
  const net = status?.network?.online ? status.network.type : 'offline';
  await AG.notify.show({
    id: 'ultron-briefing',
    channel: 'ultron-briefing',
    title: 'ULTRON Systems Ready',
    body: `Power at ${bat} · Network: ${net}. Tap to open Voice Core or send a directive.`,
    color: '#E11D48',
    actions: [
      { id: 'open', title: 'Open Core', open: true },
      { id: 'directive', title: 'Directive', reply: { placeholder: 'Command ULTRON...' } },
    ],
  });
});

AG.background.on('notification', async (task) => {
  const e = task.data;
  if (!e) return;
  if (e.reply) {
    const queue = JSON.parse(localStorage.getItem('ultron_pending_directives') || '[]');
    queue.push({ text: e.reply, at: Date.now(), fromNotification: e.id });
    localStorage.setItem('ultron_pending_directives', JSON.stringify(queue));
    if (AG.permissions.query('notifications') === 'granted') {
      await AG.notify.show({
        id: e.id || 'ultron-briefing',
        channel: 'ultron-briefing',
        silent: true,
        title: 'ULTRON Directive Queued',
        body: `"${e.reply}" — Open ULTRON to review execution.`,
        color: '#E11D48',
      }).catch(() => {});
    }
  }
});
