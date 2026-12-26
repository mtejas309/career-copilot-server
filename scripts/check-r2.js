require('dotenv').config({ quiet: true });
const { randomUUID } = require('node:crypto');
const files = require('../src/storage/files');
const assert = require('node:assert/strict');

async function check() {
  const config = files.configure();
  if (!config) throw new Error('missing');
  const bytes = Buffer.from(randomUUID());
  const meta = files.metadata(0, 'document', 'storage-check.txt', bytes, config);
  try {
    await files.put(meta, bytes, config);
    await files.read(meta, config);
    await assert.rejects(files.download(meta, 1, 'document', config), { status: 404 });
    const result = await files.download(meta, 0, 'document', config);
    if (meta.store === 'postgres') {
      assert.deepEqual(result.bytes, bytes);
      await assert.rejects(files.read({ ...meta, sha256: 'invalid' }, config), { status: 503 });
    } else {
      const response = await fetch(result.url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
      if (!response.ok || !bytes.equals(Buffer.from(await response.arrayBuffer()))) throw new Error('download');
    }
  } finally {
    await files.remove(meta, config);
    config.client?.destroy();
  }
  if (meta.store === 'postgres') {
    await files.remove(meta, config);
    assert.equal(await require('../src/lib/prisma').privateFile.count({ where: { key: meta.key } }), 0);
  }
  console.log(meta.store, 'private write, integrity, ownership, download and delete passed');
}
check().catch(error => {
  console.error(error.message === 'missing' ? 'Private storage is not configured' : 'Private storage check failed');
  process.exitCode = 1;
}).finally(() => {
  if (process.env.FILE_STORAGE === 'postgres') return require('../src/lib/prisma').$disconnect();
});
