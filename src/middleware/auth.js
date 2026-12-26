const { failure } = require('../lib/http');
const db = require('../lib/prisma');
const { verify } = require('../services/sessions');

async function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) return failure(res, 401, 'Missing token');
  const payload = verify(header.slice(7), 'access');
  if (!payload) return failure(res, 401, 'Invalid token');
  const row = await db.authSession.findFirst({
    where: { id: payload.sid, userId: payload.userId, expiresAt: { gt: new Date() } },
    select: { id: true },
  });
  if (!row) return failure(res, 401, 'Session expired');
  req.userId = payload.userId;
  return require('../ai/quota').run(payload.userId, next);
}

module.exports = { requireAuth };
