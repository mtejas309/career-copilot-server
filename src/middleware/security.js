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
          return res.status(429).json({ error: 'Too many requests. Try again later.' });
        }
      }
      entry = { count: 0, reset: time + windowMs };
      buckets.set(id, entry);
    }
    if (entry.count >= max) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((entry.reset - time) / 1000))));
      return res.status(429).json({ error: 'Too many requests. Try again later.' });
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
function corsOptions(raw = '') {
  const origins = new Set(raw.split(',').map(x => x.trim()).filter(Boolean));
  if (!origins.size && process.env.NODE_ENV !== 'production') {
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
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };
}
function errorHandler(err, _req, res, next) {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.parse.failed' && /^\/api\/auth\/(login|signup)\/?$/i.test(_req.path)) {
    return res.status(400).json({ error: 'Invalid authentication request' });
  }
  if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Maximum file size is 10 MB' });
  if (typeof err.code === 'string' && err.code.startsWith('LIMIT_')) return res.status(400).json({ error: 'Invalid upload' });
  if (err.code === 'P2002') return res.status(409).json({ error: 'Record already exists' });
  if (err.code === 'P2025') return res.status(404).json({ error: 'Record not found' });
  const status = [400, 403, 413, 415].includes(err.status) ? err.status : 500;
  if (status === 500) console.error('Request failed:', err.code || err.name || 'Error');
  return res.status(status).json({ error: status === 500 ? 'Unexpected server error' : status === 403 ? 'Origin not allowed' : status === 413 ? 'Request too large' : 'Invalid request' });
}
module.exports = { rateLimit, securityHeaders, corsOptions, errorHandler };
