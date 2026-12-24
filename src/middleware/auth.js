const { failure } = require('../lib/http');
const jwt = require('jsonwebtoken');

function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return failure(res, 401, 'Missing token');
  }
  try {
    const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (!Number.isInteger(payload?.userId) || payload.userId <= 0 || payload.userId > 2147483647) throw new Error('Invalid user');
    req.userId = payload.userId;
  } catch {
    return failure(res, 401, 'Invalid token');
  }
  next();
}

module.exports = { requireAuth };
