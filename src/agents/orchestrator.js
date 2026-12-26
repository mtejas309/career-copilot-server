const runs = require('../lib/prisma').agentRun;
const resumes = require('../repositories/resumes');
const ai = require('../lib/modelRouter');
const { check } = require('../lib/http');
const workflow = require('./workflows');

function validate(schema, value) {
  const parsed = schema.safeParse(value);
  check(parsed.success, 400, 'Invalid agent request');
  return parsed.data;
}

async function get(userId, value) {
  const id = validate(workflow.id, Number(value));
  const row = await runs.findFirst({ where: { id, userId } });
  check(row, 404, 'Run not found');
  return row;
}

async function memory(userId, parentId) {
  const turns = [];
  while (parentId && turns.length < 3) {
    const parent = await get(userId, parentId);
    check(parent.status === 'completed', 409, 'Parent run is incomplete');
    turns.unshift({ message: parent.request.message,
      response: JSON.stringify(parent.steps.at(-1).output).slice(0, 2000) });
    parentId = parent.request.parentId;
  }
  return turns;
}

async function work(row, turns) {
  const { userId, id, attempt, plan, request, steps } = row;
  const where = { id, userId, attempt, status: 'running' };
  const previous = Object.fromEntries(steps.filter(s => s.output).map(s => [s.step, s.output]));
  let step = 'context';
  let start = Date.now();
  async function record(status, result) {
    const event = { step, attempt, durationMs: Date.now() - start };
    const next = [...steps, { ...event, ...result }];
    const saved = await runs.updateMany({ where, data: { steps: next, status } });
    if (!saved.count) return false;
    steps.push(next.at(-1));
    console.info(JSON.stringify({ event: 'agent.step', id, ...event, status, provider: result.provider }));
    return true;
  }
  try {
    const data = await workflow.context(userId, request, plan);
    const state = { memory: turns, message: request.message, previous };
    if (request.resumeId) {
      const resume = await resumes.latest(userId, true);
      if (resume?.id !== request.resumeId || !resume.rawText) throw new Error('resume unavailable');
      state.rawText = resume.rawText.slice(0, 16000);
    }
    for (step of plan) {
      if (previous[step]) continue;
      start = Date.now();
      const result = await workflow.execute(step, data, state);
      if (!await record(step === plan.at(-1) ? 'completed' : 'running', result)) return;
      previous[step] = result.output;
    }
  } catch {
    await record('failed', { error: step === 'context' ? 'context_unavailable' : 'agent_failed' });
  }
}

function launch(row, turns) {
  setImmediate(() => work(row, turns).catch(() =>
    console.error(JSON.stringify({ event: 'agent.storage_failure', id: row.id }))));
  return row;
}

async function start(userId, body) {
  const request = validate(workflow.input, body);
  const plan = workflow.select(request);
  const turns = await memory(userId, request.parentId);
  if (plan.includes('resume')) {
    const resume = await resumes.latest(userId, true);
    check(resume?.rawText, 409, 'Upload a resume first');
    request.resumeId = resume.id;
  }
  check(ai.status().chatEnabled, 503, 'Agent unavailable');
  return launch(await runs.create({ data: {
    userId, request, plan, steps: [], status: 'running',
  } }), turns);
}

async function retry(userId, id) {
  const row = await get(userId, id);
  const stale = row.status === 'running' && Date.now() - row.updatedAt.getTime() > 300000;
  check(row.attempt < 3 && (row.status === 'failed' || stale), 409, 'Run cannot be retried');
  const turns = await memory(userId, row.request.parentId);
  check(ai.status().chatEnabled, 503, 'Agent unavailable');
  const claimed = await runs.updateManyAndReturn({
    where: { id: row.id, userId, attempt: row.attempt, status: row.status, updatedAt: row.updatedAt },
    data: { status: 'running', attempt: { increment: 1 } },
  });
  check(claimed.length, 409, 'Run already changed');
  return launch(claimed[0], turns);
}

function list(userId) {
  return runs.findMany({ where: { userId }, orderBy: { id: 'desc' }, take: 30,
    select: { id: true, plan: true, status: true, attempt: true, updatedAt: true } });
}

module.exports = { start, get, retry, list };
