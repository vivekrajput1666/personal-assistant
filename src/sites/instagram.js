import { goto } from '../browser.js';
import { BlockerError, UserError } from '../errors.js';

const HOME = 'https://www.instagram.com/';
const USERNAME = /^\/([A-Za-z0-9._]{1,30})\/$/;
const NOT_PROFILES = new Set(['explore', 'reels', 'direct', 'accounts', 'p', 'stories', 'reel', 'about', 'legal']);

export async function checkBlockers(page) {
  const url = new URL(page.url());
  if (/^\/(challenge|accounts\/suspended|auth_platform)/.test(url.pathname)) {
    throw new BlockerError('Instagram is showing a security check. Please handle it yourself in the browser window.');
  }
  if (url.pathname.startsWith('/accounts/login') || (await page.locator('input[type="password"]').count())) {
    throw new BlockerError('Instagram needs you to log in. Log in in the browser window, then ask me again.');
  }
  const warning = page
    .locator('iframe[src*="captcha" i], iframe[title*="captcha" i]')
    .or(page.getByText(/confirm (it's|it’s) you|suspicious (login|activity)|try again later|we restrict certain activity|action blocked/i));
  if (await warning.first().isVisible()) {
    throw new BlockerError('Instagram is showing a security check or a limit warning. I stopped. Please look at the browser window.');
  }
}

export function createInstagram(browser, { timeout = 30_000, settle = 3000 } = {}) {
  async function open(url) {
    const page = await browser.pageFor(HOME);
    await goto(page, url);
    await page.waitForTimeout(settle);
    await checkBlockers(page);
    return page;
  }

  const profileLinks = (page) =>
    page.locator('a[href]').evaluateAll((links) =>
      links.filter((a) => a.getClientRects().length).map((a) => ({ href: a.getAttribute('href'), text: a.innerText })),
    );

  return {
    async search(query) {
      const page = await open(HOME);
      const input = page.getByRole('textbox', { name: /search/i }).or(page.getByPlaceholder(/search/i)).first();
      if (!(await input.isVisible())) {
        const button = page.getByRole('link', { name: /^search/i }).or(page.locator('svg[aria-label="Search"]')).first();
        try {
          await button.click({ timeout });
          await input.waitFor({ timeout });
        } catch {
          await checkBlockers(page);
          throw new UserError('I could not find Instagram search. A popup may be in the way; check the browser window.');
        }
      }
      // Links that were on screen before typing are menus and feed, not results.
      const before = new Set((await profileLinks(page)).map((l) => l.href));
      await input.fill(query);
      await page.waitForTimeout(settle);
      await checkBlockers(page);

      const accounts = new Map();
      for (const { href, text } of await profileLinks(page)) {
        const username = href?.match(USERNAME)?.[1];
        if (!username || NOT_PROFILES.has(username) || before.has(href) || accounts.has(username)) continue;
        const details = text.split('\n').map((l) => l.trim()).filter((l) => l && l !== username);
        accounts.set(username, { username, label: details.length ? `@${username} - ${details.join(' · ')}` : `@${username}` });
      }
      const exact = query.toLowerCase();
      return [...accounts.values()]
        .sort((a, b) => (b.username.toLowerCase() === exact) - (a.username.toLowerCase() === exact))
        .slice(0, 8);
    },

    async openProfile(username) {
      await open(`${HOME}${username}/`);
    },

    async follow(username) {
      const page = await open(`${HOME}${username}/`);
      if (new URL(page.url()).pathname.toLowerCase() !== `/${username.toLowerCase()}/`) {
        throw new UserError(`Instagram did not open @${username}'s profile, so I did not follow anyone.`);
      }
      // Only the profile header: suggested accounts have their own Follow buttons.
      const header = page.locator('main header').first();
      const follow = header.getByRole('button', { name: /^follow( back)?$/i });
      const following = header.getByRole('button', { name: /^following/i });
      const requested = header.getByRole('button', { name: /^requested/i });
      try {
        await follow.or(following).or(requested).first().waitFor({ timeout });
      } catch {
        await checkBlockers(page);
        throw new UserError(`I could not find the Follow button for @${username}. Nothing was followed.`);
      }
      if (!(await follow.count())) return 'already';
      await follow.first().click();
      try {
        await following.or(requested).first().waitFor({ timeout: Math.min(timeout, 15_000) });
      } catch {
        await checkBlockers(page);
        throw new UserError(`I clicked Follow once, but Instagram did not confirm it. Please check @${username}.`);
      }
      await checkBlockers(page);
      return (await requested.count()) ? 'requested' : 'followed';
    },
  };
}
