const db = require('../lib/prisma');
const { check } = require('../lib/http');
const { parse } = require('./text');

const select = { id: true, name: true, kind: true, status: true, revision: true, createdAt: true,
  _count: { select: { chunks: true } } };
const missing = 'Document not found';

exports.list = userId => db.document.findMany({ where: { userId }, select, orderBy: { id: 'desc' } });
exports.get = async (userId, id) => {
  const doc = await db.document.findFirst({ where: { userId, id }, select });
  check(doc, 404, missing);
  return doc;
};

exports.save = async (userId, file, id) => {
  const data = await parse(file);
  if (!id) return db.document.create({ data: { ...data, userId }, select });
  return db.$transaction(async tx => {
    const updated = await tx.document.update({
      where: { id, userId }, select,
      data: { ...data, revision: { increment: 1 }, status: 'queued', leasedAt: null },
    });
    await tx.documentChunk.deleteMany({ where: { documentId: id } });
    return { ...updated, _count: { chunks: 0 } };
  });
};

exports.retry = async (userId, id) => {
  const doc = await exports.get(userId, id);
  check(['failed','ready'].includes(doc.status), 409, 'Document already scheduled');
  return db.document.update({
    where: { id, userId, revision: doc.revision, status: doc.status },
    data: { status: 'queued', leasedAt: null, revision: { increment: 1 } }, select,
  });
};

exports.remove = async (userId, id) => {
  const result = await db.document.deleteMany({ where: { id, userId } });
  check(result.count, 404, missing);
  return { message: 'Document deleted' };
};
