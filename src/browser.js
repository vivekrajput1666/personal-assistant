import { chromium } from 'playwright';
import { UserError } from './errors.js';

/** A visible browser with its own saved profile, so logins are needed only once. */
export function createBrowser({ profileDir, channel }) {
  let context = null;

  async function launch() {
    try {
      context = await chromium.launchPersistentContext(profileDir, { channel, headless: false, viewport: null });
    } catch (error) {
      throw new UserError(
        `Could not open ${channel}. Close any other assistant window and try again. (${String(error.message).split('\n')[0]})`,
      );
    }
    context.on('close', () => (context = null));
    return context;
  }

  return {
    /** The tab already on this site, or a new one. */
    async pageFor(url) {
      const ctx = context ?? (await launch());
      const { host } = new URL(url);
      const sameHost = ctx.pages().find((p) => URL.canParse(p.url()) && new URL(p.url()).host === host);
      const page = sameHost ?? ctx.pages().find((p) => p.url() === 'about:blank') ?? (await ctx.newPage());
      await page.bringToFront();
      return page;
    },
    async close() {
      await context?.close();
    },
  };
}

export async function goto(page, url) {
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  } catch (error) {
    throw new UserError(`Could not load ${url}: ${String(error.message).split('\n')[0]}`);
  }
}
