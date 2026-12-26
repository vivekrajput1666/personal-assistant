import { DECLARATIONS } from './tools.js';
import { UserError } from './errors.js';

const URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';

export const SYSTEM = `You turn one command from the user (English, Hindi or Hinglish) into a tool call for a PC assistant.
Rules:
- Call at most ONE tool.
- "open X, search NAME and follow them" is a single instagram_follow call.
- "take me to insta", "insta kholo" mean open_site instagram.
- For a message, send only what the user wants said, not the words "tell him that". Keep their language; do not translate.
- Never invent a contact, username or message. If something is missing, ask a short question instead of calling a tool.
- Refuse requests to message or follow many people, or to repeat an action.
- If no tool fits, say briefly what you can do: open sites, send a WhatsApp message, search or follow on Instagram.`;

/** Only the user's own words are sent to the model; web page and chat content never is. */
export function createLlm({ apiKey, model, fetchImpl = fetch }) {
  return async function understand(command) {
    if (!apiKey) {
      throw new UserError('No Gemini API key yet. Put it in the .env file (GEMINI_API_KEY=...) and restart.');
    }
    let response;
    try {
      response = await fetchImpl(URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify({
          model,
          store: false,
          system_instruction: SYSTEM,
          input: command,
          tools: DECLARATIONS,
        }),
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new UserError("I couldn't reach Gemini. Check your internet connection.");
    }
    if (!response.ok) {
      const detail = (await response.json().catch(() => null))?.error?.message ?? '';
      if (response.status === 429) throw new UserError('Gemini free limit reached. Wait a bit, or change GEMINI_MODEL in .env.');
      throw new UserError(`Gemini error ${response.status}: ${detail.replaceAll(apiKey, '***').slice(0, 300)}`);
    }
    const { steps = [] } = await response.json();
    return {
      calls: steps.filter((s) => s.type === 'function_call').map((s) => ({ name: s.name, args: s.arguments })),
      text: steps
        .filter((s) => s.type === 'model_output')
        .flatMap((s) => s.content ?? [])
        .map((c) => c.text ?? '')
        .join('')
        .trim(),
    };
  };
}
