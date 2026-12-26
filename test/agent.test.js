import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAgent } from '../src/agent.js';
import { createAppOpener } from '../src/apps.js';
import { createTranscriber } from '../src/transcribe.js';
import { createLlm } from '../src/llm.js';
import { resolveSite, validateCall } from '../src/tools.js';
import { BlockerError } from '../src/errors.js';

// Everything is mocked: these tests cannot reach a real person.
function setup({ calls = [], contacts = [], accounts = [], text = '' } = {}) {
  const log = [];
  const sites = {
    openSite: async (url) => log.push(['open', url]),
    whatsapp: {
      findContacts: async () => contacts,
      send: async (target, message) => log.push(['send', target.label, message]),
    },
    instagram: {
      search: async () => accounts,
      openProfile: async (u) => log.push(['profile', u]),
      follow: async (u) => (log.push(['follow', u]), 'followed'),
    },
  };
  let llmCalls = 0;
  const llm = async () => (llmCalls++, { calls, text });
  return { agent: createAgent({ llm, sites }), log, llmCalls: () => llmCalls };
}

const message = { name: 'whatsapp_send_message', args: { contact: 'Rahul', message: "I'll be late" } };
const follow = { name: 'instagram_follow', args: { query: 'test_user' } };
const person = (label) => ({ label, title: label });
const account = (username) => ({ username, label: `@${username}` });

test('"open youtube" and "insta kholo" need no AI', async () => {
  const { agent, log, llmCalls } = setup();
  await agent.handle('open youtube');
  await agent.handle('Insta kholo!');
  assert.deepEqual(log, [['open', 'https://www.youtube.com/'], ['open', 'https://www.instagram.com/']]);
  assert.equal(llmCalls(), 0);
});

test('a sentence goes to the AI and its tool call is run', async () => {
  const { agent, log } = setup({ calls: [{ name: 'open_site', args: { site: 'instagram' } }] });
  await agent.handle('bro, take me to insta');
  assert.deepEqual(log, [['open', 'https://www.instagram.com/']]);
});

test('message: shows exact name and text, sends only after yes', async () => {
  const { agent, log } = setup({ calls: [message], contacts: [person('Rahul Sharma')] });
  const reply = await agent.handle("text Rahul that I'll be late");
  assert.equal(reply.kind, 'confirm');
  assert.match(reply.text, /Rahul Sharma/);
  assert.match(reply.text, /I'll be late/);
  assert.equal(log.length, 0);
  await agent.handle('haan');
  assert.deepEqual(log, [['send', 'Rahul Sharma', "I'll be late"]]);
});

for (const answer of ['no', 'No.', 'nahi', 'cancel', 'maybe later', 'yes but change it']) {
  test(`message: "${answer}" sends nothing, even if "yes" follows`, async () => {
    const { agent, log } = setup({ calls: [message], contacts: [person('Rahul')] });
    await agent.handle('text Rahul');
    if (['maybe later', 'yes but change it'].includes(answer)) {
      // Treated as a new command: the old question is dropped and a new one asked.
      const next = await agent.handle(answer);
      assert.match(next.text, /Previous action cancelled/);
    } else {
      await agent.handle(answer);
      await agent.handle('yes');
    }
    assert.equal(log.length, 0);
  });
}

test('No button does nothing; a stale or repeated Yes button does nothing', async () => {
  const { agent, log } = setup({ calls: [message], contacts: [person('Rahul')] });
  const first = await agent.handle('text Rahul');
  await agent.answer({ id: first.id, action: 'no' });
  await agent.answer({ id: first.id, action: 'yes' });
  assert.equal(log.length, 0);

  const second = await agent.handle('text Rahul');
  await agent.answer({ id: first.id, action: 'yes' });
  assert.equal(log.length, 0);
  await agent.answer({ id: second.id, action: 'yes' });
  await agent.answer({ id: second.id, action: 'yes' });
  assert.equal(log.length, 1);
});

test('several contacts: user chooses, then still has to confirm', async () => {
  const { agent, log } = setup({ calls: [message], contacts: [person('Rahul Office'), person('Rahul Gym')] });
  const choose = await agent.handle('text Rahul');
  assert.equal(choose.kind, 'choose');
  assert.deepEqual(choose.options, ['Rahul Office', 'Rahul Gym']);
  assert.equal((await agent.handle('yes')).kind, 'choose'); // "yes" must not pick anyone
  assert.equal(log.length, 0);
});

test('several contacts: picking by number leads to confirmation for that one', async () => {
  const { agent, log } = setup({ calls: [message], contacts: [person('Rahul Office'), person('Rahul Gym')] });
  const choose = await agent.handle('text Rahul');
  const confirm = await agent.answer({ id: choose.id, action: 'pick', index: 1 });
  assert.equal(confirm.kind, 'confirm');
  assert.match(confirm.text, /Rahul Gym/);
  assert.equal(log.length, 0);
  await agent.handle('yes');
  assert.deepEqual(log, [['send', 'Rahul Gym', "I'll be late"]]);
});

test('several accounts: choose, then "no" follows nobody', async () => {
  const { agent, log } = setup({ calls: [follow], accounts: [account('test_user'), account('test_user2')] });
  assert.equal((await agent.handle('follow test_user')).kind, 'choose');
  const confirm = await agent.handle('2');
  assert.match(confirm.text, /@test_user2/);
  await agent.handle('no');
  assert.equal(log.length, 0);
});

test('follow: one confirmation follows exactly one account once', async () => {
  const { agent, log } = setup({ calls: [{ name: 'open_site', args: { site: 'instagram' } }, follow], accounts: [account('test_user')] });
  const reply = await agent.handle('open instagram, search test_user and follow them');
  assert.equal(reply.kind, 'confirm');
  await agent.handle('yes');
  await agent.handle('yes');
  assert.deepEqual(log, [['follow', 'test_user']]);
});

test('bulk requests and unknown tools are refused', async () => {
  const bulk = setup({ calls: [message, message], contacts: [person('Rahul')] });
  assert.match((await bulk.agent.handle('text Rahul and Priya')).text, /one action at a time/i);
  const shell = setup({ calls: [{ name: 'run_shell', args: { cmd: 'del *' } }] });
  assert.match((await shell.agent.handle('delete everything')).text, /not allowed/);
  assert.equal(bulk.log.length + shell.log.length, 0);
});

test('a login screen stops the action with a clear message', async () => {
  const agent = createAgent({
    llm: async () => ({ calls: [follow], text: '' }),
    sites: { instagram: { search: async () => { throw new BlockerError('Please log in.'); } } },
  });
  assert.deepEqual(await agent.handle('follow test_user'), { kind: 'error', text: 'Please log in.' });
});

test('only public https sites can be opened; arguments are validated', () => {
  assert.equal(resolveSite('example.com'), 'https://example.com/');
  for (const bad of ['file:///c:/x', 'javascript:alert(1)', 'http://example.com', '127.0.0.1', 'localhost', 'a.com/path', 'router.local', 'constructor']) {
    assert.throws(() => resolveSite(bad), bad);
  }
  assert.throws(() => validateCall('whatsapp_send_message', { contact: 'A, B', message: 'hi' }));
  assert.throws(() => validateCall('whatsapp_send_message', { contact: 'A' }));
  assert.deepEqual(validateCall('instagram_follow', { query: '@abc', extra: 1 }), { query: 'abc' });
});

test('Gemini request and response format', async () => {
  let sent;
  const llm = createLlm({
    apiKey: 'test-key',
    model: 'test-model',
    fetchImpl: async (url, options) => {
      sent = { url, ...options, body: JSON.parse(options.body) };
      return Response.json({ steps: [{ type: 'thought' }, { type: 'function_call', name: 'open_site', arguments: { site: 'x' }, id: '1' }] });
    },
  });
  assert.deepEqual(await llm('open x'), { calls: [{ name: 'open_site', args: { site: 'x' } }], text: '' });
  assert.equal(sent.headers['x-goog-api-key'], 'test-key');
  assert.ok(!sent.url.includes('test-key'));
  assert.equal(sent.body.store, false);
  assert.deepEqual(sent.body.tools.map((t) => t.name), ['open_site', 'whatsapp_send_message', 'instagram_search', 'instagram_follow']);
});

test('API errors never echo the key', async () => {
  const llm = createLlm({
    apiKey: 'secret-key',
    model: 'm',
    fetchImpl: async () => Response.json({ error: { message: 'bad key secret-key' } }, { status: 400 }),
  });
  await assert.rejects(llm('hi'), (error) => !error.message.includes('secret-key'));
});

test('voice: sends the recording to Gemini and returns the words', async () => {
  let sent;
  const transcribe = createTranscriber({
    apiKey: 'k', transcribeModel: 'm', voiceWords: ['Rahul'],
    fetchImpl: async (url, options) => {
      sent = JSON.parse(options.body);
      return Response.json({ steps: [{ type: 'model_output', content: [{ type: 'text', text: 'insta kholo' }] }] });
    },
  });
  assert.equal(await transcribe({ audio: 'AAAA', mime: 'audio/webm', lang: 'en-IN' }), 'insta kholo');
  assert.equal(sent.store, false);
  assert.ok(sent.generation_config.transcription_config.custom_vocabulary.includes('Rahul'));
  await assert.rejects(transcribe({ audio: '', mime: 'audio/webm' }));
  await assert.rejects(transcribe({ audio: 'AAAA', mime: 'text/html' }));
});

test('open: uses the installed app, only for WhatsApp and Instagram', async () => {
  const started = [];
  const openApp = createAppOpener({
    platform: 'win32',
    list: async () => [{ Name: 'WhatsApp', AppID: 'wa!App' }, { Name: 'Notepad', AppID: 'n!App' }],
    start: (id) => started.push(id),
  });
  assert.equal(await openApp('https://web.whatsapp.com/'), 'WhatsApp');
  assert.equal(await openApp('https://www.instagram.com/'), null); // not installed: browser
  assert.equal(await openApp('https://notepad.com/'), null);
  assert.deepEqual(started, ['wa!App']);
});
