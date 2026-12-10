/**
 * Standalone Node HTTP Backend for LiteSpend (connects directly to NeonDB)
 * Run locally with: `npm run api` (reads .env for NEON_DATABASE_URL & AUTH_SECRET)
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

// Load .env if present
const envPath = path.resolve(process.cwd(), '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx > 0) {
      const key = trimmed.slice(0, eqIdx).trim();
      const val = trimmed.slice(eqIdx + 1).trim();
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

const PORT = Number(process.env.PORT ?? 8787);

async function dispatch(req, res) {
  const url = new URL(req.url ?? '/', `http://localhost:${PORT}`);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const bodyBuf = Buffer.concat(chunks);

  const webReq = new Request(url.toString(), {
    method: req.method,
    headers: req.headers,
    body: req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS' ? undefined : bodyBuf,
  });

  let mod;
  if (url.pathname === '/api/health') mod = await import('./api/health.ts');
  else if (url.pathname === '/api/auth/email') mod = await import('./api/auth/email.ts');
  else if (url.pathname === '/api/auth/google') mod = await import('./api/auth/google.ts');
  else if (url.pathname === '/api/auth/profile') mod = await import('./api/auth/profile.ts');
  else if (url.pathname === '/api/sync') mod = await import('./api/sync.ts');
  else if (url.pathname === '/api/voice-parse') mod = await import('./api/voice-parse.ts');

  if (!mod) {
    res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ error: 'Not found' }));
    return;
  }

  const handler = mod[req.method ?? 'GET'];
  if (!handler) {
    res.writeHead(405, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ error: 'Method not allowed' }));
    return;
  }

  const webRes = await handler(webReq);
  const headersObj = {};
  webRes.headers.forEach((v, k) => {
    headersObj[k] = v;
  });
  res.writeHead(webRes.status, headersObj);
  res.end(Buffer.from(await webRes.arrayBuffer()));
}

http
  .createServer((req, res) => {
    dispatch(req, res).catch((err) => {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ error: err?.message ?? 'Server error' }));
    });
  })
  .listen(PORT, () => {
    console.log(`LiteSpend NeonDB API listening on http://localhost:${PORT}`);
  });
