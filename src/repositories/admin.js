const prisma = require('../lib/prisma');

exports.list = page => prisma.user.findMany({
  ...page,
  select: {
    id: true,
    name: true,
    email: true,
    role: true,
    createdAt: true,
    _count: {
      select: {
        resumes: true,
        roadmaps: true,
        chatMessages: true,
      },
    },
  },
  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
});

exports.detail = id => prisma.user.findUnique({
  where: { id },
  select: {
    id: true,
    name: true,
    email: true,
    role: true,
    createdAt: true,
    profile: true,
    resumes: {
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, analysisJson: true, createdAt: true },
    },
    roadmaps: {
      orderBy: [{ generatedAt: 'desc' }, { id: 'desc' }],
      include: { weeks: { include: { goals: true } } },
    },
  },
});

exports.remove = id => prisma.user.delete({ where: { id } });

exports.role = (id, role) => prisma.user.update({
  where: { id },
  data: { role },
  select: { id: true, name: true, email: true, role: true },
});

exports.stats = async () => {
  const [totalUsers, totalResumes, totalRoadmaps, totalMessages] = await Promise.all([
    prisma.user.count(),
    prisma.resume.count(),
    prisma.roadmap.count(),
    prisma.chatMessage.count(),
  ]);
  return { totalUsers, totalResumes, totalRoadmaps, totalMessages };
};
