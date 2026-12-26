const prisma = require('../lib/prisma');

exports.latest = (userId, includeText = false) => prisma.resume.findFirst({
  select: { id: true, createdAt: true, analysisJson: true, rawText: includeText },
  where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
});
exports.create = data => prisma.resume.create({ data });
exports.saveAnalysis = (userId, id, analysisJson) => prisma.resume.updateMany({
  where: { id, userId }, data: { analysisJson },
});
