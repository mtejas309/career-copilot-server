const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const id = require.resolve('../src/lib/prisma');
const db = { authSession: { updateManyAndReturn() {}, deleteMany() {} } };
require.cache[id] = { id, filename: id, loaded: true, exports: db };
const sessions = require('../src/services/sessions');
process.env.JWT_SECRET = randomUUID();
const row = { id: randomUUID(), userId: 123, expiresAt: new Date(Date.now() + 86400000), generation: 0 };

test('access and refresh credentials have distinct purposes and deadlines', () => {
  const token = sessions.sign(row, 'access');
  const access = sessions.verify(token, 'access');
  assert.equal(access.exp - access.iat, 900);
  assert.equal(sessions.verify(token, 'refresh'), null);
  assert.equal(sessions.verify(sessions.sign(row, 'refresh'), 'access'), null);
  assert.equal(sessions.verify(sessions.sign({ ...row, expiresAt: new Date(0) }, 'access'), 'access'), null);
});

test('secure cookie rotates once, replay revokes that session only', async t => {
  let generation = 0;
  const removed = [];
  t.mock.method(db.authSession, 'updateManyAndReturn', async ({ where }) =>
    where.generation === generation ? [{ ...row, generation: ++generation }] : []);
  t.mock.method(db.authSession, 'deleteMany', async ({ where }) => removed.push(where));
  const issued = [];
  const req = { secure: true, headers: { cookie: 'cc_refresh=' + sessions.sign(row, 'refresh') },
    get: () => '1', res: { cookie: (...args) => issued.push(args), clearCookie() {} } };
  const results = await Promise.allSettled([sessions.refresh(req), sessions.refresh(req)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.find(r => r.status === 'rejected').reason.status, 401);
  assert.deepEqual(removed, [{ id: row.id, userId: row.userId }]);
  const [[name, value, options]] = issued;
  assert.equal(name, 'cc_refresh');
  assert.equal(sessions.verify(value, 'refresh').generation, 1);
  assert.ok(options.secure && options.httpOnly && options.path === '/api/auth');
});
