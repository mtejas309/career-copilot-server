const db = require('../lib/prisma');
const { check } = require('../lib/http');
const { parse } = require('./text');

const managed = require('../storage/managed');
const select = { fileMeta: true, id: true, name: true, kind: true, status: true, revision: true, createdAt: true,
  _count: { select: { chunks: true } } };
const missing = 'Document not found';

exports.list = userId => db.document.findMany({ where: { userId }, select, orderBy: { id: 'desc' } }).then(rows => rows.map(managed.describe));
exports.get = async (userId, id) => {
  const doc = await db.document.findFirst({ where: { userId, id }, select });
  check(doc, 404, missing);
  return managed.describe(doc);
};

exports.save = async (userId, file, id) => {
  const prior = id ? await exports.get(userId, id) : null;
  const data = await parse(file);
  const saved = await managed.store(userId, 'document', data.name, file.buffer, async (tx, fileMeta) => {
    if (!prior) return tx.document.create({ data: { ...data, fileMeta, userId }, select });
    const updated = await tx.document.update({
      where: { id, userId, revision: prior.revision },
      data: { ...data, fileMeta, revision: { increment: 1 }, status: 'queued', leasedAt: null },
      select,
    });
    await tx.documentChunk.deleteMany({ where: { documentId: id } });
    return { ...updated, _count: { chunks: 0 } };
  });
  return managed.describe(saved);
};

exports.retry = async (userId, id) => {
  const doc = await exports.get(userId, id);
  check(['failed','ready'].includes(doc.status), 409, 'Document already scheduled');
  return db.document.update({
    where: { id, userId, revision: doc.revision, status: doc.status },
    data: { status: 'queued', leasedAt: null, revision: { increment: 1 } }, select,
  }).then(managed.describe);
};

exports.remove = async (userId, id) => {
  const result = await db.document.deleteMany({ where: { id, userId } });
  check(result.count, 404, missing);
  return { message: 'Document deleted' };
};
