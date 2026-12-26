const chat = require('../repositories/chat');
const { chatReply } = require('../lib/ai');
const { nonEmptyString } = require('../lib/validation');
const { HttpError } = require('../lib/http');

exports.send = async (userId, content) => {
  const recall = /\b(earlier|first|previous|history|recap|summari[sz]e|remember|before|discussed)\b/i.test(content);
  const history = await chat.recent(userId, recall ? 19 : 4);
  let result;
  try {
    result = await chatReply(userId, [...history.reverse(), { role: 'user', content }]);
    if (!nonEmptyString(result.reply, 100000)) throw new Error('Invalid reply');
  } catch {
    throw new HttpError(503, 'AI is currently unavailable. Please try again later.');
  }
  const answer = await chat.saveTurn(userId, content, result.reply);
  return { ...answer, provider: result.provider };
};
