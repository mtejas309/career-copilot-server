// The auth body schema follows the server's actual rollout mode.
const string = { type: 'string' };
const integer = { type: 'integer' };
const boolean = { type: 'boolean' };
const date = { type: 'string', format: 'date-time' };
const array = items => ({ type: 'array', items });
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object', properties, ...(required.length ? { required } : {}),
});
const ref = name => ({ $ref: '#/components/schemas/' + name });
const json = schema => ({ 'application/json': { schema } });
const role = { type: 'string', enum: ['user', 'admin'] };
const user = { id: integer, name: string, email: { type: 'string', format: 'email' }, role };
const profile = {
  education: { ...string, nullable: true }, careerGoal: { ...string, nullable: true },
  skills: array(string), interests: array(string),
  dailyStudyHours: { type: 'number', minimum: 0, maximum: 24, nullable: true },
  salaryGoal: { ...integer, minimum: 0, nullable: true },
};
const message = { id: integer, userId: integer, role: string, content: string, createdAt: date };
const schemas = {
  Error: object({ error: string }),
  Envelope: { ...object({ keyId: string, encryptedKey: string, iv: string, encryptedData: string }),
    additionalProperties: false,
    description: 'Standard Base64 except keyId. RSA-OAEP SHA-256 wraps a fresh AES-256 key. AES-GCM uses a 12-byte IV and appended 16-byte tag. Encrypt UTF-8 JSON credentials plus timestamp (Unix ms within 120 seconds) and requestId (unique UUID v4).',
  },
  Session: object({ token: string, user: object(user) }),
  Profile: object({ id: integer, userId: integer, ...profile }),
  Resume: object({ id: integer, createdAt: date, analysisJson: {}, aiUnavailable: boolean }),
  Goal: object({ id: integer, weekId: integer, title: string, completed: boolean, completedAt: { ...date, nullable: true } }),
  Roadmap: object({
    id: integer, userId: integer, title: string, goal: string, duration: integer, generatedAt: date,
    weeks: array(object({ id: integer, roadmapId: integer, weekNumber: integer, theme: string,
      resources: array(string), goals: array(ref('Goal')) })),
  }),
};

function openapi(mode) {
  const paths = {};
  function add(method, path, summary, output, { body, status = 200, publicRoute, upload, errors = [] } = {}) {
    const responses = {
      [status]: { description: 'Success', content: json(output),
        headers: { 'X-Request-Id': { schema: { type: 'string', format: 'uuid' } } } },
      default: { description: 'Request failed', content: json(ref('Error')) },
    };
    for (const code of [...errors, ...(publicRoute ? [] : [401]), 403, 429, 500]) {
      responses[code] = { description: require('node:http').STATUS_CODES[code], content: json(ref('Error')) };
    }
    const op = { summary, responses, tags: [path.split('/')[2] || 'system'] };
    if (publicRoute) op.security = [];
    if (path.includes('{id}')) op.parameters = [{ name: 'id', in: 'path', required: true, schema: { ...integer, minimum: 1 } }];
    if (method === 'get' && ['/api/chat/history', '/api/admin/users'].includes(path)) {
      op.parameters = ['page', 'limit'].map(name => ({
        name, in: 'query', description: 'Opt in to pagination. Defaults to page 1, limit 25. Maximum offset 100000.',
        schema: { type: 'integer', minimum: 1, maximum: name === 'page' ? 100001 : 100 },
      }));
      if (path === '/api/chat/history') op.parameters.push(
        { name: 'recent', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 },
          description: 'Newest messages returned chronologically. Cannot combine with page or limit.' },
        { name: 'before', in: 'query', schema: { type: 'integer', minimum: 1 },
          description: 'With recent, seek before this owned message. Missing or inaccessible cursor returns [].' });
      responses[400] = { description: 'Invalid pagination', content: json(ref('Error')) };
    }
    if (body) op.requestBody = { required: true, content: upload ? { 'multipart/form-data': { schema: body } } : json(body) };
    (paths[path] ??= {})[method] = op;
  }

  add('get', '/health', 'Process health', object({ status: string }), { publicRoute: true });
  add('get', '/api/auth/public-key', 'Fetch the current public key for each submission',
    object({ keyId: string, algorithm: string, publicKey: string }), { publicRoute: true, errors: [503] });
  for (const signup of [false, true]) {
    const legacy = { ...object({ ...(signup ? { name: string } : {}), email: user.email,
      password: { type: 'string', format: 'password', writeOnly: true } }), additionalProperties: false };
    const encrypted = ref('Envelope');
    const body = mode === 'required' ? encrypted : mode === 'optional' ? { oneOf: [encrypted, legacy] } : legacy;
    add('post', signup ? '/api/auth/signup' : '/api/auth/login',
      (signup ? 'Register' : 'Sign in') + ' (encryption ' + mode + ')', ref('Session'),
      { publicRoute: true, body, status: signup ? 201 : 200, errors: [400, signup ? 409 : 401, 413, 503] });
  }
  for (const name of ['refresh', 'logout']) {
    const path = '/api/auth/' + name;
    add('post', path, name === 'refresh' ? 'Rotate HttpOnly refresh cookie and issue a 15-minute access token' : 'Revoke session and clear cookie',
      object(name === 'refresh' ? { token: string } : { message: string }), { publicRoute: true, errors: [401, 403] });
    paths[path].post.parameters = [{ in: 'header', name: 'X-Session', required: true, schema: { type: 'string', enum: ['1'] } },
      { in: 'cookie', name: 'cc_refresh', required: name === 'refresh', schema: string }];
  }
  add('get', '/api/auth/me', 'Current account', object({ ...user, createdAt: date }));
  add('get', '/api/profile', 'Current profile or null before first save', { ...schemas.Profile, nullable: true });
  add('put', '/api/profile', 'Create or update profile', ref('Profile'), { body: object(profile, []), errors: [400] });
  add('post', '/api/resume/upload', 'Upload one PDF or DOCX up to 10 MB', ref('Resume'), {
    upload: true, body: object({ resume: { type: 'string', format: 'binary' } }), status: 201, errors: [400, 413],
  });
  add('get', '/api/resume/analysis', 'Latest resume or null before first upload', { ...schemas.Resume, nullable: true });
  add('post', '/api/resume/retry', 'Retry saved resume analysis', ref('Resume'), { errors: [404, 503] });
  add('get', '/api/roadmap', 'Latest roadmap or null before generation', { ...schemas.Roadmap, nullable: true });
  add('post', '/api/roadmap/generate', 'Generate from the saved profile', ref('Roadmap'), { status: 201, errors: [400, 503] });
  add('patch', '/api/roadmap/goals/{id}', 'Set goal completion', ref('Goal'), { body: object({ completed: boolean }), errors: [400, 404] });
  add('get', '/api/chat/history', 'Chronological chat history', array(object(message)));
  add('delete', '/api/chat/history', 'Clear own chat history', object({ message: string }));
  add('post', '/api/chat/message', 'Send a career coaching question', object({ ...message, provider: string }),
    { body: object({ content: { ...string, maxLength: 10000 } }), errors: [400, 503] });

  const summaryFields = { id: integer, plan: array(string), status: string, attempt: integer, updatedAt: date };
  const run = object({ ...summaryFields, userId: integer, createdAt: date, request: object({}),
    steps: array(object({ step: string, durationMs: integer, attempt: integer, provider: string,
      output: object({}), error: string }, ['step', 'durationMs', 'attempt'])) });
  add('post', '/api/agents/runs', 'Start a workflow and poll by ID', run, {
    status: 202, errors: [400, 404, 409, 503], body: object({
      task: { ...string, enum: ['auto','resume','career','skills','study','readiness','jobs','interview'] },
      message: { ...string, minLength: 1, maxLength: 2000 }, parentId: integer, useDocuments: boolean,
    }, ['message']),
  });
  add('get', '/api/agents/runs', 'Latest 30 workflow summaries', array(object(summaryFields)));
  add('get', '/api/agents/runs/{id}', 'Read workflow checkpoints', run, { errors: [400, 404] });
  add('post', '/api/agents/runs/{id}/retry', 'Resume failed or stalled workflow', run,
    { status: 202, errors: [400, 404, 409, 503] });
  add('get', '/api/agents/providers', 'Configured capabilities, no upstream call', object({
    chatEnabled: boolean, embeddingsEnabled: boolean,
    providers: array(object({ name: string, chat: boolean, embeddings: boolean })),
  }));
  const original = { ...object({ name: string, size: integer }), nullable: true };
  add('get', '/api/resume/files', 'List owned resume versions, newest first',
    array(object({ id: integer, createdAt: date, original })));
  add('delete', '/api/resume/files/{id}', 'Remove resume version and queue original deletion',
    object({ message: string }), { errors: [400,404] });
  for (const url of ['/api/resume/files/{id}/download', '/api/documents/{id}/download']) {
    add('post', url, 'Download private bytes locally or request a 60 second signed R2 URL',
      object({ url: string, expiresIn: integer }), { errors: [400,404,503] });
    paths[url].post.responses[200].content['application/octet-stream'] = { schema: { type: 'string', format: 'binary' } };
  }
  const document = object({ original, id: integer, name: string, kind: string, revision: integer, createdAt: date,
    status: { type: 'string', enum: ['queued','processing','ready','failed'] }, _count: object({ chunks: integer }) });
  const uploadDocument = { upload: true, status: 202, errors: [400, 404, 409, 413, 415],
    body: object({ document: { type: 'string', format: 'binary' } }) };
  const query = { body: object({ query: { ...string, maxLength: 2000 }, documentId: integer,
    kind: { ...string, enum: ['pdf','docx','txt'] }, hybrid: boolean,
    topK: { ...integer, minimum: 1, maximum: 10, default: 5 } }, ['query']), errors: [400, 503] };
  const source = { documentId: integer, revision: integer, name: string, position: integer };
  add('get', '/api/documents', 'List own document metadata', array(document));
  add('post', '/api/documents', 'Queue one PDF, DOCX or UTF-8 TXT up to 5 MB', document, uploadDocument);
  add('get', '/api/documents/{id}', 'Read processing status', document, { errors: [400, 404] });
  add('put', '/api/documents/{id}', 'Replace a document and reindex', document, uploadDocument);
  add('delete', '/api/documents/{id}', 'Delete a document and its chunks', object({ message: string }), { errors: [400, 404] });
  add('post', '/api/documents/{id}/retry', 'Reindex failed or ready document', document, { status: 202, errors: [400, 404, 409] });
  add('post', '/api/documents/search', 'Retrieve matching chunks', array(object({ ...source, content: string, score: { type: 'number' } })), query);
  add('post', '/api/documents/ask', 'Ask a question with verified source excerpts', object({
    answer: string, provider: string, sources: array(object({ ...source, quote: string })),
  }, ['answer','sources']), query);

  const agent = { description: 'Agent-specific JSON result' };
  for (const path of ['job-readiness', 'daily-plan', 'career-path']) {
    add('get', '/api/agents/' + path, 'Generate ' + path, agent, { errors: [503] });
  }
  add('post', '/api/agents/interview/start', 'Generate interview questions', agent, { errors: [503] });
  add('post', '/api/agents/interview/evaluate', 'Evaluate one answer', agent, {
    body: object({ question: string, answer: string, role: string }, ['question', 'answer']), errors: [400, 503],
  });
  add('post', '/api/agents/interview/summary', 'Summarize 1 to 10 matching questions and answers', agent,
    { body: object({ questions: array(string), answers: array(string), save: boolean, role: string }, ['questions','answers']), errors: [400, 503] });
  const stage = { ...string, enum: ['Saved', 'Applied', 'Interview', 'Offer', 'Rejected'] };
  const job = { role: string, company: string, url: string };
  const app = object({ id: integer, ...job, url: { ...string, nullable: true }, stage, createdAt: date, updatedAt: date });
  const plan = object({ id: integer, day: string, plan: object({}), completed: array(integer), reminder: { ...string, nullable: true } });
  const match = object({ id: integer, title: string, createdAt: date, report: object({
    score: integer, coverage: integer, present: array(string), missing: array(string), checks: object({}),
  }) });
  const records = { applications: app, plans: plan, matches: match,
    interviews: object({ id: integer, role: string, score: integer, result: object({}), createdAt: date }) };
  for (const [name, schema] of Object.entries(records)) {
    const url = '/api/career/' + name;
    add('get', url, 'My ' + name, array(schema));
    add('delete', url + '/{id}', 'Remove an owned record', object({ message: string }), { errors: [400,404] });
  }
  add('get', '/api/career/analytics', 'Account progress', object({
    stages: object({}), interviews: integer, averageScore: { type: 'number', nullable: true },
    days: integer, goals: integer, completed: integer,
  }));
  add('post', '/api/career/search', 'Search public employer boards', object({
    jobs: array(object({ ...job, location: string })), unavailable: array(string),
  }), { body: object({ query: string, location: string }, ['query']), errors: [400,503] });
  add('post', '/api/career/applications', 'Track a job', app, {
    body: object({ ...job, stage }, ['role','company']), status: 201, errors: [400] });
  add('patch', '/api/career/applications/{id}', 'Change stage', app, { body: object({ stage }), errors: [400,404] });
  add('post', '/api/career/matches', 'Save heuristic keyword and section estimate', match, {
    body: object({ title: string, description: string, resume: string, skills: array(string) }, ['title','description']),
    status: 201, errors: [400,409] });
  add('post', '/api/career/plans', 'Get or generate the current local day', plan, {
    body: object({ day: { type: 'string', format: 'date' } }), errors: [400,503] });
  add('patch', '/api/career/plans/{id}', 'Update zero-based completed blocks or HH:mm reminder', plan, {
    body: object({ completed: array(integer), reminder: { ...string, nullable: true } }, []), errors: [400,404] });
  add('get', '/api/admin/users', 'Admin only. List accounts', array(object({ ...user, createdAt: date, _count: { type: 'object' } })));
  add('get', '/api/admin/users/{id}', 'Admin only. Account details', object({
    ...user, createdAt: date, profile: { ...schemas.Profile, nullable: true },
    resumes: array(object({ id: integer, createdAt: date, analysisJson: {} })), roadmaps: array(ref('Roadmap')),
  }), { errors: [400, 404] });
  add('patch', '/api/admin/users/{id}/role', 'Admin only. Change role', object(user), { body: object({ role }), errors: [400, 404] });
  add('delete', '/api/admin/users/{id}', 'Admin only. Delete account', object({ message: string }), { errors: [400, 404] });
  add('get', '/api/admin/stats', 'Admin only. Platform totals',
    object({ totalUsers: integer, totalResumes: integer, totalRoadmaps: integer, totalMessages: integer }));
  return {
    openapi: '3.0.3', info: { title: 'AI Career Copilot', version: '1.0.0' }, paths,
    security: [{ bearer: [] }],
    components: { schemas, securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } } },
  };
}
module.exports = { openapi };
