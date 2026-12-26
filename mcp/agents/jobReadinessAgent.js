// Agent: Job Readiness
// Evaluates if the user is ready to apply for jobs based on profile, resume, and roadmap
const { generate } = require('../../src/ai/structured');
const { readTools } = require('../executor');

async function jobReadinessAgent(userId) {
  const [profile, resume, roadmap] = await readTools(userId, [
    'getUserProfile', 'getResumeAnalysis', 'getRoadmapProgress',
  ]);

  return generate('readiness', profile, resume, roadmap);
}

module.exports = { jobReadinessAgent };
