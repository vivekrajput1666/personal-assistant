# My PC voice assistant

Type or speak in English or Hinglish; it does the task in a browser on your PC.

> **Warning:** WhatsApp and Instagram restrict automation and can ban accounts. Use spare accounts while testing.

## Setup (once)

1. Install [Node.js](https://nodejs.org) 22 or newer and Google Chrome.
2. Double-click `start.bat`. The first run installs what it needs.
3. Get a free key at <https://aistudio.google.com/apikey>, paste it into `.env` after `GEMINI_API_KEY=`, and restart.
4. The first time you use WhatsApp or Instagram, log in in the browser window the assistant opens. The login is saved in `browser-profile/`.

## Use

Double-click `start.bat`, then type, or press 🎤, speak, and press ⏹ when done. Check the text and press Enter. Put often-used names in `VOICE_WORDS` in `.env` so they are spelled right. Examples:

- `open WhatsApp` / `bro, take me to insta`
- `text Rahul on WhatsApp that I'll be late`
- `open Instagram, search <username> and follow them`

Close the black window to stop.

`open WhatsApp` and `open Instagram` start your installed apps if you have them. Sending messages, searching and following happen in the assistant's own browser window, because it cannot safely control the apps, so log in there too the first time.

## Safety

- Nothing is sent or followed until you say yes, after seeing the exact name and message.
- If several people match, you choose.
- One action at a time; no bulk messaging or follow loops.
- It stops at login screens, CAPTCHAs and security checks.
- The AI has four tools only (open site, send WhatsApp message, Instagram search, Instagram follow). It cannot run commands or code.
- Web page and chat text is never sent to the AI.
- The page works only on this PC (`127.0.0.1`).

Your typed commands go to Gemini (on the free tier, Google may use them to improve its products). Voice recordings are sent to Gemini to be written down.

Never share `.env` or `browser-profile/`.

## Settings (`.env`)

`GEMINI_MODEL` (default `gemini-3.5-flash-lite`), `PORT` (3210), `BROWSER_CHANNEL` (`chrome` or `msedge`).

## Tests

```
npm test        # fake pages and mocks; touches no real account
npm run test:ai # checks the real AI understands sample sentences; executes nothing
```

If WhatsApp or Instagram change their page layout, the steps in `src/sites/` may need updating.
