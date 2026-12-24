const router = require('express').Router();
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');
const { profileData } = require('../lib/validation');

router.get('/profile', requireAuth, async (req, res) => {
  const profile = await prisma.profile.findUnique({ where: { userId: req.userId } });
  res.json(profile);
});

router.put('/profile', requireAuth, async (req, res) => {
  const data = profileData(req.body);
  if (!data) return res.status(400).json({ error: 'Invalid profile values' });
  const profile = await prisma.profile.upsert({
    where: { userId: req.userId },
    update: data,
    create: { userId: req.userId, skills: [], interests: [], ...data },
  });
  res.json(profile);
});

module.exports = router;
