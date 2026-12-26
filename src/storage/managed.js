const db = require('../lib/prisma');
const { HttpError } = require('../lib/http');
const files = require('./files');

// Stage cleanup before writing. A crash leaves a durable job, never a public orphan.
async function store(userId, type, name, bytes, commit, verify = false) {
  const config = files.configure();
  const fileMeta = files.metadata(userId, type, name, bytes, config);
  const retryAt = new Date(Date.now() + 3600000);
  const staged = await db.fileRemoval.create({ data: { fileMeta, retryAt } });
  try {
    try {
      await files.put(fileMeta, bytes, config);
      if (verify) await files.read(fileMeta, config);
    } catch { throw new HttpError(503, 'Unable to store original file'); }
    return await db.$transaction(async tx => {
      const cancelled = await tx.fileRemoval.deleteMany({ where: { id: staged.id, retryAt } });
      if (!cancelled.count) throw new HttpError(409, 'Upload expired');
      return commit(tx, fileMeta);
    });
  } catch (err) {
    await db.fileRemoval.updateMany({ where: { id: staged.id }, data: { retryAt: new Date() } })
      .catch(() => {});
    throw err;
  }
}

async function cleanup() {
  const config = files.configure();
  // Use the database clock and claim a batch atomically across worker instances.
  const jobs = await db.$queryRaw`
    UPDATE file_removals SET retry_at = clock_timestamp() + interval '5 minutes'
    WHERE id IN (
      SELECT id FROM file_removals WHERE retry_at <= clock_timestamp()
      ORDER BY retry_at LIMIT 20 FOR UPDATE SKIP LOCKED
    ) RETURNING id, file_meta AS "fileMeta"
  `;
  for (const { id, fileMeta } of jobs) {
    try {
      await files.remove(fileMeta, config);
      await db.fileRemoval.deleteMany({ where: { id } });
    } catch { console.warn(JSON.stringify({ event: 'storage.cleanup_deferred' })); }
  }
}

function start() {
  async function poll() {
    try { await cleanup(); }
    catch { console.warn(JSON.stringify({ event: 'storage.queue_unavailable' })); }
    setTimeout(poll, 60000).unref();
  }
  void poll();
}

function describe(row) {
  const { fileMeta, ...fields } = row;
  return { ...fields, original: fileMeta ? { name: fileMeta.name, size: fileMeta.size } : null };
}

function download(type) {
  return async (req, res, next) => {
    try {
      const id = require('../lib/validation').positiveId(req.params.id);
      if (!id) throw new HttpError(400, 'Invalid ID');
      const row = await db[type].findFirst({ where: { id, userId: req.userId }, select: { fileMeta: true } });
      const result = await files.download(row?.fileMeta, req.userId, type);
      res.set('Cache-Control', 'private, no-store');
      if (result.bytes) return res.attachment(result.name).type('application/octet-stream').send(result.bytes);
      return res.json(result);
    } catch (error) {
      if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
      next(error);
    }
  };
}

module.exports = { store, cleanup, start, describe, download };
