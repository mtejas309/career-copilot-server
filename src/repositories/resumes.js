const prisma = require('../lib/prisma');

exports.latest = userId => prisma.resume.findFirst({
  where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
});
exports.create = data => prisma.resume.create({ data });
exports.saveAnalysis = (userId, id, analysisJson) => prisma.resume.updateMany({
  where: { id, userId }, data: { analysisJson },
});
