const chat = require('../repositories/chat');
const { chatReply } = require('../lib/ai');
const { nonEmptyString } = require('../lib/validation');
const { HttpError } = require('../lib/http');

exports.send = async (userId, content) => {
  const history = await chat.recent(userId, 19);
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
