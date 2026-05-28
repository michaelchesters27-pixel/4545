const { candleDateKey, londonHourFromCandle } = require('./market-data');
const { addMinutes, londonStamp } = require('./time');

function round(n, dp = 2) { return Number(Number(n).toFixed(dp)); }
function clamp(n, min = 0, max = 100) { return Math.max(min, Math.min(max, n)); }

function ema(candles, period) {
  if (!candles || candles.length < period) return null;
  const k = 2 / (period + 1);
  let value = candles.slice(0, period).reduce((s, c) => s + c.close, 0) / period;
  for (let i = period; i < candles.length; i++) value = candles[i].close * k + value * (1 - k);
  return value;
}

function atr(candles, period = 14) {
  if (!candles || candles.length < period + 1) return null;
  const trs = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i], p = candles[i - 1];
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close)));
  }
  const slice = trs.slice(-period);
  return slice.reduce((s, v) => s + v, 0) / slice.length;
}

function body(c) { return Math.abs(c.close - c.open); }
function range(c) { return Math.max(0.00001, c.high - c.low); }
function directionOf(c) { return c.close >= c.open ? 'BUY' : 'SELL'; }

function htfBias(pack, settings) {
  const h1Last = pack.h1[pack.h1.length - 1];
  const h4Last = pack.h4[pack.h4.length - 1];
  const h1Ema = ema(pack.h1, Number(settings.h1_ema_period || 50));
  const h4Ema = ema(pack.h4, Number(settings.h4_ema_period || 200));
  let bull = 0, bear = 0, reasons = [];
  if (h1Ema && h1Last.close > h1Ema) { bull += 30; reasons.push('H1 close above EMA filter'); }
  if (h1Ema && h1Last.close < h1Ema) { bear += 30; reasons.push('H1 close below EMA filter'); }
  if (h4Ema && h4Last.close > h4Ema) { bull += 35; reasons.push('H4 close above EMA filter'); }
  if (h4Ema && h4Last.close < h4Ema) { bear += 35; reasons.push('H4 close below EMA filter'); }
  const h1Slope = pack.h1.length > 8 ? h1Last.close - pack.h1[pack.h1.length - 8].close : 0;
  if (h1Slope > 0) bull += 15; else if (h1Slope < 0) bear += 15;
  const direction = bull > bear + 10 ? 'BUY' : bear > bull + 10 ? 'SELL' : 'NEUTRAL';
  return { direction, bull_score: clamp(bull), bear_score: clamp(bear), h1_ema: h1Ema ? round(h1Ema) : null, h4_ema: h4Ema ? round(h4Ema) : null, reasons };
}

function previousDayLevels(m15) {
  const days = {};
  for (const c of m15) {
    const key = candleDateKey(c);
    if (!days[key]) days[key] = [];
    days[key].push(c);
  }
  const keys = Object.keys(days).sort();
  if (keys.length < 2) return [];
  const prev = days[keys[keys.length - 2]];
  return [
    { name: 'Previous Day High', type: 'PDH', side: 'HIGH', price: Math.max(...prev.map(c => c.high)) },
    { name: 'Previous Day Low', type: 'PDL', side: 'LOW', price: Math.min(...prev.map(c => c.low)) }
  ];
}

function asiaLevels(m15) {
  const currentKey = candleDateKey(m15[m15.length - 1]);
  const today = m15.filter(c => candleDateKey(c) === currentKey);
  const asia = today.filter(c => {
    const h = londonHourFromCandle(c);
    return h >= 0 && h < 8;
  });
  if (asia.length < 3) return [];
  return [
    { name: 'Asia High', type: 'ASIA_HIGH', side: 'HIGH', price: Math.max(...asia.map(c => c.high)) },
    { name: 'Asia Low', type: 'ASIA_LOW', side: 'LOW', price: Math.min(...asia.map(c => c.low)) }
  ];
}

function recentSwingLevels(m15, lookback = 36) {
  const recent = m15.slice(-(lookback + 5), -2);
  if (recent.length < 10) return [];
  return [
    { name: 'Recent Swing High', type: 'SWING_HIGH', side: 'HIGH', price: Math.max(...recent.map(c => c.high)) },
    { name: 'Recent Swing Low', type: 'SWING_LOW', side: 'LOW', price: Math.min(...recent.map(c => c.low)) }
  ];
}

function collectLevels(pack, settings) {
  let levels = [];
  if (settings.use_previous_day_levels !== false) levels = levels.concat(previousDayLevels(pack.m15));
  if (settings.use_asia_levels !== false) levels = levels.concat(asiaLevels(pack.m15));
  if (settings.use_recent_swing_levels !== false) levels = levels.concat(recentSwingLevels(pack.m15, Number(settings.lookback_swing_candles || 36)));
  const seen = new Set();
  return levels.filter(l => {
    const k = `${l.type}:${round(l.price, 1)}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function detectSweep(pack, settings, levels, atrValue) {
  const lastClosed = pack.m15[pack.m15.length - 2] || pack.m15[pack.m15.length - 1];
  const recent = pack.m15.slice(-5, -1);
  const buffer = atrValue * Number(settings.sweep_buffer_atr || 0.04);
  const candidates = [];
  for (const level of levels) {
    if (level.side === 'LOW') {
      const swept = recent.find(c => c.low < level.price - buffer && c.close > level.price);
      if (swept) candidates.push({ direction: 'BUY', level, swept_candle: swept, swept_price: swept.low, distance: level.price - swept.low });
    }
    if (level.side === 'HIGH') {
      const swept = recent.find(c => c.high > level.price + buffer && c.close < level.price);
      if (swept) candidates.push({ direction: 'SELL', level, swept_candle: swept, swept_price: swept.high, distance: swept.high - level.price });
    }
  }
  candidates.sort((a, b) => b.distance - a.distance);
  return candidates[0] || null;
}

function detectDisplacement(pack, sweep, settings, atrValue) {
  if (!sweep) return null;
  const candles = pack.m15.slice(-4, -1);
  const min = atrValue * Number(settings.min_displacement_atr || 0.85);
  const dir = sweep.direction;
  const good = candles.filter(c => directionOf(c) === dir && body(c) >= min && body(c) / range(c) >= 0.55);
  const c = good[good.length - 1];
  if (!c) return null;
  return { candle: c, body: round(body(c)), range: round(range(c)), atr_multiple: round(body(c) / atrValue, 2) };
}

function detectFvg(pack, direction) {
  const candles = pack.m15.slice(-8);
  const found = [];
  for (let i = 0; i < candles.length - 2; i++) {
    const a = candles[i], b = candles[i + 1], c = candles[i + 2];
    if (direction === 'BUY' && a.high < c.low) found.push({ direction, low: a.high, high: c.low, mid: (a.high + c.low) / 2, formed_at: c.datetime });
    if (direction === 'SELL' && a.low > c.high) found.push({ direction, low: c.high, high: a.low, mid: (c.high + a.low) / 2, formed_at: c.datetime });
  }
  return found[found.length - 1] || null;
}

function detectOrderBlock(pack, direction) {
  const candles = pack.m15.slice(-12, -1).reverse();
  const opposite = direction === 'BUY' ? 'SELL' : 'BUY';
  const c = candles.find(x => directionOf(x) === opposite);
  if (!c) return null;
  return { direction, low: c.low, high: c.high, mid: (c.low + c.high) / 2, formed_at: c.datetime };
}

function buildTradeIdea(pack, settings) {
  const m15 = pack.m15;
  if (!m15 || m15.length < 60 || !pack.h1?.length || !pack.h4?.length) {
    return { action: 'NO_SETUP', reason: 'Not enough candles to evaluate strategy.' };
  }
  const atrValue = atr(m15, Number(settings.atr_period || 14));
  if (!atrValue) return { action: 'NO_SETUP', reason: 'ATR unavailable.' };
  const bias = htfBias(pack, settings);
  if (bias.direction === 'NEUTRAL') return { action: 'NO_SETUP', reason: 'Higher-timeframe bias is neutral.', bias };

  const levels = collectLevels(pack, settings);
  const sweep = detectSweep(pack, settings, levels, atrValue);
  if (!sweep) return { action: 'NO_SETUP', reason: 'No valid liquidity sweep detected.', bias, levels, atr: round(atrValue) };
  if (sweep.direction !== bias.direction) {
    return { action: 'NO_SETUP', reason: `Sweep direction ${sweep.direction} disagrees with HTF bias ${bias.direction}.`, bias, sweep, levels, atr: round(atrValue) };
  }

  const displacement = detectDisplacement(pack, sweep, settings, atrValue);
  if (!displacement) return { action: 'NO_SETUP', reason: 'Sweep found, but no strong displacement candle yet.', bias, sweep, levels, atr: round(atrValue) };

  const fvg = detectFvg(pack, sweep.direction);
  const ob = detectOrderBlock(pack, sweep.direction);
  const lastClosed = m15[m15.length - 2] || m15[m15.length - 1];

  let score = 45;
  score += bias.direction === sweep.direction ? 16 : 0;
  score += Math.min(18, displacement.atr_multiple * 8);
  score += fvg ? 12 : 0;
  score += ob ? 9 : 0;
  score += sweep.level.type.includes('ASIA') ? 6 : 0;
  score += sweep.level.type.includes('PD') ? 8 : 0;
  score = clamp(Math.round(score));

  if (score < Number(settings.min_setup_score || 72)) {
    return { action: 'NO_SETUP', reason: `Setup score ${score} is below threshold ${settings.min_setup_score}.`, bias, sweep, displacement, fvg, ob, levels, score, atr: round(atrValue) };
  }

  const direction = sweep.direction;
  const slBuffer = atrValue * Number(settings.sl_buffer_atr || 0.12);
  let entry, sl;
  if (direction === 'BUY') {
    entry = Math.max(lastClosed.high, displacement.candle.high) + atrValue * 0.03;
    const structural = Math.min(sweep.swept_price, ob?.low ?? sweep.swept_price, fvg?.low ?? sweep.swept_price);
    sl = structural - slBuffer;
  } else {
    entry = Math.min(lastClosed.low, displacement.candle.low) - atrValue * 0.03;
    const structural = Math.max(sweep.swept_price, ob?.high ?? sweep.swept_price, fvg?.high ?? sweep.swept_price);
    sl = structural + slBuffer;
  }
  const stopDistance = Math.abs(entry - sl);
  if (!Number.isFinite(stopDistance) || stopDistance <= 0.1) return { action: 'NO_SETUP', reason: 'Invalid stop distance calculated.' };

  const proofRR = Number(settings.proof_rr || 0.30);
  const protectRR = Number(settings.protection_rr || 0.50);
  const tpRR = Number(settings.final_tp_rr || 1.50);
  const sign = direction === 'BUY' ? 1 : -1;
  const proof = entry + sign * stopDistance * proofRR;
  const protection = entry + sign * stopDistance * protectRR;
  const tp = entry + sign * stopDistance * tpRR;
  const expiry = addMinutes(new Date(), Number(settings.pending_expiry_minutes || 45));

  return {
    action: 'CREATE_PENDING',
    symbol: pack.symbol,
    direction,
    entry: round(entry),
    sl: round(sl),
    current_sl: round(sl),
    original_sl: round(sl),
    tp: round(tp),
    proof_price: round(proof),
    protection_price: round(protection),
    stop_distance: round(stopDistance),
    proof_rr: proofRR,
    protection_rr: protectRR,
    final_tp_rr: tpRR,
    pending_expiry_at: expiry.toISOString(),
    score,
    setup_type: 'LIQUIDITY_SWEEP_DISPLACEMENT_OB_FVG',
    summary: `${direction} setup: liquidity sweep of ${sweep.level.name}, displacement confirmed, score ${score}. Pending stop entry only.`,
    strategy_snapshot: {
      london_time: londonStamp(),
      source: pack.source,
      fetched_at: pack.fetched_at,
      bias,
      atr: round(atrValue),
      levels: levels.map(l => ({ ...l, price: round(l.price) })),
      sweep: {
        direction: sweep.direction,
        level: sweep.level,
        swept_price: round(sweep.swept_price),
        swept_candle: sweep.swept_candle.datetime,
        distance: round(sweep.distance)
      },
      displacement,
      fvg: fvg ? { ...fvg, low: round(fvg.low), high: round(fvg.high), mid: round(fvg.mid) } : null,
      order_block: ob ? { ...ob, low: round(ob.low), high: round(ob.high), mid: round(ob.mid) } : null
    }
  };
}

module.exports = { buildTradeIdea, ema, atr, collectLevels, htfBias };
