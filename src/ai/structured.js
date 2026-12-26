const prompts = require('./prompts');
const router = require('../lib/modelRouter');
const { ProviderError } = require('./providers');

const text = v => typeof v === 'string' && v.trim().length > 0 && v.length <= 10000;
const between = (low, high) => value => Number.isFinite(value) && value >= low && value <= high;
const percent = between(0, 100);
const count = v => Number.isSafeInteger(v) && v >= 0;
const choice = (...options) => v => options.includes(v);
const list = (valid, min = 0, max = 100) => v =>
  Array.isArray(v) && v.length >= min && v.length <= max && v.every(valid);
const strings = list(text);
const shape = fields => value => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.entries(fields).every(([key, valid]) => valid(value[key]));
const grade = choice('Excellent', 'Good', 'Average', 'Needs Improvement');
const job = { title: text, salaryRange: text, matchPercentage: percent };
const futureJobs = list(shape({ ...job, whatToComplete: strings }), 1);
const week = shape({ weekNumber: count, theme: text, resources: strings, goals: list(text, 1) });
const validators = {
  resume: shape({ skills: strings, missingSkills: strings, experience: text, strengths: strings,
    weaknesses: strings, recommendations: strings }),
  roadmap: value => shape({ title: text, goal: text, duration: count, weeks: list(week, 1, 52) })(value) &&
    value.duration === value.weeks.length && value.weeks.every((w, i) => w.weekNumber === i + 1),
  career: shape({ currentLevel: text, targetRole: text, salaryGrowth: text, advice: text,
    now: list(shape({ ...job, requiredSkills: strings, userHas: strings, userMissing: strings }), 1),
    inFourWeeks: futureJobs, inThreeMonths: futureJobs }),
  daily: shape({ date: text, totalHours: between(0, 24), greeting: text, focusGoal: text, tip: text,
    estimatedProgress: text, blocks: list(shape({ time: text, topic: text, goal: text, resource: text,
      type: choice('learn', 'practice', 'review') }), 1) }),
  readiness: shape({ readinessScore: percent, verdict: choice('Ready', 'Almost Ready', 'Not Ready'),
    currentSkills: strings, missingSkills: strings, completedGoals: count, pendingGoals: count,
    progressPercentage: percent, canApplyFor: strings, readyIn: text, topActions: strings, summary: text }),
  interview: shape({ role: text, difficulty: choice('Junior', 'Mid', 'Senior'), totalQuestions: choice(5),
    estimatedTime: text, focusAreas: strings, questions: list(shape({ id: count,
      type: choice('technical','behavioral','gap'), question: text, topic: text,
      hint: v => v === undefined || typeof v === 'string' }), 5, 5) }),
  evaluation: shape({ score: between(1, 10), grade, strengths: strings, improvements: strings,
    modelAnswer: text, feedback: text }),
  summary: shape({ overallScore: between(1, 100), grade, strongAreas: strings, weakAreas: strings,
    topRecommendations: strings, readyToInterview: v => typeof v === 'boolean', summary: text }),
};

function parseResult(task, raw) {
  try {
    const data = JSON.parse(raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
    if (validators[task](data)) return data;
  } catch { /* Never forward model text or parser details. */ }
  throw new ProviderError('invalid_output');
}

async function generate(task, ...args) {
  const { text } = await router.generateText(prompts[task](...args));
  return parseResult(task, text);
}

module.exports = { generate, parseResult };
