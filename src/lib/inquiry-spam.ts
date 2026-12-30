/*
  Second line of defence for the contact form, behind BotID: catches prize and
  "claim your reward" messages by what they say. A match is filed as archived
  and sends no email, so a wrong guess can still be found in the admin inbox.

  A link alone is never enough: real clients send portfolios and references.
*/

const LINK = /\bhttps?:\/\/\S+/i;
// "> https://… <<": the link wrapped in outward arrows. Plain <https://…> is fine.
const ARROWED_LINK = />\s*https?:\/\/[^\s<>]+\s*</i;
const OPENS_WITH_LINK = /^[^\p{L}\p{N}]*https?:\/\//iu;

const LURES = [
  /\b(?:prize|jackpot|giveaway winner)\b/i,
  /\byou(?:'ve| have)? (?:won|earned|been selected)\b/i,
  /\b(?:lucky you|congratulations)\b/i,
  /\bclaim (?:it|now|your|the)\b|\byour claim\b/i,
  /\b(?:exclusive|special|valuable) (?:reward|prize|bonus|chance|offer)\b/i,
  /\b(?:limited offer|get a bonus|act now)\b/i,
];

export function isSpamInquiry({ name, message, company }: { name: string; message: string; company?: string }): boolean {
  if (company) return true; // honeypot: people never see this field
  if (LINK.test(name) || ARROWED_LINK.test(message)) return true;
  if (!LINK.test(message)) return false;
  const lures = LURES.filter((lure) => lure.test(message)).length;
  return lures >= (OPENS_WITH_LINK.test(message) ? 1 : 2);
}
