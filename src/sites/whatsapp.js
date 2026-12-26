import { goto } from '../browser.js';
import { BlockerError, UserError } from '../errors.js';

const HOME = 'https://web.whatsapp.com/';
const fold = (s) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** For fixing a changed layout: field attributes only, never chat text or typed values. */
async function describeInputs(page) {
  const fields = await page.locator('input, textarea, [contenteditable], [role="textbox"], [role="dialog"], button[aria-label*="search" i]').evaluateAll((all) =>
    all.slice(0, 20).map((e) =>
      [e.tagName.toLowerCase(), ...['type', 'role', 'aria-label', 'placeholder', 'data-tab', 'title']
        .filter((a) => e.hasAttribute(a))
        .map((a) => `${a}="${e.getAttribute(a)}"`), e.getClientRects().length ? 'visible' : 'hidden'].join(' '),
    ),
  );
  console.log('WhatsApp search box not usable. Fields on the page:\n  ' + (fields.join('\n  ') || '(none)'));
}

export function createWhatsApp(browser, { timeout = 60_000, settle = 2000 } = {}) {
  async function ready() {
    const page = await browser.pageFor(HOME);
    if (!page.url().startsWith(HOME)) await goto(page, HOME);
    const chats = page.locator('#pane-side');
    const login = page
      .locator('canvas[aria-label*="Scan" i], [data-ref] canvas')
      .or(page.getByText(/scan to log in|log in with phone number|steps to log in|link with phone number/i));
    try {
      await chats.or(login).first().waitFor({ timeout });
    } catch {
      throw new BlockerError('WhatsApp Web did not finish loading. Check the browser window, then try again.');
    }
    if (!(await chats.isVisible())) {
      throw new BlockerError('WhatsApp needs you to log in. Scan the QR code in the browser window, then ask me again.');
    }
    return page;
  }

  /** Types the name in the search box and returns rows whose title contains it. */
  async function search(page, name) {
    const box = page
      .getByRole('textbox', { name: /search/i })
      .or(page.getByRole('searchbox'))
      .or(page.getByRole('combobox', { name: /search/i }))
      .or(page.getByPlaceholder(/search/i))
      .or(page.locator('#side input[type="text"], #side [contenteditable="true"], [data-tab="3"]'))
      .first();
    try {
      await box.click({ timeout: Math.min(timeout, 15_000) });
    } catch {
      await describeInputs(page);
      throw new UserError(
        'I could not use the WhatsApp search box. Close any popup in the WhatsApp window and try again. Details are in the black window.',
      );
    }
    await box.fill(name);
    await page.waitForTimeout(settle);

    // One kind of row only: if they are nested, mixing both would list a chat twice.
    const gridRows = page.locator('#pane-side [role="row"]');
    const rows = (await gridRows.count()) ? gridRows : page.locator('#pane-side [role="listitem"]');
    const wanted = fold(name);
    const found = [];
    const seen = new Map();
    for (let i = 0; i < (await rows.count()); i++) {
      const row = rows.nth(i);
      const titles = row.locator('span[title]');
      if (!(await titles.count())) continue;
      const title = (await titles.first().getAttribute('title')) ?? '';
      if (!fold(title).includes(wanted)) continue;
      const nth = seen.get(title) ?? 0;
      seen.set(title, nth + 1);
      const preview = (await row.innerText()).split('\n').map((l) => l.trim()).filter((l) => l && l !== title);
      found.push({ title, nth, row, preview: preview.join(' ').slice(0, 60) });
    }
    return found;
  }

  return {
    async findContacts(name) {
      const found = await search(await ready(), name);
      const count = (title) => found.filter((f) => f.title === title).length;
      return found.map(({ title, nth, preview }) => ({
        title,
        nth,
        same: count(title),
        // Two chats with the same name are told apart by their preview line.
        label: count(title) > 1 ? `${title} (#${nth + 1}: ${preview || 'no preview'})` : title,
      }));
    },

    async send(target, message) {
      const page = await ready();
      const found = (await search(page, target.title)).filter((f) => f.title === target.title);
      if (found.length !== target.same) {
        throw new UserError('The chat list changed since you confirmed, so I did not send anything. Please ask again.');
      }
      await found[target.nth].row.click();

      const header = page.locator('#main header').getByTitle(target.title, { exact: true }).or(
        page.locator('#main header').getByText(target.title, { exact: true }),
      );
      try {
        await header.first().waitFor({ timeout: 10_000 });
      } catch {
        throw new UserError(`I could not confirm that the open chat is "${target.title}", so I did not send anything.`);
      }

      const composer = page.locator('#main footer [contenteditable="true"]').first();
      await composer.click();
      await page.keyboard.press('ControlOrMeta+A');
      await page.keyboard.press('Backspace');
      for (const [i, line] of message.split('\n').entries()) {
        if (i) await page.keyboard.press('Shift+Enter');
        await page.keyboard.insertText(line);
      }
      const squash = (s) => s.replace(/\s+/g, '');
      if (squash(await composer.innerText()) !== squash(message)) {
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.press('Backspace');
        throw new UserError('The text in the message box did not match your message, so I did not send it.');
      }
      await page.keyboard.press('Enter');
      await page.waitForTimeout(settle);
      if (squash(await composer.innerText()) !== '') {
        throw new UserError('I pressed send but the text is still in the box. Please check WhatsApp.');
      }
    },
  };
}
