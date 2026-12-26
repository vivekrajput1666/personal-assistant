const $ = (id) => document.getElementById(id);
const token = document.querySelector('meta[name="token"]').content;
const log = $('log');
const status = $('status');
let busy = false;
let asking = false; // a Yes/No or "which one?" question is waiting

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
  asking = reply.kind === 'confirm' || reply.kind === 'choose';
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

// Voice: records until YOU press the mic again, then Gemini writes it down.
const MAX_SECONDS = 60;
let recorder = null;
let opening = false;

const toBase64 = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

async function transcribe(blob) {
  status.textContent = 'Writing down what you said…';
  $('mic').disabled = true;
  try {
    const res = await fetch('/api/transcribe', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-token': token },
      body: JSON.stringify({ audio: await toBase64(blob), mime: blob.type.split(';')[0], lang: $('lang').value }),
    });
    if (res.status === 403) throw new Error('The assistant was restarted. Reload this page.');
    const reply = await res.json();
    if (reply.kind !== 'transcript') return add(reply.text || 'Voice failed. Please try again.', 'error');
    $('text').value = reply.text;
    // A spoken answer to a waiting question needs no extra Enter. Only a bare answer counts.
    const answer = reply.text.toLowerCase().replace(/[.!?,।]+/g, ' ').replace(/\s+/g, ' ').trim();
    const bare = /^(yes|yeah|yep|haan|han|ha|haan ji|yes send it|yes send|no|nope|nahi|nahin|cancel|हाँ|हां|नहीं|[1-9])$/.test(answer);
    if ($('auto').checked || (asking && bare)) submit(reply.text);
    else {
      $('text').focus();
      status.textContent = 'Check the text, fix any spelling, then press Enter.';
    }
  } catch (error) {
    add(error.message === 'Failed to fetch' ? 'The assistant is not running.' : error.message, 'error');
  } finally {
    $('mic').disabled = false;
    if (status.textContent.startsWith('Writing')) status.textContent = '';
  }
}

async function record() {
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (error) {
    add(error.name === 'NotAllowedError' ? 'Allow the microphone for this page, then try again.' : 'No microphone found.', 'error');
    return;
  }
  const chunks = [];
  const current = new MediaRecorder(stream);
  const timer = setTimeout(() => current.state === 'recording' && current.stop(), MAX_SECONDS * 1000);
  current.ondataavailable = (event) => chunks.push(event.data);
  current.onstop = () => {
    clearTimeout(timer);
    stream.getTracks().forEach((track) => track.stop());
    recorder = null;
    $('mic').classList.remove('on');
    $('mic').textContent = '🎤';
    transcribe(new Blob(chunks, { type: current.mimeType }));
  };
  current.start();
  recorder = current;
  $('mic').classList.add('on');
  $('mic').textContent = '⏹';
  status.textContent = 'Listening… speak, then press ⏹ when you are done.';
}

if (!navigator.mediaDevices || !window.MediaRecorder) {
  $('mic').disabled = true;
  status.textContent = 'This browser cannot record. Use Chrome or Edge.';
} else {
  $('mic').onclick = async () => {
    if (recorder) return recorder.stop();
    if (opening) return;
    opening = true;
    await record();
    opening = false;
  };
}
