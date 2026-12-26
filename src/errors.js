/** An error whose message is safe and useful to show to the user. */
export class UserError extends Error {}

/** Login screen, CAPTCHA or security check: stop and let the user handle it. */
export class BlockerError extends UserError {}
