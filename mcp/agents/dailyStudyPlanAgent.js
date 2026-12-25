// Agent: Daily Study Plan
// Generates a personalized study plan for today based on pending goals and study hours
const { generate } = require('../../src/ai/structured');
const { readTools } = require('../executor');

async function dailyStudyPlanAgent(userId) {
  const [profile, roadmap, chatSummary] = await readTools(userId, [
    'getUserProfile', 'getRoadmapProgress', 'getChatHistorySummary',
  ]);

  return generate('daily', profile, roadmap, chatSummary);
}

module.exports = { dailyStudyPlanAgent };
