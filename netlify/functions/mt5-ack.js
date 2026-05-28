const { ok, fail, readBody } = require('./lib/http');
const { verifyBridgeToken } = require('./lib/env');
const db = require('./lib/supabase-rest');

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  if (event.httpMethod !== 'POST') return fail(405, 'POST required.');
  try {
    if (!verifyBridgeToken(event)) return fail(401, 'Invalid or missing bridge token.');
    const body = await readBody(event);
    const id = body.command_id;
    if (!id) return fail(400, 'command_id required.');
    const rows = await db.update('mt5_commands', `id=eq.${id}`, { status: body.status || 'ACKED', response: body, updated_at: new Date().toISOString() });
    if (body.trade_id && body.message) await db.logEvent(body.trade_id, 'MT5_ACK', body.message, body);
    return ok({ command: rows?.[0] || null });
  } catch (e) { return fail(500, e.message); }
};
