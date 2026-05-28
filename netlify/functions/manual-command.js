const { ok, fail, readBody } = require('./lib/http');
const db = require('./lib/supabase-rest');

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  if (event.httpMethod !== 'POST') return fail(405, 'POST required.');
  try {
    const body = await readBody(event);
    const active = await db.activeTrades();
    const trade = body.trade_id ? active.find(t => t.id === body.trade_id) : active[0];
    if (!trade) return fail(404, 'No active trade found.');
    if (body.action === 'cancel') {
      await db.update('trade_setups', `id=eq.${trade.id}`, { status: 'CANCELLED', result: 'MANUAL_CANCEL', closed_at: new Date().toISOString(), close_reason: 'manual_cancel' });
      await db.queueCommand('CANCEL_ORDER', trade.id, { reason: 'manual_cancel_from_dashboard' });
      await db.logEvent(trade.id, 'MANUAL_CANCEL', 'Dashboard manually cancelled this setup.', body);
      return ok({ message: 'Cancelled.', trade_id: trade.id });
    }
    if (body.action === 'close') {
      await db.queueCommand('CLOSE_TRADE', trade.id, { reason: 'manual_close_from_dashboard' });
      await db.logEvent(trade.id, 'MANUAL_CLOSE_REQUESTED', 'Dashboard requested MT5 close.', body);
      return ok({ message: 'Close command queued.', trade_id: trade.id });
    }
    if (body.action === 'protect') {
      const new_sl = body.new_sl ? Number(body.new_sl) : Number(trade.entry);
      await db.update('trade_setups', `id=eq.${trade.id}`, { current_sl: new_sl, status: 'PROTECTED' });
      await db.queueCommand('MODIFY_SL', trade.id, { new_sl, reason: 'manual_protect_from_dashboard' });
      await db.logEvent(trade.id, 'MANUAL_PROTECT', 'Dashboard moved stop safer.', { new_sl });
      return ok({ message: 'Protect command queued.', trade_id: trade.id, new_sl });
    }
    return fail(400, 'Unknown action. Use cancel, close, or protect.');
  } catch (e) { return fail(500, e.message); }
};
