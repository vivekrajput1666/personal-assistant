import { spawn } from 'node:child_process';
import { loadConfig } from './config.js';
import { createAgent } from './agent.js';
import { createAppOpener } from './apps.js';
import { createBrowser, goto } from './browser.js';
import { createLlm } from './llm.js';
import { createServer } from './server.js';
import { createTranscriber } from './transcribe.js';
import { createInstagram } from './sites/instagram.js';
import { createWhatsApp } from './sites/whatsapp.js';

const config = loadConfig();
const browser = createBrowser(config);
const openApp = createAppOpener();
const sites = {
  // Your installed app if there is one, otherwise the browser. Returns the app's name.
  openSite: async (url) => {
    const app = await openApp(url);
    if (!app) await goto(await browser.pageFor(url), url);
    return app;
  },
  whatsapp: createWhatsApp(browser),
  instagram: createInstagram(browser),
};
const agent = createAgent({ llm: createLlm(config), sites });
const server = createServer({ agent, transcribe: createTranscriber(config), port: config.port });

/** Shows the control page in Chrome or Edge (voice needs one of them). */
function openUi(url) {
  if (process.platform !== 'win32') return;
  const app = config.channel === 'msedge' ? 'msedge' : 'chrome';
  // Fixed program and a URL we built ourselves; nothing here comes from a command.
  spawn('cmd.exe', ['/c', 'start', '', app, url], { detached: true, stdio: 'ignore' }).unref();
}

try {
  const port = await server.listenLocal();
  const url = `http://127.0.0.1:${port}`;
  console.log(`Assistant ready at ${url}`);
  console.log('Note: WhatsApp and Instagram restrict automation and can ban accounts. Test with spare accounts.');
  if (!config.apiKey) console.log('No GEMINI_API_KEY in .env yet: only simple "open youtube" commands will work.');
  if (!process.argv.includes('--no-open')) openUi(url);
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? `Port ${config.port} is busy. Is the assistant already running?` : error.message);
  process.exitCode = 1;
}

process.on('SIGINT', async () => {
  await browser.close().catch(() => {});
  process.exit(0);
});
