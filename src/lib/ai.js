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
  const question = history.at(-1).content.trim();
  if (history.length === 1 && /^(?:hi|hello|hey)[!. ]*$/i.test(question)) {
    return { reply: 'Hi! What career or study goal can I help with?', provider: 'local' };
  }
  // Skip tool schemas for short definitions. Keep recent turns for language and style.
  if (/^(?:what (?:is|are)|define|explain) [\p{L}\d .+#/-]{1,80}\??$/iu.test(question) &&
      !/\b(i|me|my|mine|our|we|you|this|that|it|these|those|above|previous|last|next|progress|goals?|resume|profile|roadmap|history|skills?|plan|again|earlier)\b/i.test(question)) {
    const { text, provider } = await generateWithTools(history,
      'Answer directly and briefly unless more detail is requested.', [], undefined, userId);
    return { reply: text, provider };
  }
  return withTools(userId, chatTools, async ({ declarations, call }) => {
    const { text, provider } = await generateWithTools(history, coach, declarations, call, userId);
    return { reply: text, provider };
  });
}

module.exports = { analyzeResume, generateRoadmap, chatReply };
