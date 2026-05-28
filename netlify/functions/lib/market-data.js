const { getEnv, hasMarketData } = require('./env');
const { londonDateKey, londonParts } = require('./time');

function toNumber(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeCandle(row) {
  return {
    datetime: row.datetime || row.date || row.timestamp,
    open: toNumber(row.open), high: toNumber(row.high), low: toNumber(row.low), close: toNumber(row.close),
    volume: toNumber(row.volume) || 0
  };
}

async function fetchTimeSeries(symbol, interval, outputsize = 100) {
  if (!hasMarketData()) throw new Error('TWELVE_DATA_API_KEY is missing.');
  const apiKey = getEnv('TWELVE_DATA_API_KEY');
  const url = new URL('https://api.twelvedata.com/time_series');
  url.searchParams.set('symbol', symbol);
  url.searchParams.set('interval', interval);
  url.searchParams.set('outputsize', String(outputsize));
  url.searchParams.set('apikey', apiKey);
  url.searchParams.set('timezone', 'UTC');
  const res = await fetch(url.toString());
  const data = await res.json();
  if (!res.ok || data.status === 'error') throw new Error(data.message || `Twelve Data error ${res.status}`);
  const values = Array.isArray(data.values) ? data.values : [];
  return values.map(normalizeCandle).filter(c => c.open !== null && c.high !== null && c.low !== null && c.close !== null).reverse();
}

async function fetchMarketPack(settings) {
  const symbol = process.env.TWELVE_DATA_SYMBOL || settings.symbol || 'XAU/USD';
  if (!hasMarketData()) {
    if (settings.allow_synthetic_data || process.env.ALLOW_SYNTHETIC_DATA === 'true') return syntheticPack(symbol);
    throw new Error('No Twelve Data key. Add TWELVE_DATA_API_KEY or set ALLOW_SYNTHETIC_DATA=true for UI testing only.');
  }
  const [m15, h1, h4] = await Promise.all([
    fetchTimeSeries(symbol, '15min', 180),
    fetchTimeSeries(symbol, '1h', 140),
    fetchTimeSeries(symbol, '4h', 230)
  ]);
  return { symbol, m15, h1, h4, source: 'Twelve Data', fetched_at: new Date().toISOString() };
}

function syntheticSeries(startPrice = 2350, count = 180, minutes = 15) {
  const arr = [];
  let price = startPrice;
  const now = Date.now();
  for (let i = count - 1; i >= 0; i--) {
    const t = new Date(now - i * minutes * 60000);
    const drift = Math.sin((count - i) / 15) * 1.2 + (count - i) * 0.015;
    const open = price;
    const close = open + drift * 0.12 + (Math.random() - 0.5) * 1.8;
    const high = Math.max(open, close) + Math.random() * 1.6;
    const low = Math.min(open, close) - Math.random() * 1.6;
    arr.push({ datetime: t.toISOString(), open, high, low, close, volume: 1000 + Math.random() * 250 });
    price = close;
  }
  return arr;
}

function syntheticPack(symbol) {
  return {
    symbol,
    m15: syntheticSeries(2350, 180, 15),
    h1: syntheticSeries(2345, 140, 60),
    h4: syntheticSeries(2330, 230, 240),
    source: 'Synthetic test data',
    fetched_at: new Date().toISOString()
  };
}

async function fetchLastPrice(settings) {
  const pack = await fetchMarketPack(settings);
  const last = pack.m15[pack.m15.length - 1];
  return { price: last?.close || null, bid: last?.close || null, ask: last?.close || null, source: pack.source, at: pack.fetched_at };
}

function londonHourFromCandle(c) {
  const dt = new Date(`${c.datetime.replace(' ', 'T')}Z`);
  const parts = londonParts(dt);
  return Number(parts.hour);
}

function candleDateKey(c) {
  const dt = new Date(`${c.datetime.replace(' ', 'T')}Z`);
  return londonDateKey(dt);
}

module.exports = { fetchMarketPack, fetchLastPrice, fetchTimeSeries, candleDateKey, londonHourFromCandle };
