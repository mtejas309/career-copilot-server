class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function check(condition, status, message) {
  if (!condition) throw new HttpError(status, message);
}

function failure(res, status, error) {
  return res.status(status).json({ error });
}

// Preserve direct JSON responses. Express 5 forwards unexpected errors.
function action(handler, status = 200) {
  return async (req, res) => {
    try {
      const result = await handler(req);
      return res.status(status).json(result);
    } catch (err) {
      if (require('../ai/quota').current()?.exhausted) {
        res.set('Retry-After', String(86400 - Math.floor(Date.now() / 1000) % 86400));
        return failure(res, 429, 'Daily AI limit reached');
      }
      if (err instanceof HttpError) return failure(res, err.status, err.message);
      throw err;
    }
  };
}

module.exports = { HttpError, check, action, failure };
