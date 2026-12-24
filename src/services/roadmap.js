const users = require('../repositories/users');
const resumes = require('../repositories/resumes');
const plans = require('../repositories/roadmap');
const ai = require('../lib/ai');
const { check, HttpError } = require('../lib/http');

exports.generate = async userId => {
  const [profile, resume] = await Promise.all([users.profile(userId), resumes.latest(userId)]);
  check(profile, 400, 'Complete your profile first');
  let plan;
  try {
    plan = await ai.generateRoadmap(profile, resume?.analysisJson ?? {});
  } catch {
    throw new HttpError(503, 'AI is currently unavailable. Please try again later.');
  }
  return plans.create(userId, plan);
};
