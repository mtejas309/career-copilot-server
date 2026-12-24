const fs = require('node:fs/promises');
const path = require('node:path');
const pdfParse = require('pdf-parse');
const mammoth = require('mammoth');
const { analyzeResume } = require('../lib/ai');
const { check, HttpError } = require('../lib/http');
const resumes = require('../repositories/resumes');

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

exports.upload = async (userId, file) => {
  let stored = false;
  try {
    let rawText;
    try {
      rawText = (await extractText(file.path, file.originalname)).trim();
      if (!rawText || rawText.length > 100000) throw new Error('Invalid extracted text');
    } catch {
      throw new HttpError(400, 'Unable to read resume. Use a text-based PDF or DOCX with at most 100,000 extracted characters.');
    }
    let analysisJson;
    try { analysisJson = await analyzeResume(rawText); }
    catch { /* Preserve the resume so the user can retry later. */ }
    const resume = await resumes.create({
      userId, fileUrl: file.path, rawText, ...(analysisJson ? { analysisJson } : {}),
    });
    stored = true;
    return publicResume(resume);
  } finally {
    if (!stored) await fs.unlink(file.path).catch(() => {});
  }
};

exports.analysis = async userId => {
  const resume = await resumes.latest(userId);
  check(resume, 404, 'No resume found');
  return publicResume(resume);
};

exports.retry = async userId => {
  const resume = await resumes.latest(userId);
  check(resume?.rawText, 404, 'No resume text found');
  if (resume.analysisJson) return publicResume(resume);
  let analysisJson;
  try { analysisJson = await analyzeResume(resume.rawText); }
  catch { throw new HttpError(503, 'AI is unavailable. Your resume remains saved. Try again later.'); }
  const result = await resumes.saveAnalysis(userId, resume.id, analysisJson);
  check(result.count, 404, 'Resume not found');
  return publicResume({ ...resume, analysisJson });
};
