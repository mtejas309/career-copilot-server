const prisma = require('../lib/prisma');
const identity = { id: true, name: true, email: true, role: true };

exports.byEmail = email => prisma.user.findUnique({ where: { email } });
exports.byId = id => prisma.user.findUnique({ where: { id }, select: { ...identity, createdAt: true } });
exports.create = data => prisma.user.create({ data, select: identity });
exports.profile = userId => prisma.profile.findUnique({ where: { userId } });
exports.saveProfile = (userId, data) => prisma.profile.upsert({
  where: { userId }, update: data, create: { userId, skills: [], interests: [], ...data },
});
