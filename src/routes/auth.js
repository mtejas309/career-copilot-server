const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const auth = require('../controllers/auth');

router.post('/signup', auth.signup);
router.post('/login', auth.login);
router.get('/me', requireAuth, auth.me);

module.exports = router;
