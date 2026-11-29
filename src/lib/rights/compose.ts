import { gmailComposeUrl, sentMessageQuery, type GmailComposeInput } from "@driped/rights";

export function composeRightsEmail(input: GmailComposeInput) {
  return gmailComposeUrl(input);
}

export function rightsSentMessageQuery(token: string) {
  return sentMessageQuery(token);
}
