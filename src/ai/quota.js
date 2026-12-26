const { AsyncLocalStorage } = require('node:async_hooks');
const scope = new AsyncLocalStorage();

function limit(env = process.env) {
  const value = Number(env.AI_DAILY_CALL_LIMIT ?? 100);
  if (!Number.isSafeInteger(value) || value < 1 || value > 1000000) throw new Error('Invalid AI_DAILY_CALL_LIMIT');
  return value;
}

function run(userId, fn) {
  if (!Number.isSafeInteger(userId) || userId < 1) throw new Error('Missing AI owner');
  return scope.run({ userId, exhausted: false }, fn);
}

async function reserve(db = require('../lib/prisma')) {
  const state = scope.getStore();
  // Provider preflight and standalone diagnostics have no application account.
  if (!state) return;
  const cap = limit();
  const rows = await db.$queryRaw`
    INSERT INTO ai_daily_usage AS usage (user_id, day, calls)
    VALUES (${state.userId}, (clock_timestamp() AT TIME ZONE 'UTC')::date, 1)
    ON CONFLICT (user_id) DO UPDATE SET
      day = EXCLUDED.day,
      calls = CASE WHEN usage.day < EXCLUDED.day THEN 1 ELSE usage.calls + 1 END
    WHERE usage.day < EXCLUDED.day OR usage.calls < ${cap}
    RETURNING calls`;
  if (!rows.length) {
    state.exhausted = true;
    throw new Error('Daily AI limit reached');
  }
}

module.exports = { limit, run, reserve, current: () => scope.getStore() };
