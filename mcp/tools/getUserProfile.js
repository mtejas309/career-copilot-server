// MCP Tool: getUserProfile
// Wraps existing Prisma profile query — no business logic here
const prisma = require('../../src/lib/prisma');

async function getUserProfile({ userId }) {
  try {
    const profile = await prisma.profile.findUnique({ where: { userId } });
    if (!profile) return { error: 'No profile found for this user' };
    return {
      education: profile.education,
      skills: profile.skills,
      interests: profile.interests,
      careerGoal: profile.careerGoal,
      salaryGoal: profile.salaryGoal,
      studyHours: profile.dailyStudyHours,
    };
  } catch {
    return { error: 'Tool unavailable' };
  }
}

module.exports = { getUserProfile };
