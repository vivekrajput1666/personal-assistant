import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadConfig() {
  const envFile = path.join(ROOT, '.env');
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  return {
    apiKey: (process.env.GEMINI_API_KEY || '').trim(),
    model: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
    transcribeModel: (process.env.GEMINI_TRANSCRIBE_MODEL || 'gemini-transcribe-1').trim(),
    voiceWords: (process.env.VOICE_WORDS || '').split(',').map((w) => w.trim()).filter(Boolean),
    port: Number(process.env.PORT) || 3210,
    channel: (process.env.BROWSER_CHANNEL || 'chrome').trim(),
    profileDir: path.join(ROOT, 'browser-profile'),
  };
}
