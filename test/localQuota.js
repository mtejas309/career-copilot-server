const assert = require('node:assert/strict');
const quota = require('../src/ai/quota');
const { createRouter } = require('../src/lib/modelRouter');
module.exports = async (tx, owner, other) => {
  const prior = process.env.AI_DAILY_CALL_LIMIT;
  process.env.AI_DAILY_CALL_LIMIT = '2';
  let sent = 0;
  const ai = createRouter({ AI_PROVIDERS: 'groq', GROQ_API_KEY: 'fixture', AI_RETRIES: '1' }, {
    request: async () => {
      sent++;
      if (sent === 1) return Response.json({}, { status: 429 });
      return Response.json({ choices: [{ message: { content: 'OK' } }] });
    }, wait: async () => {}, log() {},
  });
  try {
    const call = user => quota.run(user.id, () => ai.generateText('Fixture'));
    await call(owner);
    await assert.rejects(call(owner), /Daily AI limit/);
    assert.equal(sent, 2);
    await call(other);
    await tx.aiDailyUsage.update({ where: { userId: owner.id }, data: { day: new Date(0) } });
    await call(owner);
    assert.equal((await tx.aiDailyUsage.findUnique({ where: { userId: owner.id } })).calls, 1);
    console.log('Provider attempt accounting, account isolation and daily reset passed');
  } finally {
    if (prior === undefined) delete process.env.AI_DAILY_CALL_LIMIT;
    else process.env.AI_DAILY_CALL_LIMIT = prior;
  }
};
