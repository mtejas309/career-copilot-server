const { check } = require('../lib/http');
const db = require('../lib/prisma');

const skills = 'JavaScript|TypeScript|React|Angular|Vue|Node.js|Java|Spring|Python|Django|SQL|PostgreSQL|MySQL|Redis|MongoDB|AWS|Azure|GCP|Docker|Kubernetes|HTML|CSS|Git|Go|Rust|GraphQL|Excel|Figma|C++|C#|.NET|Linux|Terraform|Tableau|Power BI|Machine Learning|Pandas|Kotlin|Swift|Salesforce|Communication|Project management'.split('|');

function has(text, term) {
  return new RegExp('(?:^|[^a-z0-9+#])' + RegExp.escape(term) + '(?=$|[^a-z0-9+#])', 'i').test(text);
}

function match(text, description, extra = []) {
  const terms = new Map();
  for (const term of [...skills.filter(s => has(description, s)), ...extra]) {
    terms.set(term.toLowerCase(), term);
  }
  check(terms.size, 400, 'Add the required skills for this description');
  const present = [], missing = [];
  for (const term of terms.values()) (has(text, term) ? present : missing).push(term);
  const checks = {
    email: /\S+@\S+\.\S+/.test(text),
    experience: /\b(experience|employment|work history)\b/i.test(text),
    education: /\beducation\b/i.test(text),
    skills: /\b(skills|technologies)\b/i.test(text),
  };
  const score = Math.round(60 * present.length / terms.size + 10 * Object.values(checks).filter(Boolean).length);
  return { score, coverage: Math.round(100 * present.length / terms.size), present, missing, checks };
}

const boards = { stripe: 'Stripe', cloudflare: 'Cloudflare', gitlab: 'GitLab' };
const cache = new Map();
const jobUrl = /^https:\/\/(?:[a-z0-9-]+\.)*(?:greenhouse\.io|stripe\.com|cloudflare\.com|gitlab\.com)\//i;

async function listings(board) {
  const prior = cache.get(board);
  if (prior?.expires > Date.now()) return prior.jobs;
  const response = await fetch('https://boards-api.greenhouse.io/v1/boards/' + board + '/jobs',
    { signal: AbortSignal.timeout(8000), redirect: 'error' });
  if (!response.ok) throw new Error('feed unavailable');
  const { jobs } = await response.json();
  const valid = jobs.filter(j => typeof j?.title === 'string' && j.title.trim() && j.title.length <= 200 &&
    typeof j.location?.name === 'string' && typeof j.absolute_url === 'string' && jobUrl.test(j.absolute_url))
    .map(j => ({ role: j.title, company: boards[board], location: j.location.name, url: j.absolute_url }));
  cache.set(board, { jobs: valid, expires: Date.now() + 300000 });
  return valid;
}

async function search(query, location, load = listings) {
  const sources = Object.keys(boards);
  const results = await Promise.allSettled(sources.map(load));
  const unavailable = [], groups = [];
  results.forEach((result, i) => {
    if (result.status === 'rejected') unavailable.push(boards[sources[i]]);
    else groups.push(result.value.filter(job =>
      query.toLowerCase().split(/\s+/).every(word => (job.role + ' ' + job.company).toLowerCase().includes(word)) &&
      job.location.toLowerCase().includes(location.toLowerCase())));
  });
  check(groups.length, 503, 'Job feeds unavailable');
  const jobs = [];
  for (let i = 0; i < 30; i++) for (const group of groups) {
    if (group[i] && jobs.length < 30) jobs.push(group[i]);
  }
  return { jobs, unavailable };
}

async function analytics(userId) {
  const where = { userId };
  const [stages, interviews, days, goals] = await Promise.all([
    db.application.groupBy({ by: ['stage'], where, _count: true }),
    db.interviewRecord.aggregate({ where, _avg: { score: true }, _count: true }),
    db.studyPlan.count({ where }),
    db.roadmapGoal.groupBy({ by: ['completed'], where: { week: { roadmap: where } }, _count: true }),
  ]);
  return {
    stages: Object.fromEntries(stages.map(r => [r.stage, r._count])),
    interviews: interviews._count, averageScore: interviews._avg.score, days,
    goals: goals.reduce((n, r) => n + r._count, 0),
    completed: goals.find(r => r.completed)?._count || 0,
  };
}
module.exports = { match, search, analytics, jobUrl };
