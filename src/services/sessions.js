const jwt = require('jsonwebtoken');
const db = require('../lib/prisma');
const { check } = require('../lib/http');

const lifetime = 7 * 86400 * 1000;
const cookie = 'cc_refresh';
function options(req) {
  const secure = req.secure || process.env.NODE_ENV === 'production';
  return { path: '/api/auth', httpOnly: true, secure, sameSite: secure ? 'none' : 'lax' };
}

function sign(row, kind) {
  const payload = { sid: row.id, userId: row.userId, kind };
  const deadline = Math.floor(row.expiresAt.getTime() / 1000);
  if (kind === 'refresh') payload.generation = row.generation;
  payload.exp = kind === 'access' ? Math.min(deadline, Math.floor(Date.now() / 1000) + 900) : deadline;
  return jwt.sign(payload, process.env.JWT_SECRET, { algorithm: 'HS256' });
}

function verify(value, kind) {
  try {
    const data = jwt.verify(value, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (data.kind !== kind || !Number.isInteger(data.exp) ||
        !Number.isInteger(data.userId) || data.userId <= 0 || data.userId > 2147483647 ||
        !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(data.sid) ||
        (kind === 'refresh' && !Number.isSafeInteger(data.generation))) return null;
    return data;
  } catch { return null; }
}

function fromCookie(req) {
  const prefix = cookie + '=';
  const value = req.headers.cookie?.split(/;\s*/).find(item => item.startsWith(prefix));
  return verify(value?.slice(prefix.length), 'refresh');
}

function issue(req, row) {
  req.res.cookie(cookie, sign(row, 'refresh'), { ...options(req), expires: row.expiresAt });
  return sign(row, 'access');
}

async function start(req, { id, name, email, role }) {
  const prior = fromCookie(req);
  await db.authSession.deleteMany({ where: { userId: id, expiresAt: { lte: new Date() } } });
  const row = await db.authSession.create({ data: { userId: id, expiresAt: new Date(Date.now() + lifetime) } });
  if (prior) await db.authSession.deleteMany({ where: { id: prior.sid, userId: prior.userId } });
  return { token: issue(req, row), user: { id, name, email, role } };
}

async function refresh(req) {
  check(req.get('X-Session') === '1', 403, 'Session header required');
  const value = fromCookie(req);
  check(value, 401, 'Sign in again');
  const { sid, userId, generation } = value;
  const where = { id: sid, userId };
  // Only one caller can exchange this generation. Reuse invalidates the whole session.
  const [row] = await db.authSession.updateManyAndReturn({
    where: { ...where, generation, expiresAt: { gt: new Date() } }, data: { generation: { increment: 1 } },
  });
  if (!row) {
    await db.authSession.deleteMany({ where });
    req.res.clearCookie(cookie, options(req));
    check(false, 401, 'Sign in again');
  }
  return { token: issue(req, row) };
}

async function logout(req) {
  check(req.get('X-Session') === '1', 403, 'Session header required');
  const value = fromCookie(req);
  const access = verify(req.headers.authorization?.replace(/^Bearer /, ''), 'access');
  for (const identity of [value, access]) {
    if (identity) await db.authSession.deleteMany({ where: { id: identity.sid, userId: identity.userId } });
  }
  req.res.clearCookie(cookie, options(req));
  return { message: 'Signed out' };
}

module.exports = { start, refresh, logout, verify, sign };
