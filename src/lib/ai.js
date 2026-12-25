const { generate } = require('../ai/structured');
const { coach } = require('../ai/prompts');
const { generateWithTools } = require('./modelRouter');
const { withTools } = require('../../mcp/executor');
const { chatTools } = require('../../mcp/registry');

async function analyzeResume(rawText) {
  return generate('resume', rawText);
}

async function generateRoadmap(profile, analysisJson) {
  return generate('roadmap', profile, analysisJson);
}

async function chatReply(userId, history) {
  return withTools(userId, chatTools, async ({ declarations, call }) => {
    const { text, provider } = await generateWithTools(history, coach, declarations, call, userId);
    return { reply: text, provider };
  });
}

module.exports = { analyzeResume, generateRoadmap, chatReply };
