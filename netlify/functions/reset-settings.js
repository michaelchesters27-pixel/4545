const { ok, fail } = require('./lib/http');
const db = require('./lib/supabase-rest');
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  try { return ok({ settings: await db.resetSettings() }); }
  catch (e) { return fail(500, e.message); }
};
