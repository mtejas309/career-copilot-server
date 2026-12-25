const { generate } = require('../ai/structured');
const { coach } = require('../ai/prompts');
const { generateWithTools } = require('./modelRouter');
const { toolDeclarations, executeTool } = require('../../mcp/executor');

async function analyzeResume(rawText) {
  return generate('resume', rawText);
}

async function generateRoadmap(profile, analysisJson) {
  return generate('roadmap', profile, analysisJson);
}

async function chatReply(userId, history) {
  const { text, provider } = await generateWithTools(history, coach, toolDeclarations, executeTool, userId);
  return { reply: text, provider };
}

module.exports = { analyzeResume, generateRoadmap, chatReply };
