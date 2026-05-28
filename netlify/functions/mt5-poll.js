const { ok, fail } = require('./lib/http');
const { verifyBridgeToken } = require('./lib/env');
const db = require('./lib/supabase-rest');

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  try {
    if (!verifyBridgeToken(event)) return fail(401, 'Invalid or missing bridge token.');
    const limit = Number(event.queryStringParameters?.limit || 5);
    const commands = await db.select('mt5_commands', `status=eq.QUEUED&select=*&order=created_at.asc&limit=${limit}`);
    if (commands.length) {
      const ids = commands.map(c => c.id).join(',');
      await db.update('mt5_commands', `id=in.(${ids})`, { status: 'SENT', updated_at: new Date().toISOString() });
    }
    return ok({ commands });
  } catch (e) { return fail(500, e.message); }
};
