// MCP Tool: getResumeAnalysis
// Fetches latest resume analysis JSON from DB — no re-calling AI
const prisma = require('../../src/lib/prisma');

async function getResumeAnalysis({ userId }) {
  try {
    const resume = await prisma.resume.findFirst({
      where: { userId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    if (!resume) return { error: 'No resume found for this user' };
    if (!resume.analysisJson) return { error: 'Resume uploaded but not yet analyzed' };

    const a = resume.analysisJson;
    return {
      strengths: a.strengths ?? [],
      weaknesses: a.weaknesses ?? [],
      skillGaps: a.missingSkills ?? [],
      recommendations: a.recommendations ?? [],
      skills: a.skills ?? [],
      experience: a.experience ?? '',
    };
  } catch {
    return { error: 'Tool unavailable' };
  }
}

module.exports = { getResumeAnalysis };
