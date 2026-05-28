const { hasSupabase, requireEnv } = require('./env');
const { DEFAULT_SETTINGS } = require('./default-settings');

function baseHeaders() {
  const key = requireEnv('SUPABASE_SERVICE_ROLE_KEY');
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation'
  };
}

function endpoint(table, query = '') {
  const base = requireEnv('SUPABASE_URL').replace(/\/$/, '');
  return `${base}/rest/v1/${table}${query ? `?${query}` : ''}`;
}

async function request(table, options = {}) {
  if (!hasSupabase()) throw new Error('Supabase env variables are missing. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  const res = await fetch(endpoint(table, options.query), {
    method: options.method || 'GET',
    headers: { ...baseHeaders(), ...(options.headers || {}) },
    body: options.body ? JSON.stringify(options.body) : undefined
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  if (!res.ok) {
    const msg = typeof data === 'object' && data?.message ? data.message : text || `Supabase ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

function enc(v) { return encodeURIComponent(v); }
async function select(table, query = 'select=*') { return request(table, { query }); }
async function insert(table, rows) { return request(table, { method: 'POST', body: rows }); }
async function update(table, query, body) { return request(table, { method: 'PATCH', query, body }); }
async function remove(table, query) { return request(table, { method: 'DELETE', query }); }

async function getSettings() {
  const rows = await select('bot_settings', 'key=eq.main&select=value&limit=1');
  if (!rows || rows.length === 0) {
    await insert('bot_settings', [{ key: 'main', value: DEFAULT_SETTINGS }]);
    return { ...DEFAULT_SETTINGS };
  }
  return { ...DEFAULT_SETTINGS, ...(rows[0].value || {}) };
}

async function saveSettings(partial) {
  const current = await getSettings();
  const value = { ...current, ...partial, updated_at: new Date().toISOString() };
  const existing = await select('bot_settings', 'key=eq.main&select=key&limit=1');
  if (existing && existing.length) await update('bot_settings', 'key=eq.main', { value });
  else await insert('bot_settings', [{ key: 'main', value }]);
  return value;
}

async function resetSettings() {
  await update('bot_settings', 'key=eq.main', { value: { ...DEFAULT_SETTINGS, updated_at: new Date().toISOString(), updated_by: 'reset' } });
  return { ...DEFAULT_SETTINGS };
}

async function getState() {
  const rows = await select('bot_state', 'id=eq.main&select=*&limit=1');
  if (!rows || !rows.length) {
    const initial = { id: 'main', state: { status: 'READY', message: 'Waiting for first scan.' } };
    await insert('bot_state', [initial]);
    return initial;
  }
  return rows[0];
}

async function saveState(state) {
  const payload = { state, updated_at: new Date().toISOString() };
  const rows = await select('bot_state', 'id=eq.main&select=id&limit=1');
  if (rows && rows.length) await update('bot_state', 'id=eq.main', payload);
  else await insert('bot_state', [{ id: 'main', ...payload }]);
  return payload;
}

async function activeTrades() {
  const statuses = ['PENDING', 'PLACED', 'TRIGGERED', 'PROTECTED', 'WEAK_REACTION'];
  const query = `status=in.(${statuses.join(',')})&select=*&order=created_at.desc`;
  return select('trade_setups', query);
}

async function latestTrades(limit = 25) {
  return select('trade_setups', `select=*&order=created_at.desc&limit=${limit}`);
}

async function latestEvents(limit = 50) {
  return select('trade_events', `select=*&order=created_at.desc&limit=${limit}`);
}

async function logEvent(trade_id, event_type, message, payload = {}) {
  const row = { trade_id, event_type, message, payload };
  return insert('trade_events', [row]);
}

async function queueCommand(command_type, trade_id, payload = {}) {
  const row = { command_type, trade_id, payload, status: 'QUEUED' };
  return insert('mt5_commands', [row]);
}

module.exports = {
  select, insert, update, remove, enc,
  getSettings, saveSettings, resetSettings,
  getState, saveState,
  activeTrades, latestTrades, latestEvents, logEvent, queueCommand
};
