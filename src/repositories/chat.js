const prisma = require('../lib/prisma');

exports.history = (userId, page) => prisma.chatMessage.findMany({
  ...page, where: { userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
});

exports.recent = (userId, take) => prisma.chatMessage.findMany({
  where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take,
});

exports.saveTurn = async (userId, question, reply) => {
  const [, answer] = await prisma.$transaction([
    prisma.chatMessage.create({ data: { userId, role: 'user', content: question } }),
    prisma.chatMessage.create({ data: { userId, role: 'assistant', content: reply } }),
  ]);
  return answer;
};

exports.clear = userId => prisma.chatMessage.deleteMany({ where: { userId } });

// Seek before a stable, owner-scoped (created_at, id) pair even when timestamps tie.
exports.windowBefore = async (userId, take, before) => {
  if (!before) return (await exports.recent(userId, take)).reverse();
  const rows = await prisma.$queryRaw`
    SELECT id, user_id AS "userId", role, content, created_at AS "createdAt"
    FROM chat_messages
    WHERE user_id = ${userId} AND (created_at, id) < (
      SELECT created_at, id FROM chat_messages WHERE user_id = ${userId} AND id = ${before}
    )
    ORDER BY created_at DESC, id DESC LIMIT ${take}`;
  return rows.reverse();
};
