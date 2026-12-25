// Explicit, potentially billable check. Synthetic inputs only, local transaction always rolls back.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const ai = require('../src/lib/modelRouter');
const status = ai.status();
if (!status.chatEnabled || !status.embeddingsEnabled) {
  console.error('Live check blocked. Configure chat and embedding providers in .env.local.');
  process.exit(1);
}
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, '127.0.0.1');
assert.equal(url.search, '');
// Never send original test uploads to an account bucket.
process.env.NODE_ENV = 'test';
for (const key of ['R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']) delete process.env[key];
const temp = require('node:fs').mkdtempDisposableSync(require('node:path').join(require('node:os').tmpdir(), 'career-fixture-'));
process.env.PRIVATE_FILES_DIR = temp.path;
const db = require('../src/lib/prisma');
const rollback = new Error('rollback synthetic fixture');

async function run(tx) {
  const client = new Proxy(tx, { get(target, key) {
    if (key === '$transaction') return fn => fn(tx);
    return target[key];
  } });
  require.cache[require.resolve('../src/lib/prisma')].exports = client;
  const { generate } = require('../src/ai/structured');
  const { execute, context } = require('../src/agents/workflows');
  const { chatReply } = require('../src/lib/ai');
  const { id: userId } = await tx.user.create({ data: {
    name: 'Synthetic fixture', email: randomUUID() + '@example.invalid', passwordHash: randomUUID(),
  } });
  const profile = { careerGoal: 'Database developer', skills: ['SQL'], interests: [], dailyStudyHours: 1 };
  await tx.profile.create({ data: { ...profile, userId } });
  const doc = await require('../src/rag/documents').save(userId, {
    originalname: 'practice.txt', buffer: Buffer.from('The weekly SQL practice goal is to write five joins.'),
  });
  await require('../src/rag/worker').processOne(client, ai.embed, undefined, doc.id);
  const message = 'What is the weekly SQL practice goal?';
  const answer = await require('../src/rag/search').ask(userId, { query: message, documentId: doc.id });
  assert.ok(answer.sources.some(source => source.documentId === doc.id));
  console.log('Embedding, retrieval and grounded answer passed');

  const rawText = 'Junior database developer. Skills SQL. Built a library database project.';
  const analysis = await generate('resume', rawText);
  await tx.resume.create({ data: { userId, rawText, analysisJson: analysis } });
  await generate('roadmap', profile, analysis);
  const reply = await chatReply(userId, [{ role: 'user', content: 'Check my profile and suggest a study goal.' }]);
  assert.ok(reply.reply);
  console.log('Resume, roadmap and chat passed');

  const data = await context(userId, { message, useDocuments: true }, ['readiness']);
  const previous = {};
  for (const step of ['readiness', 'skills', 'daily', 'interview', 'career', 'jobs']) {
    const result = await execute(step, data, { message: 'Prepare for database developer roles', previous, memory: [] });
    previous[step] = result.output;
    console.log(step, 'passed');
  }
  const question = previous.interview.questions[0].question;
  const response = 'I use a left join to preserve unmatched rows.';
  await generate('evaluation', question, response, previous.interview.role);
  await generate('summary', [question], [response]);
  console.log('Interview evaluation and summary passed');
  throw rollback;
}

db.$transaction(run, { timeout: 1200000 }).catch(error => {
  if (error !== rollback) {
    console.error('Live check failed', error.name, error.code);
    process.exitCode = 1;
  }
}).finally(async () => { temp.remove(); await db.$disconnect(); });
