import crypto from 'node:crypto';
import { SITES, resolveSite, validateCall } from './tools.js';
import { UserError } from './errors.js';

const YES = new Set(['yes', 'y', 'yeah', 'yep', 'haan', 'han', 'ha', 'haa', 'haan ji', 'yes send', 'yes send it', 'confirm', 'हाँ', 'हां', 'जी हाँ']);
const NO = new Set(['no', 'n', 'nope', 'nahi', 'nahin', 'na', 'cancel', 'stop', 'mat karo', 'नहीं']);

const normalize = (text) => text.toLowerCase().replace(/[.!?,।]+/g, ' ').replace(/\s+/g, ' ').trim();

/** "open youtube" / "youtube kholo" work without the AI. */
function directSite(text) {
  const t = normalize(text);
  const match = t.match(/^(?:open|kholo) (\S+)$/) ?? t.match(/^(\S+) (?:kholo|khol do)$/);
  return match && Object.hasOwn(SITES, match[1]) ? match[1] : null;
}

const info = (text) => ({ kind: 'info', text });

/**
 * Holds at most one pending action. Sending and following happen ONLY inside
 * confirm(), which is reached only by the user's own "yes".
 */
export function createAgent({ llm, sites }) {
  let pending = null; // { id, type: 'confirm' | 'choose', text, options?, run }
  let busy = false;

  const ask = (type, text, rest) => {
    pending = { id: crypto.randomUUID(), type, text, ...rest };
    return { kind: type, id: pending.id, text, options: rest.options?.map((o) => o.label) };
  };

  function pick(options, heading, then) {
    if (options.length === 1) return then(options[0]);
    return ask('choose', heading, { options, run: then });
  }

  const actions = {
    async open_site({ site }) {
      const url = resolveSite(site);
      const app = await sites.openSite(url);
      return info(app ? `Opened your ${app} app.` : `Opened ${url}`);
    },

    async whatsapp_send_message({ contact, message }) {
      const matches = await sites.whatsapp.findContacts(contact);
      if (!matches.length) return info(`No WhatsApp chat or contact matches "${contact}". Nothing was sent.`);
      return pick(matches, `Several WhatsApp matches for "${contact}". Which one?`, (target) =>
        ask('confirm', `Send on WhatsApp?\nTo: ${target.label}\nMessage: ${message}`, {
          run: async () => {
            await sites.whatsapp.send(target, message);
            return info(`Sent to ${target.label}: ${message}`);
          },
        }),
      );
    },

    async instagram_search({ query }) {
      const accounts = await sites.instagram.search(query);
      if (!accounts.length) return info(`No Instagram account found for "${query}".`);
      return pick(accounts, `Instagram results for "${query}". Which one should I open?`, async (account) => {
        await sites.instagram.openProfile(account.username);
        return info(`Opened @${account.username}`);
      });
    },

    async instagram_follow({ query }) {
      const accounts = await sites.instagram.search(query);
      if (!accounts.length) return info(`No Instagram account found for "${query}". Nobody was followed.`);
      return pick(accounts, `Several Instagram accounts match "${query}". Which one?`, (account) =>
        ask('confirm', `Follow this Instagram account?\nUsername: @${account.username}`, {
          run: async () => {
            const result = await sites.instagram.follow(account.username);
            const said = { followed: 'Followed', requested: 'Follow request sent to', already: 'You already follow (or already requested)' };
            return info(`${said[result]} @${account.username}`);
          },
        }),
      );
    },
  };

  function cancel() {
    pending = null;
    return info('Cancelled. Nothing was done.');
  }

  async function confirm() {
    const { run } = pending;
    pending = null; // cleared first so one "yes" can never run twice
    return run();
  }

  async function choose(index) {
    const option = pending.options[index];
    if (!option) return { kind: 'choose', id: pending.id, text: 'Pick one of the numbers.', options: pending.options.map((o) => o.label) };
    const { run } = pending;
    pending = null;
    return run(option);
  }

  async function command(text) {
    const site = directSite(text);
    if (site) return actions.open_site({ site });

    const { calls, text: reply } = await llm(text);
    // Opening a site first is already part of every other action.
    const wanted = calls.length > 1 ? calls.filter((c) => c.name !== 'open_site') : calls;
    if (wanted.length > 1) return info('I do one action at a time. Please ask for them one by one.');
    if (!wanted.length) return info(reply || "I didn't understand that.");
    const { name, args } = wanted[0];
    const clean = validateCall(name, args);
    return actions[name](clean);
  }

  async function exclusive(work) {
    if (busy) return info('I am still working on the last command. Please wait.');
    busy = true;
    try {
      return await work();
    } catch (error) {
      if (error instanceof UserError) return { kind: 'error', text: error.message };
      console.error(error);
      return { kind: 'error', text: `Something went wrong: ${String(error.message).split('\n')[0]}` };
    } finally {
      busy = false;
    }
  }

  return {
    /** Typed or spoken text. */
    handle: (text) =>
      exclusive(async () => {
        const said = normalize(String(text ?? ''));
        if (!said) return info('Type or say a command.');
        if (String(text).length > 2500) return info('That is too long.');
        if (pending) {
          if (NO.has(said)) return cancel();
          if (pending.type === 'confirm' && YES.has(said)) return confirm();
          if (pending.type === 'choose') {
            const byName = pending.options.findIndex((o) => normalize(o.label) === said || normalize(o.username ?? '') === said);
            if (/^\d+$/.test(said)) return choose(Number(said) - 1);
            if (byName >= 0) return choose(byName);
          }
          pending = null; // anything else drops the old action
          const next = await command(String(text).trim());
          return { ...next, text: `(Previous action cancelled.)\n${next.text}` };
        }
        if (YES.has(said) || NO.has(said)) return info('There is nothing waiting for an answer.');
        return command(String(text).trim());
      }),

    /** A button press, tied to the exact question that was shown. */
    answer: ({ id, action, index }) =>
      exclusive(async () => {
        if (!pending || pending.id !== id) return info('That question has expired. Nothing was done.');
        if (action === 'no') return cancel();
        if (action === 'yes' && pending.type === 'confirm') return confirm();
        if (action === 'pick' && pending.type === 'choose') return choose(index);
        return info('I did not understand that answer. Nothing was done.');
      }),
  };
}
