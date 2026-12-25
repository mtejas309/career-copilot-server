const router = require('express').Router();
const multer = require('multer');
const path = require('node:path');
const { requireAuth } = require('../middleware/auth');
const { userLimit } = require('../middleware/security');
const { action, check } = require('../lib/http');
const resume = require('../services/resume');
const aiLimit = userLimit(5);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 },
  fileFilter(_req, file, cb) {
    cb(null, ['.pdf', '.docx'].includes(path.extname(file.originalname).toLowerCase()));
  },
});


router.post('/resume/upload', requireAuth, aiLimit, upload.single('resume'), action(req => {
  check(req.file, 400, 'Upload a PDF or DOCX file');
  return resume.upload(req.userId, req.file);
}, 201));
router.get('/resume/analysis', requireAuth, action(req => resume.analysis(req.userId)));
router.post('/resume/retry', requireAuth, aiLimit, action(req => resume.retry(req.userId)));

router.get('/resume/files', requireAuth, action(req => resume.list(req.userId)));
router.post('/resume/files/:id/download', requireAuth, userLimit(30), require('../storage/managed').download('resume'));
router.delete('/resume/files/:id', requireAuth, action(req => {
  const id = require('../lib/validation').positiveId(req.params.id);
  check(id, 400, 'Invalid resume ID');
  return resume.remove(req.userId, id);
}));

module.exports = router;
