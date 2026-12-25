// Agent: Career Path Advisor
// Suggests job roles the user can apply for now, in 4 weeks, and in 3 months
const { generate } = require('../../src/ai/structured');
const { readTools } = require('../executor');

async function careerPathAgent(userId) {
  const [profile, resume, roadmap] = await readTools(userId, [
    'getUserProfile', 'getResumeAnalysis', 'getRoadmapProgress',
  ]);

  return generate('career', profile, resume, roadmap);
}

module.exports = { careerPathAgent };
