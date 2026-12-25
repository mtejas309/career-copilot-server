// Agent: Daily Study Plan
// Generates a personalized study plan for today based on pending goals and study hours
const { generate } = require('../../src/ai/structured');
const { getUserProfile } = require('../tools/getUserProfile');
const { getRoadmapProgress } = require('../tools/getRoadmapProgress');
const { getChatHistorySummary } = require('../tools/getChatHistorySummary');

async function dailyStudyPlanAgent(userId) {
  const [profile, roadmap, chatSummary] = await Promise.all([
    getUserProfile({ userId }),
    getRoadmapProgress({ userId }),
    getChatHistorySummary({ userId }),
  ]);

  return generate('daily', profile, roadmap, chatSummary);
}

module.exports = { dailyStudyPlanAgent };
