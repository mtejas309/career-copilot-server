const { z } = require('zod');
const { getUserProfile } = require('./tools/getUserProfile');
const { getResumeAnalysis } = require('./tools/getResumeAnalysis');
const { getRoadmapProgress } = require('./tools/getRoadmapProgress');
const { getChatHistorySummary } = require('./tools/getChatHistorySummary');

const strings = z.array(z.string());
const count = z.int().nonnegative();
const id = z.int().positive().max(2147483647);

function read(description, handler, fields) {
  return {
    description,
    inputSchema: z.strictObject({}),
    outputSchema: z.strictObject(fields),
    run: userId => handler({ userId }),
  };
}

const tools = {
  getUserProfile: read('Get the signed-in user profile and study preferences.', getUserProfile, {
    education: z.string().nullable(), skills: strings, interests: strings, careerGoal: z.string().nullable(),
    salaryGoal: count.nullable(), studyHours: z.number().min(0).max(24).nullable(),
  }),
  getResumeAnalysis: read('Get the latest resume analysis without the original text or path.', getResumeAnalysis, {
    strengths: strings, weaknesses: strings, skillGaps: strings, recommendations: strings,
    skills: strings, experience: z.string(),
  }),
  getSkillGaps: read('Get only missing skills from the latest resume analysis.', async args => {
    const analysis = await getResumeAnalysis(args);
    return analysis.error ? analysis : { skillGaps: analysis.skillGaps };
  }, { skillGaps: strings }),
  getRoadmapProgress: read('Get latest roadmap progress and pending goals.', getRoadmapProgress, {
    title: z.string(), goal: z.string(), duration: count, totalGoals: count, completedGoals: strings,
    pendingGoals: strings, progressPercentage: count.max(100), currentWeek: count,
  }),
  getChatHistorySummary: read('Summarize recent questions and career topics.', getChatHistorySummary, {
    commonTopics: strings, userInterests: strings, recentQuestions: strings, totalMessagesSent: count.optional(),
  }),
  searchKnowledgeBase: {
    description: 'Find relevant passages in documents owned by the authenticated account.',
    inputSchema: z.strictObject({
      query: z.string().trim().min(1).max(2000), documentId: id.nullish(),
      kind: z.enum(['pdf', 'docx', 'txt']).nullish(), topK: z.int().min(1).max(10).optional(),
      hybrid: z.boolean().optional(),
    }),
    outputSchema: z.strictObject({ matches: z.array(z.strictObject({
      documentId: id, revision: id, name: z.string(), position: id, content: z.string(), score: z.number(),
    })).max(10) }),
    run: async (userId, input) => ({ matches: await require('../src/rag/search').search(userId, input) }),
  },
};

const chatTools = ['getUserProfile', 'getResumeAnalysis', 'getSkillGaps', 'getRoadmapProgress', 'getChatHistorySummary'];
module.exports = { tools, chatTools };
