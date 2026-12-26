const test = require('node:test');
const assert = require('node:assert/strict');
const { profileData, positiveId, interviewPairs, validPassword } = require('../src/lib/validation');
const { rateLimit, corsOptions } = require('../src/middleware/security');
const express = require('express');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'test-only-not-a-real-secret-0123456789';

test('validation rejects malformed IDs and interview arrays, supports clearing profile fields', () => {
  assert.equal(positiveId('1x'), null);
  assert.equal(positiveId('2147483648'), null);
  assert.equal(positiveId('7'), 7);
  assert.deepEqual(profileData({ salaryGoal: null, dailyStudyHours: 0, skills: ['React','React'] }), { skills: ['React'], salaryGoal: null, dailyStudyHours: 0 });
  assert.equal(profileData({ dailyStudyHours: 25 }), null);
  assert.equal(profileData({ salaryGoal: 1.5 }), null);
  assert.equal(validPassword('a'.repeat(73),8), false);
  assert.equal(interviewPairs('question','answer'), null);
  assert.deepEqual(interviewPairs(['Question'],['Answer']), [{ question:'Question',answer:'Answer' }]);
});

test('rate limiter blocks excess requests, resets and stays bounded', () => {
  let now = 0, calls = 0, status;
  const limiter = rateLimit({ max: 2, windowMs: 1000, maxKeys: 2, now: () => now });
  const res = { setHeader() {}, status(v) { status=v; return this; }, json() {} };
  const hit = ip => limiter({ ip }, res, () => calls++);
  hit('one'); hit('one'); hit('one');
  assert.equal(calls,2); assert.equal(status,429);
  hit('two'); hit('three'); assert.equal(calls,3);
  now=1001; hit('one'); assert.equal(calls,4);
});

test('CORS permits configured origin and denies another origin', () => {
  const { origin } = corsOptions('https://example.test');
  origin('https://example.test', (err, allowed) => { assert.equal(err,null); assert.equal(allowed,true); });
  origin('https://untrusted.test', err => assert.equal(err.status,403));
});

// Mock only data/model boundaries; exercise real Express handlers and signed JWTs.
// No database, live provider or real credentials are used.
function substitute(file, exports) {
  const id = require.resolve(file);
  require.cache[id] = { id, filename:id, loaded:true, exports };
}
const goal = { id:42, completed:false, completedAt:null };
let mutations = 0;
function authorized(where) { return where.id === 42 && where.week?.roadmap?.userId === 1; }
const prisma = { authSession: { findFirst: async () => ({ id: 1 }) },
  roadmapGoal: {
    async updateMany({ where, data }) {
      if (!authorized(where) || where.completed !== goal.completed) return { count:0 };
      Object.assign(goal,data); mutations++; return { count:1 };
    },
    async findFirst({ where }) { return authorized(where) ? {...goal} : null; }
  },
  chatMessage: {
    async findMany() { return []; },
    create({data}) { return Promise.resolve({...data,id:1}); }
  },
  async $transaction(queries) { return Promise.all(queries); }
};
substitute('../src/lib/prisma', prisma);
let aiFails = false;
substitute('../src/lib/ai', {
  async chatReply(_id, messages) {
    if (aiFails) throw new Error('mock provider unavailable');
    assert.equal(messages.at(-1).content,'Explain SQL');
    return {reply:'Example answer',provider:'mock'};
  }
});
function token(userId) { return jwt.sign({ userId, sid: require('node:crypto').randomUUID(), kind: 'access' }, process.env.JWT_SECRET, { expiresIn: 900 }); }
async function withServer(app, fn) {
  const server = app.listen(0,'127.0.0.1');
  await new Promise((resolve,reject) => { if(server.listening) resolve(); else {server.once('listening',resolve);server.once('error',reject);} });
  try { await fn('http://127.0.0.1:'+server.address().port); }
  finally { await new Promise(resolve=>server.close(resolve)); }
}
function request(base, path, {user, method='GET', body}={}) {
  return fetch(base+path,{method,headers:{'Content-Type':'application/json',...(user!==undefined?{Authorization:'Bearer '+token(user)}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
}
test('roadmap endpoint rejects unauthenticated, invalid and cross-user requests; retries preserve completion timestamp', async () => {
  const app=express(); app.use(express.json()); app.use('/api',require('../src/routes/roadmap'));
  await withServer(app, async base=>{
    const p='/api/roadmap/goals/42';
    assert.equal((await request(base,p,{method:'PATCH',body:{completed:true}})).status,401);
    assert.equal((await request(base,p,{user:'1',method:'PATCH',body:{completed:true}})).status,401);
    assert.equal((await request(base,p,{user:1,method:'PATCH',body:{completed:'true'}})).status,400);
    assert.equal((await request(base,p,{user:2,method:'PATCH',body:{completed:true}})).status,404);
    assert.equal(mutations,0);
    const first=await request(base,p,{user:1,method:'PATCH',body:{completed:true}});
    assert.equal(first.status,200); const a=await first.json();
    const retry=await request(base,p,{user:1,method:'PATCH',body:{completed:true}});
    assert.equal(retry.status,200); assert.equal((await retry.json()).completedAt,a.completedAt);
    assert.equal(mutations,1);
    assert.equal((await request(base,p,{user:1,method:'PATCH',body:{completed:false}})).status,200);
    assert.equal(goal.completedAt,null);
  });
});
test('chat rejects malformed message and provider failure does not persist a turn', async () => {
  let writes=0;
  const create=prisma.chatMessage.create;
  prisma.chatMessage.create=args=>{writes++; return create(args);};
  const app=express(); app.use(express.json()); app.use('/api',require('../src/routes/chat'));
  await withServer(app, async base=>{
    const p='/api/chat/message';
    assert.equal((await request(base,p,{user:1,method:'POST',body:{content:{bad:true}}})).status,400);
    aiFails=true;
    assert.equal((await request(base,p,{user:1,method:'POST',body:{content:'Explain SQL'}})).status,503);
    assert.equal(writes,0);
    aiFails=false;
    const response=await request(base,p,{user:1,method:'POST',body:{content:'Explain SQL'}});
    assert.equal(response.status,200); assert.equal((await response.json()).content,'Example answer'); assert.equal(writes,2);
  });
});

test('resume retrieval and retry are user-scoped, and private file paths/text are not returned', async () => {
  const savedResume = { id:5,userId:1,fileUrl:'uploads/private-file',rawText:'Test resume text',analysisJson:null,createdAt:new Date() };
  prisma.resume = {
    async findFirst({where}) { return where.userId===1 ? {...savedResume} : null; },
    async updateMany({where,data}) {
      if (where.id!==5 || where.userId!==1) return {count:0};
      Object.assign(savedResume,data); return {count:1};
    }
  };
  require('../src/lib/ai').analyzeResume = async raw=> {
    assert.equal(raw,'Test resume text'); return {skills:['React']};
  };
  // Stub document parsing only; exercise actual Multer route registration and HTTP auth.
  substitute('pdf-parse', async()=>({text:'unused'}));
  substitute('mammoth', {extractRawText:async()=>({value:'unused'})});
  const app=express(); app.use(express.json()); app.use('/api',require('../src/routes/resume'));
  await withServer(app,async base=>{
    const empty = await request(base,'/api/resume/analysis',{user:2});
    assert.equal(empty.status, 200);
    assert.equal(await empty.json(), null);
    assert.equal((await request(base,'/api/resume/retry',{user:2,method:'POST'})).status,404);
    const pending=await (await request(base,'/api/resume/analysis',{user:1})).json();
    assert.equal(pending.aiUnavailable,true);
    assert.equal('fileUrl' in pending,false);
    assert.equal('rawText' in pending,false);
    const retried=await request(base,'/api/resume/retry',{user:1,method:'POST'});
    assert.equal(retried.status,200); assert.deepEqual((await retried.json()).analysisJson,{skills:['React']});
    assert.equal((await (await request(base,'/api/resume/analysis',{user:1})).json()).aiUnavailable,false);
  });
});

test('agents enforce auth and validation before declining requests without providers', async t => {
  const previous = process.env.AI_PROVIDERS;
  process.env.AI_PROVIDERS = '';
  t.after(() => {
    if (previous === undefined) delete process.env.AI_PROVIDERS;
    else process.env.AI_PROVIDERS = previous;
  });
  const app = express();
  app.use(express.json(), require('../src/routes/agents'));
  await withServer(app, async base => {
    assert.equal((await request(base, '/daily-plan')).status, 401);
    const options = { user: 1, method: 'POST' };
    assert.equal((await request(base, '/interview/evaluate', options)).status, 400);
    const body = { question: 'Example?', answer: 'Example' };
    assert.equal((await request(base, '/interview/evaluate', { ...options, body })).status, 503);
    assert.equal((await request(base, '/daily-plan', { user: 1 })).status, 503);
  });
});

test('app does not register a public upload route', async () => {
  // Substitute unrelated routers to isolate application-level middleware.
  for (const route of ['auth','profile','admin','agents']) {
    substitute('../src/routes/'+route, express.Router());
  }
  const {createApp}=require('../src/index');
  await withServer(createApp(),async base=>{
    assert.equal((await fetch(base+'/uploads/private-file')).status,404);
    const res=await fetch(base+'/health');
    assert.equal(res.status,200); assert.equal(res.headers.get('x-content-type-options'),'nosniff');
  });
});
