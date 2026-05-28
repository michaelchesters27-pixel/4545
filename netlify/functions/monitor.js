const { ok, fail } = require('./lib/http');
const db = require('./lib/supabase-rest');
const { fetchLastPrice } = require('./lib/market-data');
const { processTick } = require('./lib/trade-manager');

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  try {
    const settings = await db.getSettings();
    const active = await db.activeTrades();
    if (!active || !active.length) return ok({ message: 'No active trade to monitor.' });
    const price = await fetchLastPrice(settings);
    const results = [];
    for (const trade of active) results.push(await processTick(trade, price, settings, 'netlify_monitor'));
    return ok({ price, results });
  } catch (e) { return fail(500, e.message); }
};
