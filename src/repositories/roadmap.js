const prisma = require('../lib/prisma');

exports.latest = userId => prisma.roadmap.findFirst({
  where: { userId }, orderBy: [{ generatedAt: 'desc' }, { id: 'desc' }],
  include: { weeks: { include: { goals: true }, orderBy: { weekNumber: 'asc' } } },
});

exports.create = (userId, aiResult) => {
  return prisma.roadmap.create({
    data: {
      userId,
      title: aiResult.title,
      goal: aiResult.goal,
      duration: aiResult.duration,
      weeks: {
        create: aiResult.weeks.map((w) => ({
          weekNumber: w.weekNumber,
          theme: w.theme,
          resources: w.resources ?? [],
          goals: {
            create: (w.goals ?? []).map((title) => ({ title })),
          },
        })),
      },
    },
    include: {
      weeks: {
        include: { goals: true },
        orderBy: { weekNumber: 'asc' },
      },
    },
  });
};

exports.setGoal = async (userId, id, completed) => {
  const where = { id, week: { roadmap: { userId } } };
  // Change timestamp only when status changes. Retried requests are safe.
  await prisma.roadmapGoal.updateMany({
    where: { ...where, completed: !completed },
    data: { completed, completedAt: completed ? new Date() : null },
  });
  return prisma.roadmapGoal.findFirst({ where });
};
