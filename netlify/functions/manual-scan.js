const { ok, fail } = require('./lib/http');
const { runScan } = require('./refresh');
exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return ok({});
  try { return ok(await runScan('manual_button')); }
  catch (e) { return fail(500, e.message); }
};
