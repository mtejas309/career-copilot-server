const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const files = require('../src/storage/files');

const env = { R2_BUCKET: 'fixture-only', CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
  R2_ACCESS_KEY_ID: randomUUID(), R2_SECRET_ACCESS_KEY: randomUUID() };

test('R2 configuration fails closed for partial credentials and production local mode', () => {
  assert.equal(files.configure({}), null);
  assert.throws(() => files.configure({ NODE_ENV: 'production' }));
  assert.throws(() => files.configure({ R2_BUCKET: 'private' }));
  assert.throws(() => files.configure({ ...env, R2_BUCKET: '../bucket' }));
});

test('R2 isolated keys, signed downloads, integrity and idempotent delete commands', async t => {
  const config = files.configure(env);
  t.after(() => config.client.destroy());
  const bytes = Buffer.from('Synthetic fixture');
  const meta = files.metadata(7, 'document', 'Private Name.txt', bytes, config);
  assert.match(meta.key, /^7\/document\/[a-f0-9-]+\.txt$/);
  assert.notEqual(meta.key, files.metadata(7, 'document', meta.name, bytes, config).key);
  const commands = [];
  let fetched = bytes;
  t.mock.method(config.client, 'send', async command => {
    commands.push(command.constructor.name);
    assert.equal(command.input.Bucket, env.R2_BUCKET);
    assert.equal(command.input.Key, meta.key);
    return { Body: { transformToByteArray: async () => fetched } };
  });
  await files.put(meta, bytes, config);
  assert.deepEqual(await files.read(meta, config), bytes);
  fetched = Buffer.from('tampered');
  await assert.rejects(files.read(meta, config), { status: 503 });
  await assert.rejects(files.download(meta, 8, 'document', config), { status: 404 });
  await assert.rejects(files.download(meta, 7, 'resume', config), { status: 404 });
  await assert.rejects(files.remove({ ...meta, bucket: 'another' }, config), { status: 503 });
  await assert.rejects(files.remove({ ...meta, key: '../file', store: 'local' }, config));
  const link = new URL((await files.download(meta, 7, 'document', config)).url);
  assert.equal(link.hostname, env.CLOUDFLARE_ACCOUNT_ID + '.r2.cloudflarestorage.com');
  assert.equal(link.searchParams.get('X-Amz-Expires'), '60');
  assert.ok(link.searchParams.has('X-Amz-Signature'));
  await files.remove(meta, config);
  assert.deepEqual(commands, ['PutObjectCommand','GetObjectCommand','GetObjectCommand','DeleteObjectCommand']);
});
