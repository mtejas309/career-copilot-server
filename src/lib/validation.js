function nonEmptyString(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}
function positiveId(value) {
  return typeof value === 'string' && /^[1-9]\d*$/.test(value) &&
    Number.isSafeInteger(Number(value)) && Number(value) <= 2147483647 ? Number(value) : null;
}
function validEmail(value) {
  return nonEmptyString(value, 254) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
function validPassword(value, minimum = 1) {
  return typeof value === 'string' && value.length >= minimum && Buffer.byteLength(value, 'utf8') <= 72;
}
function profileData(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const result = {};
  for (const key of ['education', 'careerGoal']) {
    if (body[key] !== undefined) {
      if (body[key] !== null && (typeof body[key] !== 'string' || body[key].length > 1000)) return null;
      result[key] = body[key]?.trim() || null;
    }
  }
  for (const key of ['skills', 'interests']) {
    if (body[key] !== undefined) {
      if (!Array.isArray(body[key]) || body[key].length > 100 || !body[key].every(v => nonEmptyString(v, 100))) return null;
      result[key] = [...new Set(body[key].map(s => s.trim()))];
    }
  }
  for (const [key, max, integer] of [['salaryGoal', 2147483647, true], ['dailyStudyHours', 24, false]]) {
    if (body[key] !== undefined) {
      const v = body[key];
      if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max || (integer && !Number.isInteger(v)))) return null;
      result[key] = v;
    }
  }
  return result;
}
function interviewPairs(questions, answers) {
  if (!Array.isArray(questions) || !Array.isArray(answers) || questions.length < 1 ||
      questions.length > 10 || questions.length !== answers.length ||
      !questions.every(q => nonEmptyString(q, 4000)) || !answers.every(a => nonEmptyString(a, 10000))) return null;
  return questions.map((question, i) => ({ question, answer: answers[i] }));
}
module.exports = { nonEmptyString, positiveId, validEmail, validPassword, profileData, interviewPairs };
