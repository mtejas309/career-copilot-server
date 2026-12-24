const router = require('express').Router();
const multer = require('multer');
const path = require('node:path');
const fs = require('node:fs/promises');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');
const prisma = require('../lib/prisma');
const { requireAuth } = require('../middleware/auth');
const { analyzeResume } = require('../lib/ai');
const { rateLimit } = require('../middleware/security');

const aiLimit = rateLimit({ max: 5, windowMs: 60000, key: req => req.userId });
const upload = multer({
  dest: 'uploads/', // private directory, not mounted by Express
  limits: { fileSize: 10 * 1024 * 1024, files: 1, fields: 0 },
  fileFilter(_req, file, cb) {
    cb(null, ['.pdf', '.docx'].includes(path.extname(file.originalname).toLowerCase()));
  },
});

async function extractText(filePath, originalName) {
  const buffer = await fs.readFile(filePath);
  const ext = path.extname(originalName).toLowerCase();
  if (ext === '.pdf') {
    if (!buffer.subarray(0, 1024).includes(Buffer.from('%PDF-'))) throw new Error('Invalid PDF');
    return (await pdfParse(buffer)).text;
  }
  if (buffer.subarray(0, 4).toString('hex') !== '504b0304') throw new Error('Invalid DOCX');
  return (await mammoth.extractRawText({ buffer })).value;
}
function publicResume(resume) {
  return { id: resume.id, analysisJson: resume.analysisJson, createdAt: resume.createdAt, aiUnavailable: !resume.analysisJson };
}
router.post('/resume/upload', requireAuth, aiLimit, upload.single('resume'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Upload a PDF or DOCX file' });
  let stored = false;
  try {
    let rawText;
    try {
      rawText = (await extractText(req.file.path, req.file.originalname)).trim();
      if (!rawText || rawText.length > 100000) throw new Error('Invalid extracted text');
    } catch {
      return res.status(400).json({ error: 'Unable to read resume. Use a text-based PDF or DOCX with at most 100,000 extracted characters.' });
    }
    let analysisJson = null;
    try { analysisJson = await analyzeResume(rawText); }
    catch { console.error('AI resume analysis failed'); }
    const resume = await prisma.resume.create({
      data: { userId: req.userId, fileUrl: req.file.path, rawText, ...(analysisJson ? { analysisJson } : {}) },
    });
    stored = true;
    res.status(201).json(publicResume(resume));
  } finally {
    if (!stored) await fs.unlink(req.file.path).catch(() => {});
  }
});
router.get('/resume/analysis', requireAuth, async (req, res) => {
  const resume = await prisma.resume.findFirst({
    where: { userId: req.userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  if (!resume) return res.status(404).json({ error: 'No resume found' });
  res.json(publicResume(resume));
});
router.post('/resume/retry', requireAuth, aiLimit, async (req, res) => {
  const resume = await prisma.resume.findFirst({
    where: { userId: req.userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  if (!resume?.rawText) return res.status(404).json({ error: 'No resume text found' });
  if (resume.analysisJson) return res.json(publicResume(resume));
  let analysisJson;
  try { analysisJson = await analyzeResume(resume.rawText); }
  catch { return res.status(503).json({ error: 'AI is unavailable. Your resume remains saved. Try again later.' }); }
  const result = await prisma.resume.updateMany({ where: { id: resume.id, userId: req.userId }, data: { analysisJson } });
  if (!result.count) return res.status(404).json({ error: 'Resume not found' });
  res.json(publicResume({ ...resume, analysisJson }));
});
module.exports = router;
