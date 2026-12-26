// Dry run by default. No user data, object names, paths or credentials are logged.
require('dotenv').config({ quiet: true });
const fs = require('node:fs/promises');
const path = require('node:path');
const { Prisma } = require('@prisma/client');
const db = require('../src/lib/prisma');
const files = require('../src/storage/files');
const { store } = require('../src/storage/managed');

async function legacy(fileUrl) {
  if (!/^uploads[\\/][a-f0-9]{32}$/i.test(fileUrl || '')) return null;
  const file = path.resolve(fileUrl);
  if (await fs.realpath(file) !== file) return null;
  const stat = await fs.stat(file);
  if (!stat.isFile() || stat.size > 10 * 1024 * 1024) return null;
  const bytes = await fs.readFile(file);
  const ext = bytes.subarray(0, 1024).includes(Buffer.from('%PDF-')) ? '.pdf' :
    bytes.subarray(0, 4).toString('hex') === '504b0304' ? '.docx' : null;
  return ext && { bytes, name: 'resume' + ext };
}

async function run() {
  const config = files.configure();
  const apply = process.argv.includes('--apply');
  const counts = { apply, destination: config?.store || (config ? 'r2' : 'local'), eligible: 0, migrated: 0, unavailable: 0, failed: 0 };
  for (const type of ['resume', 'document']) {
    let cursor = 0;
    for (;;) {
      const rows = await db[type].findMany({ where: { id: { gt: cursor } }, take: 100,
        orderBy: { id: 'asc' }, select: { id: true, userId: true, fileMeta: true, ...(type === 'resume' ? { fileUrl: true } : {}) } });
      if (!rows.length) break;
      for (const { id, userId, fileMeta, fileUrl } of rows) {
        cursor = id;
        if (fileMeta && (!config || fileMeta.store !== 'local')) continue;
        try {
          const original = fileMeta ? { name: fileMeta.name, bytes: await files.read(fileMeta, null) } :
            type === 'resume' ? await legacy(fileUrl) : null;
          if (!original) { counts.unavailable++; continue; }
          counts.eligible++;
          if (!apply) continue;
          await store(userId, type, original.name, original.bytes, async (tx, meta) => {
            const where = { id, userId, fileMeta: { equals: fileMeta || Prisma.DbNull } };
            if (type === 'resume') where.fileUrl = fileUrl;
            const data = type === 'resume' ? { fileMeta: meta, fileUrl: null } : { fileMeta: meta };
            const changed = await tx[type].updateMany({ where, data });
            if (!changed.count) throw new Error('Record changed');
          }, true);
          counts.migrated++;
        } catch { counts.failed++; }
      }
    }
  }
  console.log(counts);
  if (counts.failed || counts.unavailable) process.exitCode = 1;
}
run().catch(() => { console.error('Migration unavailable'); process.exitCode = 1; }).finally(() => db.$disconnect());
