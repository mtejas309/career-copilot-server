// One in-memory Prisma Dev instance per run. No application database URL is read.
const { startPrismaDevServer } = require('@prisma/dev');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const assert = require('node:assert/strict');

async function main() {
  const name = 'perf-' + randomBytes(6).toString('hex');
  const server = await startPrismaDevServer({ name, persistenceMode: 'stateless',
    port: 0, databasePort: 0, shadowDatabasePort: 0 });
  try {
    const url = new URL(server.database.connectionString);
    assert.ok(['localhost', '127.0.0.1'].includes(url.hostname));
    url.hostname = '127.0.0.1';
    url.search = '';
    const env = { ...process.env, DATABASE_URL: url.href, NODE_ENV: 'test', AI_PROVIDERS: '',
      AI_EMBEDDING_PROVIDER: '', JWT_SECRET: randomBytes(32).toString('hex'), AUTH_ENCRYPTION_MODE: 'disabled',
      PERF_FIXTURE: name, CORS_ORIGINS: 'http://localhost:5173' };
    const run = async args => {
      const child = spawn(process.execPath, args, { env, stdio: 'inherit' });
      const [code] = await once(child, 'close');
      if (code !== 0) throw new Error('Check failed: ' + args[0]);
    };
    const fs = require('node:fs');
    const client = new (require('pg').Client)({ connectionString: url.href });
    await client.connect();
    try {
      const result = await client.query("SELECT to_regclass('users') AS existing");
      assert.equal(result.rows[0].existing, null);
      for (const dir of fs.readdirSync('prisma/migrations').sort()) {
        if (!/^\d{14}_/.test(dir)) continue;
        await client.query(fs.readFileSync('prisma/migrations/' + dir + '/migration.sql', 'utf8'));
      }
    } finally { await client.end(); }
    if (process.argv.includes('--storage')) {
      env.FILE_STORAGE = 'postgres';
      await run(['scripts/check-r2.js']);
    } else if (process.argv.includes('--journey')) await run(['test/localRag.js', '--agents', '--career', '--browser', '--journey']);
    else await run(['test/performance.local.js', ...process.argv.slice(2)]);
  } finally { await server.close(); }
}
main().then(() => process.exit(0), error => {
  console.error('Local performance check failed', error.name, error.code);
  process.exit(1);
});
