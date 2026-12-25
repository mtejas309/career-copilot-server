require('dotenv').config({ quiet: true });
const { randomUUID } = require('node:crypto');
const files = require('../src/storage/files');

async function check() {
  const config = files.configure();
  if (!config) throw new Error('missing');
  const bytes = Buffer.from(randomUUID());
  const meta = files.metadata(0, 'document', 'storage-check.txt', bytes, config);
  try {
    await files.put(meta, bytes, config);
    await files.read(meta, config);
    const { url } = await files.download(meta, 0, 'document', config);
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!response.ok || !bytes.equals(Buffer.from(await response.arrayBuffer()))) throw new Error('download');
  } finally {
    await files.remove(meta, config);
    config.client.destroy();
  }
  console.log('Private R2 write, integrity check, signed download and delete passed');
}
check().catch(error => {
  console.error(error.message === 'missing' ? 'R2 is not configured' : 'R2 storage check failed');
  process.exitCode = 1;
});
