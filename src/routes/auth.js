const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const auth = require('../controllers/auth');

const sessions = require('../services/sessions');
const { action } = require('../lib/http');
router.post('/refresh', action(sessions.refresh));
router.post('/logout', action(sessions.logout));
router.post('/signup', auth.signup);
router.post('/login', auth.login);
router.get('/me', requireAuth, auth.me);

module.exports = router;
