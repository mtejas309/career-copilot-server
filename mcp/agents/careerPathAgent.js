// Agent: Career Path Advisor
// Suggests job roles the user can apply for now, in 4 weeks, and in 3 months
const { generate } = require('../../src/ai/structured');
const { getUserProfile } = require('../tools/getUserProfile');
const { getResumeAnalysis } = require('../tools/getResumeAnalysis');
const { getRoadmapProgress } = require('../tools/getRoadmapProgress');

async function careerPathAgent(userId) {
  const [profile, resume, roadmap] = await Promise.all([
    getUserProfile({ userId }),
    getResumeAnalysis({ userId }),
    getRoadmapProgress({ userId }),
  ]);

  return generate('career', profile, resume, roadmap);
}

module.exports = { careerPathAgent };
