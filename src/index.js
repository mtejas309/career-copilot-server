const local = require.main === module && process.argv.includes('--local');
if (local) {
  const { parsed } = require('dotenv').config({ path: '.env.local', override: true });
  if (!parsed?.DATABASE_URL || !parsed.JWT_SECRET ||
      !['localhost', '127.0.0.1', '[::1]'].includes(new URL(parsed.DATABASE_URL).hostname)) {
    throw new Error('Set a loopback DATABASE_URL and JWT_SECRET in .env.local');
  }
} else {
  require('dotenv').config();
}
const express = require('express');
const cors = require('cors');
const { rateLimit, securityHeaders, corsOptions, errorHandler } = require('./middleware/security');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders);
  app.use(cors(corsOptions(process.env.CORS_ORIGINS)));
  app.use(express.json({ limit: '256kb' }));
  app.use('/api', rateLimit({ max: 300, windowMs: 60000 }));
  const authLimit = rateLimit({ max: 15, windowMs: 15 * 60 * 1000 });
  app.post('/api/auth/login', authLimit);
  app.post('/api/auth/signup', authLimit);
  // Never expose uploads as a public static directory.
  app.use('/api/auth', require('./routes/auth'));
  app.use('/api', require('./routes/profile'));
  app.use('/api', require('./routes/resume'));
  app.use('/api', require('./routes/roadmap'));
  app.use('/api', require('./routes/chat'));
  app.use('/api/admin', require('./routes/admin'));
  app.use('/api/agents', require('./routes/agents'));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  app.use(errorHandler);
  return app;
}

if (require.main === module) {
  if (!process.env.DATABASE_URL || Buffer.byteLength(process.env.JWT_SECRET || '') < 32) {
    throw new Error('Set DATABASE_URL and a new JWT_SECRET of at least 32 bytes before starting.');
  }
  if (process.env.NODE_ENV === 'production' && !process.env.CORS_ORIGINS?.trim()) {
    throw new Error('Configure CORS_ORIGINS for production.');
  }
  const port = (local && process.env.LOCAL_PORT) || process.env.PORT || 3000;
  createApp().listen(port, local ? '127.0.0.1' : undefined, () => console.log('Server running on port ' + port));
}
module.exports = { createApp };
