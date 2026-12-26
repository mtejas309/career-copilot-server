const { failure } = require('../lib/http');
const users = require('../repositories/users');

async function requireAdmin(req, res, next) {
  const user = await users.byId(req.userId);
  if (!user || user.role !== 'admin') {
    return failure(res, 403, 'Admin access required');
  }
  next();
}

module.exports = { requireAdmin };
