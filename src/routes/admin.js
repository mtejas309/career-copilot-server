const { pagination } = require('../lib/pagination');
const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/admin');
const { positiveId } = require('../lib/validation');
const { action, check } = require('../lib/http');
const admin = require('../repositories/admin');

router.use(requireAuth, requireAdmin);

function target(req) {
  const id = positiveId(req.params.id);
  check(id, 400, 'Invalid user ID');
  return id;
}

router.get('/users', action(req => admin.list(pagination(req.query))));
router.get('/users/:id', action(async req => {
  const user = await admin.detail(target(req));
  check(user, 404, 'User not found');
  return user;
}));
router.delete('/users/:id', action(async req => {
  await admin.remove(target(req));
  return { message: 'User deleted' };
}));
router.patch('/users/:id/role', action(req => {
  const id = target(req);
  const role = req.body?.role;
  check(['user', 'admin'].includes(role), 400, 'Role must be "user" or "admin"');
  return admin.role(id, role);
}));
router.get('/stats', action(() => admin.stats()));

module.exports = router;
