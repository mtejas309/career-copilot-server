const { failure } = require('../lib/http');
// Bounded single-process rate limiter. Use a shared store at multi-instance deployment.
function rateLimit({ max, windowMs, maxKeys = 10000, key = req => req.ip, now = Date.now }) {
  const buckets = new Map();
  return (req, res, next) => {
    const time = now();
    const id = key(req);
    let entry = buckets.get(id);
    if (!entry || time >= entry.reset) {
      if (buckets.size >= maxKeys) {
        for (const [k, v] of buckets) if (time >= v.reset) buckets.delete(k);
        if (buckets.size >= maxKeys && !buckets.has(id)) {
          res.setHeader('Retry-After', String(Math.ceil(windowMs / 1000)));
          return failure(res, 429, 'Too many requests. Try again later.');
        }
      }
      entry = { count: 0, reset: time + windowMs };
      buckets.set(id, entry);
    }
    if (entry.count >= max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.reset - time) / 1000))));
      return failure(res, 429, 'Too many requests. Try again later.');
    }
    entry.count++;
    next();
  };
}
function securityHeaders(_req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  next();
}
function corsOptions(raw = '', production = process.env.NODE_ENV === 'production') {
  const origins = new Set(raw.split(',').map(x => x.trim()).filter(Boolean));
  if (!origins.size && !production) {
    origins.add('http://localhost:5173');
    origins.add('http://127.0.0.1:5173');
  }
  return {
    origin(origin, callback) {
      if (!origin || origins.has(origin)) return callback(null, true);
      const error = new Error('Origin not allowed');
      error.status = 403;
      return callback(error);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    exposedHeaders: ['X-Request-Id', 'Retry-After'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Session'],
  };
}
function errorHandler(err, _req, res, next) {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed' && /^\/api\/auth\/(login|signup)\/?$/i.test(_req.path)) {
    return failure(res, 400, 'Invalid authentication request');
  }
  if (err.code === 'LIMIT_FILE_SIZE') return failure(res, 413, _req.path.startsWith('/api/documents') ? 'Maximum file size is 5 MB' : 'Maximum file size is 10 MB');
  if (typeof err.code === 'string' && err.code.startsWith('LIMIT_')) return failure(res, 400, 'Invalid upload');
  if (err.code === 'P2002') return failure(res, 409, 'Record already exists');
  if (err.code === 'P2025') return failure(res, 404, 'Record not found');
  if (['P1001', 'P1002', 'P1017', 'P2024'].includes(err.code)) {
    return failure(res, 503, 'Database unavailable');
  }
  const messages = { 400: 'Invalid request', 403: 'Origin not allowed', 413: 'Request too large',
    415: 'Invalid request', 500: 'Unexpected server error' };
  const status = Object.hasOwn(messages, err.status) ? Number(err.status) : 500;
  return failure(res, status, messages[status]);
}
function userLimit(max) {
  return rateLimit({ max, windowMs: 60000, key: req => req.userId });
}

module.exports = { userLimit, rateLimit, securityHeaders, corsOptions, errorHandler };
