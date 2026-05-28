const { ok, fail } = require('./lib/http');
const { runScan } = require('./refresh');
exports.handler = async () => {
  try { return ok(await runScan('netlify_schedule')); }
  catch (e) { return fail(500, e.message); }
};
