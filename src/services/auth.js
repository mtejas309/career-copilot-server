const bcrypt = require('bcryptjs');
const { start } = require('./sessions');
const users = require('../repositories/users');
const { check } = require('../lib/http');

exports.signup = async ({ name, email, password }, req) => {
  check(!await users.byEmail(email), 409, 'Email already in use');
  const passwordHash = await bcrypt.hash(password, 12);
  return start(req, await users.create({ name, email, passwordHash }));
};

exports.login = async ({ email, password }, req) => {
  const user = await users.byEmail(email);
  check(user && await bcrypt.compare(password, user.passwordHash), 401, 'Invalid credentials');
  return start(req, user);
};

exports.me = async id => {
  const user = await users.byId(id);
  check(user, 401, 'Account not found');
  return user;
};
