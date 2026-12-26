import { UserError } from './errors.js';

export const SITES = {
  whatsapp: 'https://web.whatsapp.com/',
  instagram: 'https://www.instagram.com/',
  insta: 'https://www.instagram.com/',
  youtube: 'https://www.youtube.com/',
  google: 'https://www.google.com/',
  gmail: 'https://mail.google.com/',
  facebook: 'https://www.facebook.com/',
  twitter: 'https://x.com/',
  x: 'https://x.com/',
  github: 'https://github.com/',
  linkedin: 'https://www.linkedin.com/',
  reddit: 'https://www.reddit.com/',
  amazon: 'https://www.amazon.in/',
  flipkart: 'https://www.flipkart.com/',
  netflix: 'https://www.netflix.com/',
  spotify: 'https://open.spotify.com/',
  telegram: 'https://web.telegram.org/',
  chatgpt: 'https://chatgpt.com/',
};

/** Turns a site name or a public domain into an https URL. Anything else is refused. */
export function resolveSite(site) {
  const raw = String(site ?? '').trim().toLowerCase();
  if (Object.hasOwn(SITES, raw)) return SITES[raw];
  const host = raw.replace(/^https:\/\//, '').replace(/\/$/, '');
  // Domain names only: no paths, ports, IP addresses, localhost or other schemes.
  if (/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host) && !/\.(local|localhost|internal)$/.test(host)) {
    return `https://${host}/`;
  }
  throw new UserError(`I don't know the site "${site}". Say its domain, like example.com.`);
}

const str = (description) => ({ type: 'string', description });
const tool = (name, description, properties) => ({
  type: 'function',
  name,
  description,
  parameters: { type: 'object', properties, required: Object.keys(properties) },
});

export const DECLARATIONS = [
  tool('open_site', 'Open a website in the browser.', {
    site: str('Site name such as whatsapp, instagram, youtube, or a domain such as example.com'),
  }),
  tool('whatsapp_send_message', 'Send ONE WhatsApp message to ONE contact. The app asks the user to confirm first.', {
    contact: str('Contact or chat name exactly as the user said it'),
    message: str('The message to send, in the same language and script the user used'),
  }),
  tool('instagram_search', 'Search Instagram accounts and open one.', {
    query: str('Username or name to search for'),
  }),
  tool('instagram_follow', 'Search for ONE Instagram account and follow it. Includes opening Instagram and searching. The app asks the user to confirm first.', {
    query: str('Username or name of the account'),
  }),
];

const LIMITS = { site: 100, contact: 100, query: 100, message: 2000 };

/** Checks a model-proposed call against the allowlist and returns clean arguments. */
export function validateCall(name, args) {
  const declaration = DECLARATIONS.find((d) => d.name === name);
  if (!declaration) throw new UserError(`I'm not allowed to do "${name}".`);
  const clean = {};
  for (const key of declaration.parameters.required) {
    const value = typeof args?.[key] === 'string' ? args[key].trim() : '';
    if (!value) throw new UserError(`I didn't catch the ${key}. Please say it again.`);
    if (value.length > LIMITS[key]) throw new UserError(`That ${key} is too long.`);
    clean[key] = value;
  }
  if (clean.query) clean.query = clean.query.replace(/^@/, '');
  if (clean.contact && /[,;\n]/.test(clean.contact)) {
    throw new UserError('I only message one contact at a time.');
  }
  return clean;
}
