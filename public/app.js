const $ = (id) => document.getElementById(id);
const token = document.querySelector('meta[name="token"]').content;
const log = $('log');
const status = $('status');
let busy = false;

// textContent only: names and usernames from websites are never treated as HTML.
function add(text, kind) {
  const div = document.createElement('div');
  div.className = `msg ${kind}`;
  div.textContent = text;
  log.append(div);
  log.scrollTop = log.scrollHeight;
  return div;
}

async function call(path, body) {
  if (busy) return;
  busy = true;
  $('send').disabled = true;
  status.textContent = 'Working…';
  log.querySelectorAll('.buttons button').forEach((b) => (b.disabled = true));
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-token': token },
      body: JSON.stringify(body),
    });
    if (res.status === 403) throw new Error('The assistant was restarted. Reload this page.');
    show(await res.json());
  } catch (error) {
    add(error.message === 'Failed to fetch' ? 'The assistant is not running.' : error.message, 'error');
  } finally {
    busy = false;
    $('send').disabled = false;
    status.textContent = '';
    log.scrollTop = log.scrollHeight;
  }
}

function show(reply) {
  const div = add(reply.text, reply.kind);
  const choices =
    reply.kind === 'confirm' ? [['Yes', 'yes'], ['No', 'no']]
    : reply.kind === 'choose' ? [...reply.options.map((label, i) => [`${i + 1}. ${label}`, 'pick', i]), ['Cancel', 'no']]
    : null;
  if (!choices) return;
  const row = document.createElement('div');
  row.className = 'buttons';
  for (const [label, action, index] of choices) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.onclick = () => call('/api/answer', { id: reply.id, action, index });
    row.append(button);
  }
  div.append(row);
}

function submit(text) {
  if (!text.trim() || busy) return;
  add(text, 'me');
  $('text').value = '';
  call('/api/command', { text });
}

$('form').addEventListener('submit', (event) => {
  event.preventDefault();
  submit($('text').value);
});

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (!Recognition) {
  $('mic').disabled = true;
  status.textContent = 'Voice needs Chrome or Edge.';
} else {
  let listening = null;
  $('mic').onclick = () => {
    if (listening) return listening.stop();
    const recognition = new Recognition();
    recognition.lang = $('lang').value;
    recognition.interimResults = true;
    recognition.onresult = (event) => {
      const results = [...event.results];
      $('text').value = results.map((r) => r[0].transcript).join('');
      if (results.at(-1).isFinal) submit($('text').value);
    };
    recognition.onerror = (event) => {
      add(event.error === 'not-allowed' ? 'Allow the microphone for this page, then try again.' : `Mic error: ${event.error}`, 'error');
    };
    recognition.onend = () => {
      listening = null;
      $('mic').classList.remove('on');
      if (!busy) status.textContent = '';
    };
    recognition.start();
    listening = recognition;
    $('mic').classList.add('on');
    status.textContent = 'Listening…';
  };
}
