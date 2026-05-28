const { ok, fail } = require('./lib/http');
const db = require('./lib/supabase-rest');

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  try {
    const [settings, state, active, trades, events] = await Promise.all([
      db.getSettings(), db.getState(), db.activeTrades(), db.latestTrades(20), db.latestEvents(30)
    ]);
    return ok({ settings, state: state.state, active_trade: active?.[0] || null, active_trades: active || [], trades, events });
  } catch (e) { return fail(500, e.message); }
};
