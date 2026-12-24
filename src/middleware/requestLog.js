const { randomUUID } = require('node:crypto');

function requestLog(write) {
  return (req, res, next) => {
    const started = performance.now();
    req.id = randomUUID();
    res.setHeader('X-Request-Id', req.id);
    res.once('close', () => {
      const status = res.writableFinished ? res.statusCode : 499;
      // Log only route templates. Raw URLs, headers and errors can contain secrets.
      write({
        time: new Date().toISOString(), event: 'http.request',
        level: status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info',
        requestId: req.id, method: req.method, route: req.route?.path || 'unmatched',
        status, durationMs: Math.round(performance.now() - started),
      });
    });
    next();
  };
}
module.exports = { requestLog };
