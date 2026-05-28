const { ok, fail } = require('./lib/http');
const db = require('./lib/supabase-rest');
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  try {
    const limit = Number(event.queryStringParameters?.limit || 50);
    const [trades, events] = await Promise.all([db.latestTrades(limit), db.latestEvents(limit)]);
    return ok({ trades, events });
  } catch (e) { return fail(500, e.message); }
};
