import { z } from "zod";

export const INBOX_PROMPT = "webhook-inbox-catch-up";
export const INBOX_QUESTION = "What arrived in my webhook inbox in the last 24 hours, and which deliveries need attention?";

export const inboxPromptConfig = {
  title: "Catch up on webhook deliveries",
  description: "Get a read-only recap of the last 24 hours in one webhook inbox or across your connected inboxes.",
  argsSchema: {
    appSlug: z.string().max(64).regex(/^[a-z0-9-]*$/).optional()
      .describe("App slug, such as order-updates. Empty means all apps in this account or workspace."),
  },
};

export function inboxCatchUp(scope: "account" | "workspace" | "disconnected", appSlug?: string) {
  const inbox = appSlug ? `app "${appSlug}" in this ${scope}` : `the apps in this ${scope}`;
  const text = scope === "disconnected"
    ? "Help me reconnect my existing hosted webhook inbox. This local session can only list simulated events. " +
      "I want to know how to set my existing ANYHOOK_API_KEY in my MCP client's secret settings, or sign in to the same account at https://anyhook.net/mcp. " +
      "My existing endpoint stays, and my credentials stay out of chat."
    : `Summarize the last 24 hours of webhook events for ${inbox}. ` +
      "I want to see what arrived by event type, with stored-only events apart from confirmed forwarding and unconfirmed outcomes labeled as such, " +
      "and the failures, rejections, holds and ongoing retries with their event IDs. " +
      "The event summaries from anyhook_events are enough: every page from the same inclusive since timestamp and app filter, until nextCursor is null, " +
      "with each event ID counted once. I also want to know if only part of the window could be read, or if no events matched. " +
      "This is a read-only recap: payloads stay unopened, no event is replayed and no setting changes.";
  return { messages: [{ role: "user" as const, content: { type: "text" as const, text } }] };
}
