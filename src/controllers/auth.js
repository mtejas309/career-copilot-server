const auth = require('../services/auth');
const { action, check } = require('../lib/http');
const { nonEmptyString, validEmail, validPassword } = require('../lib/validation');

exports.signup = action(req => {
  const { body } = req;
  const { name, email, password } = body || {};
  check(nonEmptyString(name, 100) && validEmail(email) && validPassword(password, 8),
    400, 'Enter a valid name, email and password (at least 8 characters, at most 72 UTF-8 bytes)');
  return auth.signup({ name: name.trim(), email: email.trim(), password }, req);
}, 201);

exports.login = action(req => {
  const { body } = req;
  const { email, password } = body || {};
  check(validEmail(email) && validPassword(password), 400, 'Valid email and password are required');
  return auth.login({ email: email.trim(), password }, req);
});

exports.me = action(req => auth.me(req.userId));
