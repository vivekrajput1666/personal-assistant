import { UserError } from './errors.js';

const URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';
const LANGUAGES = new Set(['en-IN', 'hi-IN']);
const WORDS = ['WhatsApp', 'Instagram', 'insta', 'YouTube', 'kholo', 'follow', 'message'];

/** Turns a recording of the user's voice into text with Gemini. */
export function createTranscriber({ apiKey, transcribeModel, voiceWords = [], fetchImpl = fetch }) {
  return async function transcribe({ audio, mime, lang }) {
    if (!apiKey) throw new UserError('No Gemini API key yet, so voice cannot be turned into text.');
    if (typeof audio !== 'string' || !audio || !/^audio\/(webm|ogg|wav|mp4)$/.test(mime)) {
      throw new UserError('I did not get any sound. Please try again.');
    }
    let response;
    try {
      response = await fetchImpl(URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          model: transcribeModel,
          store: false,
          input: [{ type: 'audio', data: audio, mime_type: mime === 'audio/mp4' ? 'audio/m4a' : mime }],
          generation_config: {
            transcription_config: {
              language_codes: [LANGUAGES.has(lang) ? lang : 'en-IN'],
              custom_vocabulary: [...WORDS, ...voiceWords],
            },
          },
        }),
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      throw new UserError("I couldn't reach Gemini to read your voice. Check your internet.");
    }
    if (!response.ok) {
      if (response.status === 429) throw new UserError('Gemini free limit reached for voice. Wait a bit, or type instead.');
      const detail = (await response.json().catch(() => null))?.error?.message ?? '';
      throw new UserError(`Voice error ${response.status}: ${detail.replaceAll(apiKey, '***').slice(0, 300)}`);
    }
    const body = await response.json();
    const text = (body.steps ?? [])
      .filter((s) => s.type === 'model_output')
      .flatMap((s) => s.content ?? [])
      .map((c) => c.text ?? '')
      .join(' ')
      .trim();
    if (!text) throw new UserError('I did not hear any words. Speak a little closer to the mic.');
    return text;
  };
}
