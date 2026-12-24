const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const users = require('../repositories/users');
const { check } = require('../lib/http');

function session({ id, name, email, role }) {
  const token = jwt.sign({ userId: id }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '7d' });
  return { token, user: { id, name, email, role } };
}

exports.signup = async ({ name, email, password }) => {
  check(!await users.byEmail(email), 409, 'Email already in use');
  const passwordHash = await bcrypt.hash(password, 12);
  return session(await users.create({ name, email, passwordHash }));
};

exports.login = async ({ email, password }) => {
  const user = await users.byEmail(email);
  check(user && await bcrypt.compare(password, user.passwordHash), 401, 'Invalid credentials');
  return session(user);
};

exports.me = async id => {
  const user = await users.byId(id);
  check(user, 401, 'Account not found');
  return user;
};
