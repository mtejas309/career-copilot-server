const managed = require('../storage/managed');
const db = require('../lib/prisma');
const path = require('node:path');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');
const { analyzeResume } = require('../lib/ai');
const { check, HttpError } = require('../lib/http');
const resumes = require('../repositories/resumes');

async function extractText(buffer, originalName) {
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

exports.upload = async (userId, file) => {
  check(file.originalname.length <= 180 && !/[\x00-\x1f\x7f\\/]/.test(file.originalname), 400, 'Invalid filename');
  let rawText;
  try {
    rawText = (await extractText(file.buffer, file.originalname)).trim();
    if (!rawText || rawText.length > 100000) throw new Error('Invalid extracted text');
  } catch {
    throw new HttpError(400, 'Unable to read resume. Use a text-based PDF or DOCX with at most 100,000 extracted characters.');
  }
  let analysisJson;
  try { analysisJson = await analyzeResume(rawText); }
  catch { /* Preserve the resume so the user can retry later. */ }
  const resume = await managed.store(userId, 'resume', file.originalname, file.buffer, (tx, fileMeta) =>
    tx.resume.create({ data: { userId, fileMeta, rawText, ...(analysisJson ? { analysisJson } : {}) } }));
  return publicResume(resume);
};

exports.list = async userId => (await db.resume.findMany({
  where: { userId }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  select: { id: true, createdAt: true, fileMeta: true },
})).map(managed.describe);

exports.remove = async (userId, id) => {
  const result = await db.resume.deleteMany({ where: { id, userId } });
  check(result.count, 404, 'Resume not found');
  return { message: 'Resume deleted' };
};

exports.analysis = async userId => {
  const resume = await resumes.latest(userId);
  return resume ? publicResume(resume) : null;
};

exports.retry = async userId => {
  const resume = await resumes.latest(userId, true);
  check(resume?.rawText, 404, 'No resume text found');
  if (resume.analysisJson) return publicResume(resume);
  let analysisJson;
  try { analysisJson = await analyzeResume(resume.rawText); }
  catch { throw new HttpError(503, 'AI is unavailable. Your resume remains saved. Try again later.'); }
  const result = await resumes.saveAnalysis(userId, resume.id, analysisJson);
  check(result.count, 404, 'Resume not found');
  return publicResume({ ...resume, analysisJson });
};
