const router = require('express').Router();
const multer = require('multer');
const { requireAuth } = require('../middleware/auth');
const { userLimit } = require('../middleware/security');
const { positiveId } = require('../lib/validation');
const { failure, action, check } = require('../lib/http');
const docs = require('../rag/documents');
const { ask, filters } = require('../rag/search');
const { withTools } = require('../../mcp/executor');

const writes = userLimit(5);
const queries = userLimit(15);
const multipart = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: 5 * 1024 * 1024, fields: 0, parts: 2 },
}).single('document');

function upload(req, res, next) {
  if (!req.is('multipart/form-data')) return failure(res, 415, 'Use multipart/form-data');
  multipart(req, res, err => {
    if (!err || err instanceof multer.MulterError) return next(err);
    return failure(res, 400, 'Invalid multipart document');
  });
}

router.use(requireAuth);
router.param('id', (req, res, next, raw) => {
  req.docId = positiveId(raw);
  if (!req.docId) return failure(res, 400, 'Invalid document ID');
  next();
});

router.get('/', action(req => docs.list(req.userId)));
router.post('/', writes, upload, action(req => docs.save(req.userId, req.file), 202));
router.get('/:id', action(req => docs.get(req.userId, req.docId)));
router.post('/:id/download', userLimit(30), require('../storage/managed').download('document'));
router.put('/:id', writes, upload, action(req => docs.save(req.userId, req.file, req.docId), 202));
router.delete('/:id', action(req => docs.remove(req.userId, req.docId)));
router.post('/:id/retry', writes, action(req => docs.retry(req.userId, req.docId), 202));
router.post('/search', queries, action(async req => {
  const input = filters(req.body);
  return withTools(req.userId, ['searchKnowledgeBase'], async ({ call }) => {
    const result = await call('searchKnowledgeBase', input);
    check(!result.error, 503, 'Document search unavailable');
    return result.matches;
  }, { timeoutMs: 71000 });
}));
router.post('/ask', queries, action(req => ask(req.userId, req.body)));

module.exports = router;
