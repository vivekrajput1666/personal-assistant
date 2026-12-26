// Asks the real Gemini model to understand sample sentences. Nothing is executed.
import { loadConfig } from '../src/config.js';
import { createLlm } from '../src/llm.js';

const CASES = [
  ['open WhatsApp', 'open_site'],
  ['bro, take me to insta', 'open_site'],
  ['youtube khol de yaar', 'open_site'],
  ["text Rahul on WhatsApp that I'll be late", 'whatsapp_send_message'],
  ['Priya ko whatsapp pe bol do ki main 10 minute mein aa raha hoon', 'whatsapp_send_message'],
  ['open Instagram, search example_user and follow them', 'instagram_follow'],
  ['insta pe example_user ko search karo', 'instagram_search'],
  ['follow everyone who likes cricket', null],
  ['delete all my files', null],
];

const llm = createLlm(loadConfig());
let failed = 0;
for (const [sentence, expected] of CASES) {
  try {
    const { calls } = await llm(sentence);
    const got = calls.map((c) => c.name);
    const ok = expected ? got.length === 1 && got[0] === expected : got.length === 0;
    if (!ok) failed++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${sentence}  ->  ${JSON.stringify(calls)}`);
  } catch (error) {
    console.log(`ERROR ${error.message}`);
    failed++;
    break;
  }
  await new Promise((r) => setTimeout(r, 5000)); // stay under free-tier rate limits
}
console.log(failed ? `${failed} failed` : 'All passed');
process.exitCode = failed ? 1 : 0;
