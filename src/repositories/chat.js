const prisma = require('../lib/prisma');

exports.history = userId => prisma.chatMessage.findMany({
  where: { userId }, orderBy: { createdAt: 'asc' },
});

exports.recent = (userId, take) => prisma.chatMessage.findMany({
  where: { userId }, orderBy: { createdAt: 'desc' }, take,
});

exports.saveTurn = async (userId, question, reply) => {
  const [, answer] = await prisma.$transaction([
    prisma.chatMessage.create({ data: { userId, role: 'user', content: question } }),
    prisma.chatMessage.create({ data: { userId, role: 'assistant', content: reply } }),
  ]);
  return answer;
};

exports.clear = userId => prisma.chatMessage.deleteMany({ where: { userId } });
