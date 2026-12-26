import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { ROOT } from './config.js';
import { UserError } from './errors.js';

const FILES = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };

/** Local web page + API. Refuses anything that did not come from its own page. */
export function createServer({ agent, transcribe, port }) {
  const token = crypto.randomBytes(24).toString('hex');

  const server = http.createServer(async (req, res) => {
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, {
        'content-type': `${type}; charset=utf-8`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
        'referrer-policy': 'no-referrer',
        'content-security-policy': "default-src 'self'; frame-ancestors 'none'",
        'cross-origin-resource-policy': 'same-origin',
      });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };

    // A wrong Host header means another domain was pointed at 127.0.0.1 (DNS rebinding).
    const actualPort = server.address().port;
    const hosts = [`127.0.0.1:${actualPort}`, `localhost:${actualPort}`];
    if (!hosts.includes(req.headers.host)) return send(403, { error: 'Forbidden' });

    if (req.method === 'GET' && Object.hasOwn(FILES, req.url)) {
      const [file, type] = FILES[req.url];
      const content = fs.readFileSync(path.join(ROOT, 'public', file), 'utf8');
      return send(200, content.replace('__TOKEN__', token), type);
    }

    if (req.method !== 'POST' || !['/api/command', '/api/answer', '/api/transcribe'].includes(req.url)) return send(404, { error: 'Not found' });

    const sameOrigin = req.headers.origin === `http://${req.headers.host}`;
    const json = String(req.headers['content-type']).startsWith('application/json');
    if (!sameOrigin || !json || req.headers['x-token'] !== token) return send(403, { error: 'Forbidden' });

    // Recordings are much bigger than typed commands.
    const limit = req.url === '/api/transcribe' ? 8_000_000 : 10_000;
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > limit) return send(413, { error: 'Too large' });
    }
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return send(400, { error: 'Bad JSON' });
    }
    if (req.url === '/api/transcribe') {
      try {
        return send(200, { kind: 'transcript', text: await transcribe(body ?? {}) });
      } catch (error) {
        if (!(error instanceof UserError)) console.error(error);
        return send(200, { kind: 'error', text: error instanceof UserError ? error.message : 'Voice failed. Please try again.' });
      }
    }
    const result = req.url === '/api/command' ? await agent.handle(String(body?.text ?? '')) : await agent.answer(body ?? {});
    // Shown in the black window so problems can be looked up afterwards.
    if (result.kind === 'error') console.log(`[${new Date().toLocaleTimeString()}] ${result.text}`);
    else console.log(`[${new Date().toLocaleTimeString()}] reply: ${result.kind}${result.options ? ` (${result.options.length} options)` : ''}`);
    send(200, result);
  });

  server.listenLocal = () =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => resolve(server.address().port));
    });
  return server;
}
