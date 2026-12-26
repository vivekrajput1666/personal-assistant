import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer } from '../src/server.js';

const seen = [];
const server = createServer({ agent: { handle: async (t) => (seen.push(t), { kind: 'info', text: 'ok' }), answer: async () => ({}) }, port: 0, transcribe: async ({ audio }) => `heard ${audio.length}` });
let port, host, token;

const request = (method, path, headers = {}, body) =>
  new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: { host, ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, data, headers: res.headers }));
    });
    req.on('error', reject);
    req.end(body);
  });

const good = () => ({ origin: `http://${host}`, 'content-type': 'application/json', 'x-token': token });

before(async () => {
  port = await server.listenLocal();
  host = `127.0.0.1:${port}`;
  token = (await request('GET', '/')).data.match(/name="token" content="([0-9a-f]+)"/)[1];
});
after(() => server.close());

test('listens on 127.0.0.1 only', () => assert.equal(server.address().address, '127.0.0.1'));

test('its own page can send commands', async () => {
  const res = await request('POST', '/api/command', good(), '{"text":"hello"}');
  assert.equal(res.status, 200);
  assert.deepEqual(seen, ['hello']);
});

test('requests from other websites are rejected', async () => {
  const attempts = [
    { ...good(), origin: 'https://evil.example' },
    { ...good(), origin: undefined },
    { ...good(), 'x-token': 'guess' },
    { ...good(), 'content-type': 'text/plain' },
    { ...good(), host: `evil.example:${port}`, origin: `http://evil.example:${port}` },
  ];
  for (const headers of attempts) {
    const clean = Object.fromEntries(Object.entries(headers).filter(([, v]) => v !== undefined));
    assert.equal((await request('POST', '/api/command', clean, '{"text":"bad"}')).status, 403);
  }
  assert.equal((await request('GET', '/', { host: 'evil.example' })).status, 403);
  assert.deepEqual(seen, ['hello']);
});

test('recordings are transcribed, and only for its own page', async () => {
  const body = JSON.stringify({ audio: 'a'.repeat(50_000), mime: 'audio/webm' });
  const ok = await request('POST', '/api/transcribe', good(), body);
  assert.deepEqual(JSON.parse(ok.data), { kind: 'transcript', text: 'heard 50000' });
  const bad = await request('POST', '/api/transcribe', { ...good(), origin: 'https://evil.example' }, body);
  assert.equal(bad.status, 403);
});

test('page cannot be framed and no other files are served', async () => {
  assert.equal((await request('GET', '/')).headers['x-frame-options'], 'DENY');
  for (const path of ['/.env', '/../.env', '/src/config.js']) assert.equal((await request('GET', path)).status, 404);
});
