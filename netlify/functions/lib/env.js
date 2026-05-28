function getEnv(name, fallback = '') {
  return process.env[name] || fallback;
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function hasSupabase() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function hasMarketData() {
  return Boolean(process.env.TWELVE_DATA_API_KEY);
}

function bridgeToken() {
  return process.env.BRIDGE_TOKEN || '';
}

function verifyBridgeToken(event) {
  const expected = bridgeToken();
  if (!expected) return false;
  const q = event.queryStringParameters || {};
  const header = event.headers?.authorization || event.headers?.Authorization || '';
  const bearer = header.startsWith('Bearer ') ? header.slice(7) : '';
  return q.token === expected || bearer === expected;
}

module.exports = { getEnv, requireEnv, hasSupabase, hasMarketData, bridgeToken, verifyBridgeToken };
