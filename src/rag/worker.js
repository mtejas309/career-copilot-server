const { split, settings } = require('./text');
const { embed, status } = require('../lib/modelRouter');
const db = require('../lib/prisma');

function validateVector(vector) {
  if (!Array.isArray(vector) || !vector.length || vector.length > 16000 ||
      !vector.every(x => Number.isFinite(x) && Number.isFinite(Math.fround(x))) ||
      !vector.some(x => Math.fround(x) !== 0)) throw new Error('Invalid embedding');
}

async function processOne(client = db, encode = embed, options = settings(), target = null) {
  // Claim a short lease without holding a database connection during inference.
  const [doc] = await client.$queryRaw`
    UPDATE documents SET status='processing', leased_at=timezone('UTC',clock_timestamp()),
      revision=revision+1
    WHERE id=(SELECT id FROM documents
      WHERE (${target}::integer IS NULL OR id=${target}::integer)
      AND (status='queued'
      OR (status='processing' AND leased_at < timezone('UTC',now()) - interval '5 minutes'))
      ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING id, user_id AS "userId", text, revision`;
  if (!doc) return false;
  const where = { id: doc.id, userId: doc.userId, revision: doc.revision, status: 'processing' };
  try {
    const rows = [];
    for (const content of split(doc.text, options)) {
      const renewed = await client.document.updateMany({ where, data: { leasedAt: new Date() } });
      if (!renewed.count) return true;
      const { vector, provider, model } = await require('../ai/quota').run(doc.userId, () => encode(content));
      validateVector(vector);
      const first = rows[0];
      if (first && (first.embedding.length !== vector.length || first.model !== model ||
          first.provider !== provider)) throw new Error('Embedding space changed');
      rows.push({ documentId: doc.id, position: rows.length + 1, content, embedding: vector, provider, model });
    }
    if (!rows.length) throw new Error('Empty document');
    await client.$transaction(async tx => {
      const published = await tx.document.updateMany({ where, data: { status: 'ready', leasedAt: null } });
      if (!published.count) return;
      await tx.documentChunk.deleteMany({ where: { documentId: doc.id } });
      // Bound SQL parameters even for high-dimensional models.
      const batchSize = Math.max(1, Math.floor(20000 / (rows[0].embedding.length + 5)));
      for (let i = 0; i < rows.length; i += batchSize) {
        await tx.documentChunk.createMany({ data: rows.slice(i, i + batchSize) });
      }
    }, { timeout: 30000 });
  } catch {
    await client.document.updateMany({ where, data: { status: 'failed', leasedAt: null } });
    console.warn(JSON.stringify({ event: 'rag.index_failed' }));
  }
  return true;
}

function startWorker() {
  const options = settings();
  if (!status().embeddingsEnabled) return;
  async function poll() {
    let delay = 15000;
    try {
      if (await processOne(db, embed, options)) delay = 100;
    } catch {
      console.error(JSON.stringify({ event: 'rag.queue_unavailable' }));
    }
    setTimeout(poll, delay).unref();
  }
  void poll();
}

module.exports = { startWorker, processOne, validateVector };
