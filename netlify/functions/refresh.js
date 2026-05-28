const { ok, fail } = require('./lib/http');
const db = require('./lib/supabase-rest');
const { fetchMarketPack } = require('./lib/market-data');
const { buildTradeIdea } = require('./lib/strategy-engine');
const { isInActiveWindow, londonStamp } = require('./lib/time');

async function runScan(source = 'manual') {
  const settings = await db.getSettings();
  if (!settings.bot_enabled) {
    const state = { status: 'OFF', message: 'Bot is OFF. No new setups are created.', london_time: londonStamp(), source };
    await db.saveState(state);
    return { state, settings };
  }
  if (settings.require_active_window_for_new_setups !== false && !isInActiveWindow(settings)) {
    const state = { status: 'OUTSIDE_WINDOW', message: 'Outside active trading windows. Existing trades can still be monitored.', london_time: londonStamp(), source };
    await db.saveState(state);
    return { state, settings };
  }

  const active = await db.activeTrades();
  if (settings.one_active_trade_only !== false && active && active.length) {
    const state = { status: 'ACTIVE_TRADE_EXISTS', message: 'One active setup/trade already exists. New ideas are paused.', active_trade_id: active[0].id, london_time: londonStamp(), source };
    await db.saveState(state);
    return { state, settings, active_trade: active[0] };
  }

  const pack = await fetchMarketPack(settings);
  const idea = buildTradeIdea(pack, settings);

  if (idea.action !== 'CREATE_PENDING') {
    const state = { status: 'NO_SETUP', message: idea.reason || 'No setup.', london_time: londonStamp(), source, last_read: idea };
    await db.saveState(state);
    return { state, settings, idea };
  }

  const trade = {
    symbol: idea.symbol,
    direction: idea.direction,
    status: settings.auto_trading_enabled && !settings.test_mode ? 'PENDING' : 'PENDING',
    setup_type: idea.setup_type,
    entry: idea.entry,
    sl: idea.sl,
    current_sl: idea.current_sl,
    original_sl: idea.original_sl,
    tp: idea.tp,
    proof_price: idea.proof_price,
    protection_price: idea.protection_price,
    stop_distance: idea.stop_distance,
    proof_rr: idea.proof_rr,
    protection_rr: idea.protection_rr,
    final_tp_rr: idea.final_tp_rr,
    pending_expiry_at: idea.pending_expiry_at,
    score: idea.score,
    lot_size: Math.min(Number(settings.fixed_lot_size || 0.01), Number(settings.max_lot_size || 0.05)),
    source,
    test_mode: Boolean(settings.test_mode),
    auto_trading_enabled: Boolean(settings.auto_trading_enabled),
    strategy_snapshot: idea.strategy_snapshot,
    manager_snapshot: {
      proof_rr: settings.proof_rr,
      proof_timeout_minutes: settings.proof_timeout_minutes,
      protection_rr: settings.protection_rr,
      final_tp_rr: settings.final_tp_rr,
      weak_trade_action: settings.weak_trade_action,
      move_sl_to_breakeven_at_protection: settings.move_sl_to_breakeven_at_protection,
      trail_after_rr: settings.trail_after_rr,
      trailing_distance_rr: settings.trailing_distance_rr
    }
  };

  const inserted = (await db.insert('trade_setups', [trade]))?.[0];
  await db.logEvent(inserted.id, 'SETUP_CREATED', idea.summary, { idea });

  if (settings.auto_trading_enabled && !settings.test_mode) {
    await db.queueCommand('PLACE_PENDING', inserted.id, {
      symbol: inserted.symbol,
      direction: inserted.direction,
      entry: inserted.entry,
      sl: inserted.current_sl,
      tp: inserted.tp,
      lot_size: inserted.lot_size,
      expiry: inserted.pending_expiry_at,
      magic_number: settings.magic_number,
      comment: 'XAUUSD TriggerProof V1'
    });
    await db.logEvent(inserted.id, 'MT5_COMMAND_QUEUED', 'Pending order command queued for MT5 bridge.', {});
  } else {
    await db.logEvent(inserted.id, 'TEST_MODE', 'Trade idea logged only. Auto trading is OFF or Test Mode is ON.', { auto_trading_enabled: settings.auto_trading_enabled, test_mode: settings.test_mode });
  }

  const state = { status: 'PENDING_CREATED', message: idea.summary, active_trade_id: inserted.id, london_time: londonStamp(), source };
  await db.saveState(state);
  return { state, settings, trade: inserted, idea };
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  try {
    const source = event.queryStringParameters?.source || 'manual';
    const result = await runScan(source);
    return ok(result);
  } catch (e) { return fail(500, e.message); }
};

module.exports.runScan = runScan;
