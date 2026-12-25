// MCP Executor
// Single entry point to call any MCP tool by name.
// AI layer calls this after deciding which tools are needed.
const { getUserProfile } = require('./tools/getUserProfile');
const { getResumeAnalysis } = require('./tools/getResumeAnalysis');
const { getRoadmapProgress } = require('./tools/getRoadmapProgress');
const { getChatHistorySummary } = require('./tools/getChatHistorySummary');

const tools = {
  getUserProfile,
  getResumeAnalysis,
  getRoadmapProgress,
  getChatHistorySummary,
};

// The server supplies the authenticated identity.
const toolDeclarations = [
  {
    name: 'getUserProfile',
    description: 'Get the user profile including education, skills, interests, career goal, salary goal, and study hours.',
  },
  {
    name: 'getResumeAnalysis',
    description: 'Get the AI analysis of the user resume including strengths, weaknesses, skill gaps, and recommendations.',
  },
  {
    name: 'getRoadmapProgress',
    description: 'Get the user roadmap progress including completed goals, pending goals, and progress percentage.',
  },
  {
    name: 'getChatHistorySummary',
    description: 'Get a summary of the user recent chat history including common topics and recent questions.',
  },
];

async function executeTool(name, args) {
  const tool = tools[name];
  if (!Object.hasOwn(tools, name)) throw new Error(`Unknown MCP tool: ${name}`);
  return await tool(args);
}

module.exports = { toolDeclarations, executeTool };
