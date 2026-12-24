const router = require('express').Router();
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');
const { nonEmptyString, validEmail, validPassword } = require('../lib/validation');

function signToken(userId) {
  return jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

router.post('/signup', async (req, res) => {
  const { name, email, password } = req.body || {};
  if (!nonEmptyString(name, 100) || !validEmail(email) || !validPassword(password, 8)) {
    return res.status(400).json({ error: 'Enter a valid name, email and password (at least 8 characters, at most 72 UTF-8 bytes)' });
  }
  const existing = await prisma.user.findUnique({ where: { email: email.trim() } });
  if (existing) return res.status(409).json({ error: 'Email already in use' });

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await prisma.user.create({ data: { name: name.trim(), email: email.trim(), passwordHash } });
  res.status(201).json({ token: signToken(user.id), user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

router.post('/login', async (req, res) => {
  const { email, password } = req.body || {};
  if (!validEmail(email) || !validPassword(password)) return res.status(400).json({ error: 'Valid email and password are required' });
  const user = await prisma.user.findUnique({ where: { email: email.trim() } });
  if (!user) return res.status(401).json({ error: 'Invalid credentials' });

  const valid = await bcrypt.compare(password, user.passwordHash);
  if (!valid) return res.status(401).json({ error: 'Invalid credentials' });

  res.json({ token: signToken(user.id), user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

router.get('/me', requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { id: req.userId },
    select: { id: true, name: true, email: true, role: true, createdAt: true },
  });
  if (!user) return res.status(401).json({ error: 'Account not found' });
  res.json(user);
});

module.exports = router;
