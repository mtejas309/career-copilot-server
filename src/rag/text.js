const { createHash } = require('node:crypto');
const { Worker } = require('node:worker_threads');
const { extname } = require('node:path');
const { check, HttpError } = require('../lib/http');

function settings(env = process.env) {
  const size = Number(env.RAG_CHUNK_SIZE ?? 1200);
  const overlap = Number(env.RAG_CHUNK_OVERLAP ?? 180);
  const minimum = Number(env.RAG_MIN_SCORE ?? 0.35);
  if (!Number.isInteger(size) || size < 400 || size > 2400 ||
      !Number.isInteger(overlap) || overlap < 0 || overlap > size / 2 ||
      !Number.isFinite(minimum) || minimum < 0 || minimum > 1) throw new Error('Invalid RAG settings');
  return { size, overlap, minimum };
}

function split(text, { size, overlap }) {
  const chars = Array.from(text);
  const parts = [];
  for (let start = 0; start < chars.length; start += size - overlap) {
    const content = chars.slice(start, start + size).join('').trim();
    if (content) parts.push(content);
    if (start + size >= chars.length) break;
  }
  return parts;
}

let activeParsers = 0;

function extract(buffer, kind) {
  if (kind === 'txt') return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  return new Promise((resolve, reject) => {
    const worker = new Worker(require.resolve('./parser'), {
      env: {}, workerData: { buffer, kind }, resourceLimits: { maxOldGenerationSizeMb: 128 },
    });
    const timer = setTimeout(() => worker.terminate(), 10000);
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', () => {
      clearTimeout(timer);
      reject(new Error('Document extraction stopped'));
    });
  });
}

async function parse(file) {
  check(file, 400, 'A document is required');
  const name = file.originalname.normalize('NFC');
  const kind = extname(name).slice(1).toLowerCase();
  check(name.length <= 180 && !/[\p{Cc}\p{Cf}\\/]/u.test(name), 400, 'Invalid filename');
  check(['txt','pdf','docx'].includes(kind), 415, 'Upload a PDF, DOCX or UTF-8 TXT file');
  check(activeParsers < 3, 503, 'Document parsers busy. Try again later.');
  activeParsers++;
  try {
    const raw = await extract(file.buffer, kind);
    if (typeof raw !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(raw)) throw new Error();
    const text = raw.normalize('NFC').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (!text || text.length > 100000) throw new Error();
    return { name, kind, text, digest: createHash('sha256').update(text).digest('hex') };
  } catch {
    throw new HttpError(400, 'Unreadable document. Provide 1 to 100000 characters of extractable text.');
  } finally {
    activeParsers--;
  }
}

module.exports = { parse, split, settings };
