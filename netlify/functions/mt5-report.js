const { ok, fail, readBody } = require('./lib/http');
const { verifyBridgeToken } = require('./lib/env');
const db = require('./lib/supabase-rest');
const { processTick } = require('./lib/trade-manager');

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  if (event.httpMethod !== 'POST') return fail(405, 'POST required.');
  try {
    if (!verifyBridgeToken(event)) return fail(401, 'Invalid or missing bridge token.');
    const body = await readBody(event);
    const settings = await db.getSettings();
    let trade = null;
    if (body.trade_id) {
      const rows = await db.select('trade_setups', `id=eq.${body.trade_id}&select=*&limit=1`);
      trade = rows?.[0] || null;
    } else {
      const active = await db.activeTrades();
      trade = active?.[0] || null;
    }
    if (!trade) return ok({ message: 'No matching active trade.' });

    if (body.event_type === 'ORDER_PLACED') {
      await db.update('trade_setups', `id=eq.${trade.id}`, { status: 'PLACED', order_ticket: String(body.order_ticket || ''), broker_snapshot: body });
      await db.logEvent(trade.id, 'ORDER_PLACED', 'MT5 confirmed pending order placed.', body);
      return ok({ message: 'Order placement recorded.' });
    }
    if (body.event_type === 'ORDER_TRIGGERED') {
      await db.update('trade_setups', `id=eq.${trade.id}`, { status: 'TRIGGERED', triggered_at: new Date().toISOString(), order_ticket: String(body.order_ticket || trade.order_ticket || ''), broker_snapshot: body });
      await db.logEvent(trade.id, 'TRIGGERED', 'MT5 reported pending order triggered.', body);
      return ok({ message: 'Trigger recorded.' });
    }
    if (body.event_type === 'POSITION_CLOSED') {
      const result = body.result || 'CLOSED';
      await db.update('trade_setups', `id=eq.${trade.id}`, { status: 'CLOSED', result, closed_at: new Date().toISOString(), close_reason: body.close_reason || result, broker_snapshot: body });
      await db.logEvent(trade.id, result, `MT5 reported position closed: ${result}.`, body);
      return ok({ message: 'Close recorded.' });
    }

    const tick = { price: body.price, bid: body.bid, ask: body.ask };
    const result = await processTick(trade, tick, settings, 'mt5_report');
    return ok({ result });
  } catch (e) { return fail(500, e.message); }
};
