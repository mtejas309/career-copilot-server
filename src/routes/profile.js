const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { action, check } = require('../lib/http');
const { profileData } = require('../lib/validation');
const users = require('../repositories/users');

router.get('/profile', requireAuth, action(req => users.profile(req.userId)));
router.put('/profile', requireAuth, action(req => {
  const data = profileData(req.body);
  check(data, 400, 'Invalid profile values');
  return users.saveProfile(req.userId, data);
}));

module.exports = router;
