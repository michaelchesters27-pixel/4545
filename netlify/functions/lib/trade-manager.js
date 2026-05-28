const { update, logEvent, queueCommand } = require('./supabase-rest');

function round(n, dp = 2) { return Number(Number(n).toFixed(dp)); }
function nowIso() { return new Date().toISOString(); }
function sidePrice(trade, tick) {
  const bid = Number(tick.bid ?? tick.price);
  const ask = Number(tick.ask ?? tick.price);
  return trade.direction === 'BUY' ? bid : ask;
}
function entryTouched(trade, tick) {
  const bid = Number(tick.bid ?? tick.price);
  const ask = Number(tick.ask ?? tick.price);
  return trade.direction === 'BUY' ? ask >= Number(trade.entry) : bid <= Number(trade.entry);
}
function rrAtPrice(trade, price) {
  const entry = Number(trade.entry);
  const dist = Number(trade.stop_distance || Math.abs(Number(trade.entry) - Number(trade.original_sl || trade.sl)));
  if (!dist) return 0;
  return trade.direction === 'BUY' ? (price - entry) / dist : (entry - price) / dist;
}
function stopHit(trade, tick) {
  const bid = Number(tick.bid ?? tick.price);
  const ask = Number(tick.ask ?? tick.price);
  const sl = Number(trade.current_sl || trade.sl);
  return trade.direction === 'BUY' ? bid <= sl : ask >= sl;
}
function tpHit(trade, tick) {
  const bid = Number(tick.bid ?? tick.price);
  const ask = Number(tick.ask ?? tick.price);
  const tp = Number(trade.tp);
  return trade.direction === 'BUY' ? bid >= tp : ask <= tp;
}
function breakevenStop(trade, settings) {
  const buffer = Number(settings.breakeven_buffer_points || 15) * 0.01;
  return trade.direction === 'BUY' ? Number(trade.entry) + buffer : Number(trade.entry) - buffer;
}
function trailStop(trade, price, settings) {
  const dist = Number(trade.stop_distance);
  const trailing = dist * Number(settings.trailing_distance_rr || 0.35);
  return trade.direction === 'BUY' ? price - trailing : price + trailing;
}
function betterStop(trade, candidate) {
  const current = Number(trade.current_sl || trade.sl);
  return trade.direction === 'BUY' ? Math.max(current, candidate) : Math.min(current, candidate);
}

async function updateTrade(id, patch) {
  const rows = await update('trade_setups', `id=eq.${id}`, patch);
  return rows?.[0] || null;
}

async function processTick(trade, tick, settings, source = 'server_tick') {
  const id = trade.id;
  const price = sidePrice(trade, tick);
  let rr = rrAtPrice(trade, price);
  const maxRR = Math.max(Number(trade.max_rr_seen || -99), rr);
  const minRR = Math.min(Number(trade.min_rr_seen || 99), rr);

  const basePatch = {
    last_price: round(price),
    last_tick_at: nowIso(),
    max_rr_seen: round(maxRR, 3),
    min_rr_seen: round(minRR, 3)
  };

  if (['PENDING', 'PLACED'].includes(trade.status)) {
    if (new Date(trade.pending_expiry_at).getTime() < Date.now()) {
      await updateTrade(id, { ...basePatch, status: 'EXPIRED', result: 'NOT_TRIGGERED', closed_at: nowIso() });
      await queueCommand('CANCEL_ORDER', id, { reason: 'pending_expired' });
      await logEvent(id, 'EXPIRED', 'Pending order expired before trigger.', { tick, source });
      return { changed: true, action: 'EXPIRED', trade_id: id };
    }
    if (entryTouched(trade, tick)) {
      await updateTrade(id, { ...basePatch, status: 'TRIGGERED', triggered_at: nowIso() });
      await logEvent(id, 'TRIGGERED', 'Pending entry was touched. Trigger-proof check started.', { tick, source });
      return { changed: true, action: 'TRIGGERED', trade_id: id };
    }
    await updateTrade(id, basePatch);
    return { changed: false, action: 'STILL_PENDING', trade_id: id, rr };
  }

  if (!['TRIGGERED', 'PROTECTED', 'WEAK_REACTION'].includes(trade.status)) {
    return { changed: false, action: 'IGNORED_STATUS', trade_id: id, status: trade.status };
  }

  if (tpHit(trade, tick)) {
    await updateTrade(id, { ...basePatch, status: 'CLOSED', result: 'WIN', closed_at: nowIso(), close_reason: 'TP_HIT' });
    await logEvent(id, 'WIN', 'Final TP hit.', { tick, rr, source });
    return { changed: true, action: 'WIN', trade_id: id };
  }

  if (stopHit(trade, tick)) {
    await updateTrade(id, { ...basePatch, status: 'CLOSED', result: 'LOSS', closed_at: nowIso(), close_reason: 'SL_HIT' });
    await logEvent(id, 'LOSS', 'Stop loss hit.', { tick, rr, source });
    return { changed: true, action: 'LOSS', trade_id: id };
  }

  const triggeredAt = trade.triggered_at ? new Date(trade.triggered_at).getTime() : Date.now();
  const minutesLive = (Date.now() - triggeredAt) / 60000;
  const proofHit = Boolean(trade.proof_hit_at) || maxRR >= Number(settings.proof_rr || trade.proof_rr || 0.3);
  const protectionHit = Boolean(trade.protection_hit_at) || maxRR >= Number(settings.protection_rr || trade.protection_rr || 0.5);

  const patch = { ...basePatch };
  const events = [];
  let command = null;

  if (proofHit && !trade.proof_hit_at) {
    patch.proof_hit_at = nowIso();
    events.push(['PROOF_HIT', 'Price reached proof level. Trade has life.', { rr: maxRR }]);
  }

  if (protectionHit && !trade.protection_hit_at) {
    patch.protection_hit_at = nowIso();
    patch.status = 'PROTECTED';
    let newSL = Number(trade.current_sl || trade.sl);
    if (settings.move_sl_to_breakeven_at_protection !== false) newSL = betterStop(trade, breakevenStop(trade, settings));
    patch.current_sl = round(newSL);
    command = { type: 'MODIFY_SL', payload: { new_sl: round(newSL), reason: 'protection_rr_hit' } };
    events.push(['PROTECTED', 'Protection level hit. Stop moved safer.', { rr: maxRR, new_sl: round(newSL) }]);
  }

  if (maxRR >= Number(settings.trail_after_rr || 0.9)) {
    const candidate = trailStop(trade, price, settings);
    const newSL = betterStop({ ...trade, current_sl: patch.current_sl || trade.current_sl }, candidate);
    if (Math.abs(newSL - Number(trade.current_sl || trade.sl)) >= 0.05) {
      patch.current_sl = round(newSL);
      patch.status = 'PROTECTED';
      command = { type: 'MODIFY_SL', payload: { new_sl: round(newSL), reason: 'trailing_after_rr' } };
      events.push(['TRAIL_SL', 'Trailing stop updated after strong move.', { rr: maxRR, new_sl: round(newSL) }]);
    }
  }

  if (!proofHit && minutesLive >= Number(settings.proof_timeout_minutes || 9)) {
    patch.status = 'WEAK_REACTION';
    events.push(['WEAK_REACTION', 'Trade failed to reach proof level in time.', { minutes_live: round(minutesLive, 1), max_rr: round(maxRR, 3) }]);
    if ((settings.weak_trade_action || 'CLOSE_EARLY') === 'CLOSE_EARLY') {
      command = { type: 'CLOSE_TRADE', payload: { reason: 'failed_trigger_proof', max_rr: round(maxRR, 3) } };
    } else if ((settings.weak_trade_action || '') === 'TIGHTEN_ONLY') {
      const maxLoss = Number(settings.early_exit_max_loss_rr || 0.35) * Number(trade.stop_distance);
      const newSL = trade.direction === 'BUY' ? Number(trade.entry) - maxLoss : Number(trade.entry) + maxLoss;
      patch.current_sl = round(betterStop(trade, newSL));
      command = { type: 'MODIFY_SL', payload: { new_sl: patch.current_sl, reason: 'weak_reaction_tighten' } };
    }
  }

  await updateTrade(id, patch);
  for (const [type, msg, payload] of events) await logEvent(id, type, msg, { ...payload, tick, source });
  if (command) await queueCommand(command.type, id, command.payload);
  return { changed: events.length > 0 || Boolean(command), action: command?.type || 'UPDATED', trade_id: id, rr: round(rr, 3), max_rr: round(maxRR, 3), patch };
}

module.exports = { processTick, rrAtPrice, entryTouched, stopHit, tpHit };
