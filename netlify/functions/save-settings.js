const { ok, fail, readBody } = require('./lib/http');
const db = require('./lib/supabase-rest');

function parseSettings(input) {
  const out = { ...input };
  const nums = ['fixed_lot_size','max_lot_size','max_trades_per_day','pending_expiry_minutes','proof_rr','proof_timeout_minutes','protection_rr','final_tp_rr','max_spread_points','min_setup_score','min_displacement_atr','sl_buffer_atr','trail_after_rr','trailing_distance_rr','monitor_interval_seconds','magic_number','cooldown_minutes_after_close'];
  for (const k of nums) if (out[k] !== undefined && out[k] !== '') out[k] = Number(out[k]);
  const bools = ['bot_enabled','auto_trading_enabled','test_mode','one_active_trade_only','move_sl_to_breakeven_at_protection','require_active_window_for_new_setups','allow_synthetic_data'];
  for (const k of bools) if (out[k] !== undefined) out[k] = out[k] === true || out[k] === 'true' || out[k] === 'on';
  out.updated_by = 'dashboard';
  return out;
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  if (event.httpMethod !== 'POST') return fail(405, 'POST required.');
  try {
    const body = await readBody(event);
    const settings = await db.saveSettings(parseSettings(body));
    return ok({ settings });
  } catch (e) { return fail(500, e.message); }
};
