/** Admit one complete Unicode RGI emoji without trimming or normalization.
 * The input remains the exact sequence supplied by the authenticated user.
 */
const singleEmoji = new RegExp('^(?:\\p{RGI_Emoji})$', 'v');
export function isMessageReaction(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 64 && singleEmoji.test(value) && !/[\r\n]/.test(value);
}
