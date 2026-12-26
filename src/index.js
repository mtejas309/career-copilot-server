const { failure } = require('./lib/http');
const { loadConfig, settings } = require('./config');
const { requestLog } = require('./middleware/requestLog');
const log = record => console.log(JSON.stringify(record));
const express = require('express');
const cors = require('cors');
const { rateLimit, securityHeaders, corsOptions, errorHandler } = require('./middleware/security');

function createApp({
  config = settings(),
  writeLog = log,
  encryption = require('./lib/authEnvelope').authEnvelope(),
} = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(requestLog(writeLog));
  app.use(securityHeaders);
  if (config.production) {
    if (config.proxy) app.set('trust proxy', config.proxy);
    app.use('/api/auth', (req, res, next) => req.secure ? next() :
      failure(res, 403, 'HTTPS required'));
  }
  app.use(cors(corsOptions(config.origins, config.production)));
  app.use('/api', rateLimit({ max: 300, windowMs: 60000 }));
  const authLimit = rateLimit({ max: 15, windowMs: 15 * 60 * 1000 });
  const authJson = express.json({ limit: '24kb', inflate: false });
  app.get('/api/auth/public-key', encryption.publicKey);
  app.post('/api/auth/login', authLimit, authJson, encryption.credentials(['email', 'password']));
  app.post('/api/auth/signup', authLimit, authJson, encryption.credentials(['name', 'email', 'password']));
  // Never expose uploads as a public static directory.
  app.use('/api/auth', require('./routes/auth'));
  app.use(express.json({ limit: '256kb' }));
  app.use('/api', require('./routes/profile'));
  app.use('/api', require('./routes/resume'));
  app.use('/api', require('./routes/roadmap'));
  app.use('/api', require('./routes/chat'));
  app.use('/api/documents', require('./routes/documents'));
  app.use('/api/admin', require('./routes/admin'));
  app.use('/api/career', require('./routes/career'));
  app.use('/api/agents', require('./routes/agents'));
  const spec = require('./openapi').openapi(encryption.mode);
  app.get('/openapi.json', (_req, res) => res.json(spec));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use((_req, res) => failure(res, 404, 'Not found'));
  app.use(errorHandler);
  return app;
}

if (require.main === module) {
  const config = loadConfig(process.argv.includes('--local'));
  const app = createApp({ config });
  require('./rag/text').settings();
  require('./storage/files').configure();
  app.listen(config.port, config.host, error => {
    if (error) {
      console.error(JSON.stringify({
        event: 'server.listen_failed', port: config.port, code: error.code,
        message: error.code === 'EADDRINUSE'
          ? 'Port already in use. Check the existing server before starting another.'
          : 'Unable to start the HTTP listener.',
      }));
      process.exitCode = 1;
      return;
    }
    log({ event: 'server.started', port: config.port });
    require('./rag/worker').startWorker();
    require('./storage/managed').start();
  });
}
module.exports = { createApp };
