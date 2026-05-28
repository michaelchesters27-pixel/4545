const { ok, fail } = require('./lib/http');
const db = require('./lib/supabase-rest');
const { londonStamp, addMinutes } = require('./lib/time');

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  try {
    const direction = event.queryStringParameters?.direction || 'BUY';
    const entry = Number(event.queryStringParameters?.entry || 2350);
    const stopDistance = Number(event.queryStringParameters?.stop_distance || 3);
    const sign = direction === 'BUY' ? 1 : -1;
    const sl = entry - sign * stopDistance;
    const tp = entry + sign * stopDistance * 1.5;
    const row = {
      symbol: 'XAU/USD', direction, status: 'PENDING', setup_type: 'MANUAL_TEST_SEED',
      entry, sl, current_sl: sl, original_sl: sl, tp,
      proof_price: entry + sign * stopDistance * 0.3,
      protection_price: entry + sign * stopDistance * 0.5,
      stop_distance: stopDistance,
      proof_rr: 0.3, protection_rr: 0.5, final_tp_rr: 1.5,
      pending_expiry_at: addMinutes(new Date(), 45).toISOString(),
      score: 99, source: 'seed-test', test_mode: true, auto_trading_enabled: false,
      strategy_snapshot: { london_time: londonStamp(), note: 'Manual seed for testing UI and MT5 tick reports.' },
      manager_snapshot: { proof_rr: 0.3, protection_rr: 0.5, final_tp_rr: 1.5 }
    };
    const trade = (await db.insert('trade_setups', [row]))?.[0];
    await db.logEvent(trade.id, 'TEST_SEEDED', 'Manual test trade inserted.', row);
    return ok({ trade });
  } catch (e) { return fail(500, e.message); }
};
