import { execFile, spawn } from 'node:child_process';
import { SITES } from './tools.js';

// The only apps that can be started, by the site they stand in for.
const APPS = { [SITES.whatsapp]: 'WhatsApp', [SITES.instagram]: 'Instagram' };

/** Fixed command: nothing the user or the AI says ever becomes part of it. */
const listStartApps = () =>
  new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', 'Get-StartApps | ConvertTo-Json -Compress'],
      { maxBuffer: 5_000_000, windowsHide: true },
      (error, out) => {
        try {
          resolve(error ? [] : [JSON.parse(out)].flat());
        } catch {
          resolve([]);
        }
      },
    );
  });

const startApp = (id) => spawn('explorer.exe', [`shell:AppsFolder\\${id}`], { detached: true, stdio: 'ignore' }).unref();

/** Opens the installed app for a site. Returns its name, or null to use the browser. */
export function createAppOpener({ list = listStartApps, start = startApp, platform = process.platform } = {}) {
  return async function openApp(url) {
    const name = APPS[url];
    if (!name || platform !== 'win32') return null;
    const app = (await list()).find((a) => a.Name === name);
    if (!app) return null;
    start(app.AppID);
    return name;
  };
}
