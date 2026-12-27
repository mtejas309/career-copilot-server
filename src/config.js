function settings(env = process.env, local = false) {
  const production = env.NODE_ENV === 'production';
  const proxy = env.TRUSTED_PROXY_IP;
  if (proxy && !require('node:net').isIP(proxy)) throw new Error('Invalid TRUSTED_PROXY_IP');
  const origins = (env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const origin of origins) {
    if (!URL.canParse(origin) || !/^https?:[/][/]/.test(origin) || new URL(origin).origin !== origin) {
      throw new Error('CORS_ORIGINS must contain exact HTTP or HTTPS origins');
    }
  }
  const raw = (local && env.LOCAL_PORT) || env.PORT || '3000';
  if (!/^[1-9][0-9]*$/.test(raw) || Number(raw) > 65535) throw new Error('Invalid port');
  if (env.BIND_LOOPBACK !== undefined && !['true','false'].includes(env.BIND_LOOPBACK)) {
    throw new Error('Invalid BIND_LOOPBACK');
  }
  // Render terminates TLS at its edge. Trust only the immediate hop.
  const renderWeb = production && !local && env.RENDER === 'true' && env.RENDER_SERVICE_TYPE === 'web';
  return { production, proxy: proxy || (renderWeb ? 1 : undefined), origins: origins.join(','), port: Number(raw),
    host: local || env.BIND_LOOPBACK === 'true' ? '127.0.0.1' : undefined };
}

function poolSettings(env = process.env) {
  const raw = env.DB_POOL_MAX ?? '10';
  if (!/^[1-9][0-9]*$/.test(raw) || Number(raw) > 100) throw new Error('Invalid DB_POOL_MAX');
  return { max: Number(raw), connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000 };
}

function validateStartup(env, local) {
  const config = settings(env, local);
  poolSettings(env);
  require('./ai/quota').limit(env);
  if (!URL.canParse(env.DATABASE_URL)) throw new Error('Invalid DATABASE_URL');
  const url = new URL(env.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname ||
      (local && !['localhost','127.0.0.1','[::1]'].includes(url.hostname))) {
    throw new Error('Expected a PostgreSQL URL, on loopback for local mode');
  }
  if (Buffer.byteLength(env.JWT_SECRET || '') < 32) throw new Error('JWT_SECRET needs at least 32 bytes');
  if (config.production && !config.origins) throw new Error('Configure CORS_ORIGINS for production');
  return config;
}

function loadConfig(local) {
  const { parsed } = require('dotenv').config(local
    ? { path: '.env.local', override: true, quiet: true }
    : { quiet: true });
  if (local && (!parsed?.DATABASE_URL || !parsed.JWT_SECRET)) {
    throw new Error('Set DATABASE_URL and JWT_SECRET in .env.local');
  }
  return validateStartup(process.env, local);
}

module.exports = { poolSettings, loadConfig, settings, validateStartup };
