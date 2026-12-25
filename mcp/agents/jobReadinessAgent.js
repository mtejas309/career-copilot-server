// Agent: Job Readiness
// Evaluates if the user is ready to apply for jobs based on profile, resume, and roadmap
const { generate } = require('../../src/ai/structured');
const { getUserProfile } = require('../tools/getUserProfile');
const { getResumeAnalysis } = require('../tools/getResumeAnalysis');
const { getRoadmapProgress } = require('../tools/getRoadmapProgress');

async function jobReadinessAgent(userId) {
  const [profile, resume, roadmap] = await Promise.all([
    getUserProfile({ userId }),
    getResumeAnalysis({ userId }),
    getRoadmapProgress({ userId }),
  ]);

  return generate('readiness', profile, resume, roadmap);
}

module.exports = { jobReadinessAgent };
