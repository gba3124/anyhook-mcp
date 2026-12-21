/**
 * Tool handlers, pure functions that take typed input and a backing
 * source (in-memory store OR live API client), return MCP-shaped responses.
 *
 * Tools fall into three groups:
 *   - Provider-only (mock / verify): work without any backend
 *   - Store-backed (events / inspect / mock with store): work against memory
 *     store in local mode; events and inspect read the live API in remote mode
 *   - Remote-only (apps:list / apps:create / event:replay / events with
 *     needs_attention / replay-failed): require ANYHOOK_API_KEY
 * handleProviders, handleInbox and handleEventsSimulate also answer the names
 * merged in 0.8.0 (LEGACY_TOOLS in server.ts).
 */
import { z } from "zod";
import { mock, listEvents } from "@anyhook/core/mock";
import { verifySignature } from "@anyhook/core/signature";
import type { EventStore, NewEventInput } from "@anyhook/core/store";
import type { AnyHookClient } from "./client";
import { AnyHookApiError } from "./client";
import { USER_AGENT } from "./config";
import { providersCatalog } from "./reference";
import { appLine, projectEvents, type Row } from "./shape";
import { limitPayload, separateLocalEvent, separateRemoteEvent, UNTRUSTED_NOTICE, type PayloadLimits } from "./untrusted";

// ────────────────────────────────────────────────────────────────────────────
// Input schemas (Zod)
// ────────────────────────────────────────────────────────────────────────────

/**
 * Every source the edge can verify (core's verifySignature), and what the API
 * accepts as an app's `source` besides "auto". mcp-schema-sources.test.ts
 * fails when this drifts from WEBHOOK_SOURCES in the API.
 */
export const SIGNATURE_SOURCES = [
  "stripe", "github", "meta", "shopify", "lemonsqueezy", "paddle", "sentry", "sendgrid",
  "svix", "clerk", "resend", "slack", "line", "twilio", "intercom", "linear", "vercel",
  "discord", "hubspot", "woocommerce", "paypal", "xero", "generic",
] as const;

/** Event statuses in an AnyHook account (EVENT_STATUSES in the API). */
export const ACCOUNT_EVENT_STATUSES = [
  "queued", "success", "retrying", "failed", "rejected", "circuit_open", "quota_exceeded",
] as const;

/** Statuses of the stdio package's local memory store. */
export const LOCAL_EVENT_STATUSES = ["received", "forwarded", "failed", "retrying"] as const;

/** An app slug as the API makes them (lib/slug.ts), former slugs included. */
const appSlug = () => z.string().min(1).max(64).regex(/^[a-z0-9-]+$/);
/** Event ids are UUIDs, in an account and in the local store alike. */
const eventId = () => z.guid();
/**
 * A UTC timestamp, the form `since` takes everywhere. A short pattern, not
 * z.iso.datetime(): that one puts a 400-character calendar regex into the
 * schema of every tool that takes a time. The API checks the date itself.
 */
const utcTime = () => z.string().max(27).regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/);

const SOURCE_DESCRIPTION =
  "Optional provider. Without it any sender is accepted; with one, the edge refuses (401) requests without that provider's signature header, curl tests included.";

export const mockSchema = {
  provider: z.enum(["stripe", "github", "slack"])
    .describe("Webhook provider to simulate."),
  event: z.string().min(1)
    .describe("Event name, e.g. 'payment_intent.succeeded' for Stripe or 'pull_request.opened' for GitHub. The anyhook://providers resource lists them."),
  data: z.record(z.string(), z.unknown()).optional()
    .describe("Optional fields to deep-merge into the fixture."),
  secret: z.string().optional()
    .describe("Signing secret. Falls back to a deterministic default per provider."),
  targetUrl: z.string().url().optional()
    .describe("URL the generated request is POSTed to; its response is returned."),
  store: z.boolean().optional()
    .describe("Without an account, keeps the event in this process's memory, where the event list and inspect read it. Default false."),
};

export const verifySchema = {
  provider: z.enum(SIGNATURE_SOURCES)
    .describe("The sender's signature scheme. 'generic' has none, so nothing is checked."),
  headers: z.record(z.string(), z.string())
    .describe("Request headers as a flat object."),
  body: z.string()
    .describe("Raw request body, exactly as received."),
  secret: z.string()
    .describe("Signing secret to verify against."),
  requestUrl: z.string().url().optional()
    .describe("Original request URL (required for Twilio/HubSpot). Defaults to a placeholder."),
};

export const eventInspectSchema = {
  id: eventId().describe("Event ID (a UUID) from anyhook_events."),
  max_body_chars: z.number().int().min(1_000).max(200_000).optional()
    .describe("Longest body to return, in characters. Default 20000."),
  body_offset: z.number().int().min(0).max(10_000_000).optional()
    .describe("Where to start the body: inbound_body_page.next_offset. Default 0."),
  include_raw: z.boolean().optional()
    .describe("Email events: the raw MIME message too. Default false."),
  api_key: z.string().optional()
    .describe("Legacy field, ignored: the key is ANYHOOK_API_KEY in the stdio client configuration."),
};

export const providersSchema = {};

export const eventsSimulateSchema = {
  provider: z.enum(["stripe", "github", "slack"]).describe("Webhook provider to simulate."),
  event: z.string().min(1).describe("Event name, e.g. 'payment_intent.succeeded' for Stripe. The anyhook://providers resource lists them."),
  data: z.record(z.string(), z.unknown()).optional().describe("Optional fields to deep-merge into the fixture."),
  secret: z.string().optional().describe("Signing secret. Falls back to a deterministic default per provider."),
};

// Remote-mode schemas

// Kept for stdio compatibility. Hosted MCP only advertises transport authentication.
export const apiKeyParam = {
  api_key: z.string().optional()
    .describe("Legacy field, ignored: the key is ANYHOOK_API_KEY in the stdio client configuration."),
};

/**
 * One tool serves both stores over stdio, so its status takes either set; the
 * hosted server knows only accounts (accountEventsStatus replaces it there).
 */
export const eventsListUnifiedSchema = {
  ...apiKeyParam,
  appSlug: appSlug().optional().describe("Only this app's events (account mode)."),
  source: z.string().optional().describe("Only events from this sender as AnyHook recorded it, e.g. stripe, shopify, github, generic."),
  status: z.enum([...ACCOUNT_EVENT_STATUSES, "received", "forwarded"]).optional()
    .describe("Only events with this status. received and forwarded are the local store's; rejected is never replayable."),
  limit: z.number().int().min(1).max(200).optional().describe("Events per page, 1 to 200. Default 50."),
  since: utcTime().optional().describe("Include events received at or after this UTC timestamp, e.g. 2026-12-01T00:00:00Z. Overlapping the last read misses nothing; repeats have the same id."),
  cursor: z.string().min(1).max(128).optional().describe("nextCursor from the previous page: the next page of older events, under the same filters."),
  needs_attention: z.boolean().optional()
    .describe("Only what has not reached a destination: failed, held, retrying, or logged while listen was stopped. With an account it needs appSlug and covers the last 24 hours unless since is given. Takes since and limit, no other filter; oldest first, one page."),
};

export const accountEventsStatus = z.enum(ACCOUNT_EVENT_STATUSES).optional()
  .describe("Only events with this status. rejected is never replayable.");

/**
 * Search filters for an account's events (the server's lib/event-search). q,
 * ref and header read payloads, which are stored encrypted: one call decrypts
 * and matches a bounded number of events, and `search` in the answer says how
 * far it got.
 */
export const eventsSearchSchema = {
  event_type: z.string().min(1).max(200).optional()
    .describe("Only this event type, e.g. charge.succeeded, or a prefix ending in *, e.g. charge.*."),
  until: utcTime().optional().describe("Only events received before this UTC timestamp; with since, a time range."),
  q: z.string().min(2).max(200).optional()
    .describe("Text in the payload or in a header that is not a credential, case-insensitive. Each call reads a bounded number of events: while search.complete is false, nextCursor searches older ones."),
  ref: z.string().min(1).max(200).optional()
    .describe("A provider's id for the object or delivery, matched whole: a Stripe event or object id, a Shopify order id or shop domain, a GitHub delivery id."),
  header: z.string().min(3).max(300).optional()
    .describe("name:value, a header that is not a credential whose value contains this, e.g. x-github-event:push."),
};

export const eventReplaySchema = {
  ...apiKeyParam,
  id: eventId().describe("Event ID (a UUID) to replay."),
  idempotency_key: z.string().min(1).max(255).regex(/^[\x21-\x7e]+$/).optional()
    .describe("Any string, the same when retrying this request: the replay it made is returned, nothing is sent again."),
};

export const appsListSchema = {
  ...apiKeyParam,
  appSlug: appSlug().optional()
    .describe("Only this app, with every setting."),
};

export const inboxSchema = {
  ...apiKeyParam,
  app: appSlug().optional()
    .describe("App slug (from anyhook_apps_list). Defaults to your first app."),
};

export const quickstartSchema = {
  destination_url: z.string().url().optional()
    .describe("Optional forwarding destination for the new endpoint."),
  source: z.enum(SIGNATURE_SOURCES).optional().describe(SOURCE_DESCRIPTION),
};

export const appsCreateSchema = {
  ...apiKeyParam,
  name: z.string().min(1).max(100).describe("App name; the URL's slug is made from it."),
  source: z.enum(["auto", ...SIGNATURE_SOURCES]).optional().describe(SOURCE_DESCRIPTION),
  destinations: z
    .array(z.object({ url: z.string().url() }))
    .max(1)
    .optional()
    .describe("One URL to forward events to; more can be added later."),
};

export const destinationAddSchema = {
  ...apiKeyParam,
  appSlug: appSlug().describe("The app whose events should be forwarded."),
  url: z.string().url().describe("Public https URL that receives each event as a POST."),
};

export const connectSchema = {
  ...apiKeyParam,
  provider: z
    .enum(["stripe", "github"])
    .optional()
    .describe("The provider to connect. Names the new app when appSlug is left out; Stripe if omitted."),
  appSlug: appSlug().optional().describe("The app to connect; without it, a new app is made for the provider."),
};

export const appUndeliveredSchema = {
  ...apiKeyParam,
  appSlug: appSlug().describe("The app to check."),
  limit: z.number().int().min(1).max(200).optional().describe("Most events to return, oldest first, 1 to 200. Default 50."),
};

export const codeGetSchema = {
  ...apiKeyParam,
  appSlug: appSlug().describe("The app whose code handler to read."),
};

export const codeDeploySchema = {
  ...apiKeyParam,
  appSlug: appSlug().describe("The app whose events the code runs on."),
  code: z
    .string()
    .min(1)
    .describe(
      "An ES module run in a sandboxed Node.js on every event: `export default async function (event, { env, store }) {}`, " +
        "where event is { method, headers, body, raw_body, delivery_id, attempt } and env holds the secrets set in the dashboard. " +
        "Throwing fails the delivery, which AnyHook retries. Imported npm packages are installed on deploy (\"pkg@1.2.3\" pins one). " +
        "Pipedream code steps also run. The anyhook://reference/code-handler resource has the full contract and where " +
        "templates are."
    ),
  schedule: z
    .string()
    .nullable()
    .optional()
    .describe(
      "Cron schedule to run on too: five fields, UTC unless prefixed CRON_TZ=Area/City, e.g. \"*/15 * * * *\". " +
        "Each firing arrives as an anyhook.schedule event and counts as a run. null removes it; absent keeps it. " +
        "Only on an app that does not verify a sender's signature."
    ),
  enabled: z
    .boolean()
    .optional()
    .describe(
      "Whether events run the code. false saves it switched off, so only anyhook_code_test runs it. " +
        "Absent: a first deploy goes live and later deploys keep the current state. If another system still " +
        "handles the same events while this is on, both act on each one."
    ),
};

export const codeTestSchema = {
  ...apiKeyParam,
  appSlug: appSlug().describe("The app whose saved handler to run."),
  event_id: eventId().optional().describe("The stored event to run on. Default: the app's latest."),
  body: z.record(z.string(), z.unknown()).optional().describe("A JSON body to run on instead of a stored event."),
};

export const usageSchema = { ...apiKeyParam };

export const appReplayFailedSchema = {
  ...apiKeyParam,
  appSlug: appSlug().describe("The app whose failed events to replay."),
  since: utcTime().optional().describe("Only events received after this UTC timestamp, e.g. 2026-12-01T00:00:00Z. Default: 24 hours ago."),
  limit: z.number().int().min(1).max(100).optional().describe("Most events to replay in this call, 1 to 100. Default 50."),
  dry_run: z.boolean().optional()
    .describe("Default true: lists what would be replayed, sends nothing. false sends them."),
};

// ────────────────────────────────────────────────────────────────────────────
// Handlers
// ────────────────────────────────────────────────────────────────────────────

// Shared MCP tool-call result shape so handlers and tests can both rely on
// `isError` being part of the static type (some branches set it, success
// branches omit it, without this declaration TypeScript narrows it away).
export type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
};

function asTextContent(value: unknown): ToolResult {
  return {
    // Compact: indentation is about a quarter of a pretty-printed listing, and a
    // model reads the JSON either way.
    content: [{ type: "text" as const, text: JSON.stringify(value) }],
  };
}

/**
 * Every failure reads the same way, `{ error, detail?, fix? }` as JSON, the
 * shape the API refuses in, so an agent parses one thing whether the refusal
 * came from a route, the network or this package.
 */
function asErrorContent(problem: string | Record<string, unknown>): ToolResult {
  return {
    isError: true,
    content: [{
      type: "text" as const,
      text: JSON.stringify(typeof problem === "string" ? { error: problem } : problem),
    }],
  };
}

/** How much of a mock target's answer comes back: the event log keeps as much. */
const MOCK_ANSWER_CHARS = 10_000;

async function readCapped(res: Response, maxChars: number): Promise<string> {
  const reader = res.body?.getReader();
  const decoder = new TextDecoder();
  let out = "";
  while (reader && out.length < maxChars) {
    const { done, value } = await reader.read();
    if (done) break;
    out += decoder.decode(value, { stream: true });
  }
  await reader?.cancel().catch(() => {});
  return out.slice(0, maxChars);
}

export async function handleMock(input: {
  provider: "stripe" | "github" | "slack";
  event: string;
  data?: Record<string, unknown>;
  secret?: string;
  targetUrl?: string;
}, hosted?: {
  client: AnyHookClient;
  checkUrl?: (url: string) => { valid: boolean; reason?: string };
}) {
  try {
    const req = await mock({
      provider: input.provider,
      event: input.event,
      data: input.data,
      secret: input.secret,
    });

    if (input.targetUrl) {
      if (hosted) {
        // This POST leaves from AnyHook's server, so it needs what a delivery
        // needs: a real key, one metered call and a public URL. Reading the
        // usage does the first two.
        await hosted.client.usage();
        const check = hosted.checkUrl?.(input.targetUrl);
        if (!check?.valid) {
          return asErrorContent({
            error: "The hosted MCP server sends only to public https URLs.",
            detail: check?.reason,
            fix: "Leave out targetUrl to get the signed request back and send it yourself, or run npx -y anyhook-mcp, whose anyhook_mock can reach localhost.",
          });
        }
      }
      const startedAt = Date.now();
      const res = await fetch(input.targetUrl, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        // Only the first URL was checked, and a slow answer must not hold the function.
        ...(hosted ? { redirect: "manual" as const, signal: AbortSignal.timeout(10_000) } : {}),
      });
      const responseBody = await readCapped(res, MOCK_ANSWER_CHARS);
      const responseHeaders: Record<string, string> = {};
      res.headers.forEach((v, k) => {
        responseHeaders[k] = v;
      });
      // The target's headers and body are that server's words (lib: untrusted.ts).
      return asTextContent({
        sent: { method: req.method, headers: req.headers, body: req.body },
        response: { status: res.status, latencyMs: Date.now() - startedAt },
        untrusted_content: {
          notice: UNTRUSTED_NOTICE,
          response_headers: responseHeaders,
          response_body: responseBody,
        },
      });
    }

    return asTextContent({
      method: req.method,
      headers: req.headers,
      body: req.body,
    });
  } catch (err) {
    if (err instanceof Error && /^Unknown event/.test(err.message)) {
      return asErrorContent({
        error: err.message,
        events: listEvents(input.provider),
        fix: "Pass one of the events listed here as event.",
      });
    }
    return asApiError(err);
  }
}

export async function handleVerify(input: {
  provider: string;
  headers: Record<string, string>;
  body: string;
  secret: string;
  requestUrl?: string;
}) {
  if (input.provider.trim().toLowerCase() === "generic") {
    return asTextContent({
      valid: null,
      checked: false,
      provider: input.provider,
      detail: "Generic has no signature scheme, so nothing was checked.",
    });
  }
  try {
    const valid = await verifySignature(
      input.provider,
      new Headers(input.headers),
      input.body,
      input.secret,
      input.requestUrl ?? "https://example.com/webhook"
    );
    if (!valid) {
      return asTextContent({
        valid,
        provider: input.provider,
        detail: "The signature did not match, or AnyHook has no scheme under this provider name. Check the secret, that the body is the raw bytes, and the name.",
      });
    }
    return asTextContent({ valid, provider: input.provider });
  } catch (err) {
    return asErrorContent(err instanceof Error ? err.message : String(err));
  }
}

export async function handleEventsList(
  input: { status?: string; source?: string; limit?: number; since?: string; cursor?: string; needs_attention?: boolean },
  store: EventStore
) {
  if (input.needs_attention) {
    // The local store has no delivery that is held; failed and retrying are
    // what still needs a hand. It holds at most a thousand events, so this
    // reads them all and keeps those.
    const { events } = await store.list({ source: input.source, since: input.since ? new Date(input.since) : undefined, limit: 1000 });
    const open = events.filter((e) => e.status === "failed" || e.status === "retrying").slice(0, input.limit ?? 50);
    return asTextContent({
      events: open.map((e) => ({ id: e.id, receivedAt: e.receivedAt.toISOString(), source: e.source, eventType: e.eventType, status: e.status })),
      nextCursor: null,
    });
  }
  const since = input.since ? new Date(input.since) : undefined;
  // The local store's clock has millisecond resolution. Round a finer inclusive
  // lower bound up, so a local event from just before it cannot reappear.
  const fraction = input.since?.match(/\.(\d+)Z$/)?.[1] ?? "";
  if (since && Number(fraction.slice(3)) > 0) since.setTime(since.getTime() + 1);
  const { events, nextCursor } = await store.list({
    status: input.status as never,
    source: input.source,
    limit: input.limit,
    since,
    cursor: input.cursor,
  });
  return asTextContent({
    events: events.map((e) => ({
      id: e.id,
      receivedAt: e.receivedAt.toISOString(),
      source: e.source,
      eventType: e.eventType,
      status: e.status,
      signatureValid: e.signature?.valid ?? null,
      deliveryAttempts: e.delivery.length,
    })),
    nextCursor,
  });
}

export async function handleEventInspect(
  input: { id: string; max_body_chars?: number; body_offset?: number },
  store: EventStore
) {
  const event = await store.get(input.id);
  if (!event) return asErrorContent({ error: `No event with id '${input.id}'.`, fix: "anyhook_events lists the ids in this session's store." });
  return asTextContent(limitPayload(separateLocalEvent({
    ...event,
    receivedAt: event.receivedAt.toISOString(),
    delivery: event.delivery.map((d) => ({ ...d, startedAt: d.startedAt.toISOString() })),
  }), limitsOf(input)));
}

export async function handleProviders() {
  return asTextContent(providersCatalog());
}

/**
 * Simulate a webhook event hitting the local store, used in dev mode to
 * exercise the inspect/list/replay flow without a real provider.
 */
export async function handleEventsSimulate(
  input: { provider: "stripe" | "github" | "slack"; event: string; data?: Record<string, unknown>; secret?: string },
  store: EventStore
) {
  try {
    const req = await mock({
      provider: input.provider,
      event: input.event,
      data: input.data,
      secret: input.secret,
    });

    const newEvent: NewEventInput = {
      source: input.provider,
      eventType: input.event,
      method: req.method,
      path: "/webhook/simulated",
      headers: req.headers,
      body: req.body,
      bodyEncoding: "utf8",
      signature: { provider: input.provider, valid: true },
    };
    const inserted = await store.insert(newEvent);
    return asTextContent({
      id: inserted.id,
      source: inserted.source,
      eventType: inserted.eventType,
      status: inserted.status,
      receivedAt: inserted.receivedAt.toISOString(),
    });
  } catch (err) {
    return asErrorContent(err instanceof Error ? err.message : String(err));
  }
}

// ────────────────────────────────────────────────────────────────────────────
// Remote-mode handlers, talk to the live AnyHook API via AnyHookClient.
// Surfaced only when ANYHOOK_API_KEY is set.
// ────────────────────────────────────────────────────────────────────────────

/** Inspect's paging parameters, in the form limitPayload takes. */
function limitsOf(input: { max_body_chars?: number; body_offset?: number; include_raw?: boolean }): PayloadLimits {
  return { maxBodyChars: input.max_body_chars, bodyOffset: input.body_offset, includeRaw: input.include_raw };
}

function asApiError(err: unknown) {
  if (err instanceof AnyHookApiError) {
    // Routes answer refusals as { error, detail?, fix?, ... }: a limit names
    // itself and what to do about it, so the agent gets all of it, not a bare code.
    if (err.body && typeof err.body === "object") {
      return asErrorContent({ status: err.status, ...(err.body as Record<string, unknown>) });
    }
    return asErrorContent({ status: err.status, error: err.message });
  }
  return asErrorContent(err instanceof Error ? err.message : String(err));
}

export async function handleEventsListRemote(
  input: Parameters<AnyHookClient["listEvents"]>[0],
  client: AnyHookClient
) {
  try {
    const result = await client.listEvents(input);
    return asTextContent(projectEvents(result as Row));
  } catch (err) {
    return asApiError(err);
  }
}

export async function handleEventInspectRemote(
  input: { id: string; max_body_chars?: number; body_offset?: number; include_raw?: boolean },
  client: AnyHookClient
) {
  // GET /api/v1/events/{id}: one row, payload included. This used to pull the
  // latest 200 events and discard 199, which both cost a fortune in tokens and
  // could not see an event older than that window.
  try {
    const { event } = await client.getEvent(input.id);
    return asTextContent(limitPayload(separateRemoteEvent(event), limitsOf(input)));
  } catch (err) {
    if (err instanceof Error && /\b404\b|not found/i.test(err.message)) {
      return asErrorContent({
        status: 404,
        error: `No event with id '${input.id}'.`,
        fix: "anyhook_events lists recent event ids.",
      });
    }
    return asApiError(err);
  }
}

export async function handleEventReplay(
  input: { id: string; idempotency_key?: string },
  client: AnyHookClient
) {
  try {
    const result = await client.replayEvent(input.id, input.idempotency_key);
    const again = (result as { idempotent_replay?: unknown } | null)?.idempotent_replay === true;
    return asTextContent({
      replayed: !again,
      id: input.id,
      response: result,
      ...(again ? { note: "A replay was already made under this idempotency_key, so nothing was sent again. response.new_event_id is that replay." } : {}),
    });
  } catch (err) {
    return asApiError(err);
  }
}

export async function handleInbox(input: { app?: string }, client: AnyHookClient) {
  try {
    const { apps } = await client.listApps();
    if (!apps.length) {
      return asErrorContent({
        error: "No apps in this account.",
        fix: "Use anyhook_apps_create with a name to create an inbox in this connected account, then give the sender its inboxAddress from anyhook_apps_list.",
      });
    }

    const app = input.app ? apps.find((a) => a.slug === input.app) : apps[0];
    if (!app) {
      return asErrorContent({
        error: `No app with slug '${input.app}'.`,
        available: apps.map((a) => a.slug),
        fix: "Pass one of the slugs in available as app, or leave app out for the first one.",
      });
    }
    // Older API deploys don't return addresses; surface that rather than fabricating
    // one here, the address format is owned by the server, not this client.
    if (!app.inboxAddress) {
      return asErrorContent({
        error: "This AnyHook server does not expose inbox addresses (self-hosted or outdated).",
        app: app.slug,
      });
    }

    return asTextContent({
      app: app.slug,
      inbox_address: app.inboxAddress,
      inbound_url: app.inboundUrl,
      note:
        "Any email sent to inbox_address becomes an event on this app (type email.received, " +
        "with from/to/subject and the full raw message). Read it with anyhook_events / anyhook_inspect.",
    });
  } catch (err) {
    return asApiError(err);
  }
}

export async function handleAppsList(input: { appSlug?: string } | undefined, client: AnyHookClient) {
  try {
    const result = await client.listApps();
    const apps = (result.apps ?? []) as unknown as Row[];
    if (input?.appSlug) {
      const app = apps.find((a) => a.slug === input.appSlug ||
        (Array.isArray(a.previousSlugs) && a.previousSlugs.includes(input.appSlug)));
      if (!app) {
        return asErrorContent({
          status: 404,
          error: `No app with slug '${input.appSlug}'.`,
          available: apps.map((a) => a.slug),
          fix: "Pass one of the slugs in available, or leave appSlug out to list them all.",
        });
      }
      return asTextContent({ app });
    }
    return asTextContent({ ...result, apps: apps.map(appLine) });
  } catch (err) {
    return asApiError(err);
  }
}

/**
 * MCP never hands the agent a destination signing secret. The API shows a new
 * one once to an API key (the user's own script) and to nobody else, so a tool
 * result is cleaned of it here, and the note says where the user gets it.
 */
function withoutSigningSecrets(result: unknown, client: AnyHookClient, lead = ""): unknown {
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value)
      .filter(([key, v]) => !((key === "signing_secret" || key === "new_signing_secret") && typeof v === "string" && v !== ""))
      .map(([key, v]) => [key, strip(v)]));
  };
  const cleaned = strip(result);
  if (JSON.stringify(cleaned) === JSON.stringify(result)) return result;
  const slug = (result as { app?: { slug?: unknown } } | null)?.app?.slug;
  const page = client.dashboardUrl(typeof slug === "string" ? `/dashboard/apps/${encodeURIComponent(slug)}` : "/dashboard/apps");
  return {
    ...(cleaned as Record<string, unknown>),
    note: `${lead}The destination's signing secret stays out of this conversation. The user gets it on ${page}: ` +
      "Rotate on the destination shows a new one once, to verify the AnyHook-Signature header with on the receiving server.",
  };
}

export async function handleAppsCreate(
  input: { name: string; source?: string; destinations?: { url: string }[] },
  client: AnyHookClient
) {
  try {
    const result = await client.createApp(input);
    return asTextContent(withoutSigningSecrets(result, client));
  } catch (err) {
    if (err instanceof AnyHookApiError && err.status === 409) {
      // The slug is made from the name, and one name makes one app: a retry of
      // a create that went through lands here, not on a second app.
      return asErrorContent({
        status: 409,
        error: "An app with this name's slug already exists in this account, so nothing was created.",
        fix: "If it is the one this call meant to create (a retry), keep using it: anyhook_apps_list shows its inbound URL. Otherwise choose another name.",
      });
    }
    return asApiError(err);
  }
}

export async function handleDestinationAdd(input: { appSlug: string; url: string }, client: AnyHookClient) {
  try {
    const result = await client.addDestination(input.appSlug, input.url);
    return asTextContent(withoutSigningSecrets(result, client, "New events reach this URL within about a minute. "));
  } catch (err) {
    return asApiError(err);
  }
}

/**
 * Fields a tool took once and no longer does. zod drops a key it does not know
 * without a word, so an old client, script or cached tool list sending one got
 * a success that had ignored it (secrets unset, the key unused). These tools
 * take their input as a `z.looseObject` and refuse such a field by name, with
 * where to do it instead. The refusal never repeats the value it was sent.
 */
const REMOVED_FIELDS = {
  anyhook_code_deploy: ["secrets"],
  anyhook_connect: ["provider_key", "target"],
} as const;

function removedFields(
  tool: keyof typeof REMOVED_FIELDS,
  input: object,
  detail: string,
  fix: string,
): ToolResult | null {
  const sent = REMOVED_FIELDS[tool].filter((field) => field in input);
  if (sent.length === 0) return null;
  const names = sent.join(" and ");
  return asErrorContent({
    error: "field_removed",
    detail: `${names} ${sent.length > 1 ? "were" : "was"} removed from ${tool}: ${detail}`,
    fix,
  });
}

/**
 * The provider's key goes from the user into the dashboard, never through the
 * agent: this hands over the app's page, where they paste it, creating the app
 * first when there is none.
 */
export async function handleConnect(
  input: { provider?: "stripe" | "github"; appSlug?: string },
  client: AnyHookClient
) {
  const removed = removedFields(
    "anyhook_connect",
    input,
    "a provider key no longer passes through the conversation. Nothing was connected or created.",
    input.appSlug
      ? `Ask the user to open ${client.dashboardUrl(`/dashboard/apps/${encodeURIComponent(input.appSlug)}#connect`)} ` +
        "and paste the key under \"Register this URL with Stripe or GitHub\"."
      : "Call anyhook_connect again with only provider (\"stripe\" or \"github\"): it returns the connect_url where the user " +
        `pastes the key. An existing app is connected from its page under ${client.dashboardUrl("/dashboard/apps")}.`,
  );
  if (removed) return removed;
  try {
    let slug = input.appSlug;
    let created: unknown;
    if (!slug) {
      const name = input.provider === "github" ? "GitHub" : "Stripe";
      try {
        created = await client.createApp({ name });
        slug = (created as { app?: { slug?: string } }).app?.slug;
      } catch (err) {
        // A second call (a retry, or asking again) finds the app the first one
        // made and hands over its page, rather than failing on the taken slug.
        if (!(err instanceof AnyHookApiError && err.status === 409)) throw err;
        slug = name.toLowerCase();
      }
      if (!slug) return asApiError(new Error("The new app came back without a slug."));
    }
    return asTextContent({
      ...(created ? { created: withoutSigningSecrets(created, client) } : {}),
      connect_url: client.dashboardUrl(`/dashboard/apps/${encodeURIComponent(slug)}#connect`),
      next:
        "Ask the user to open connect_url and paste a key under \"Register this URL with Stripe or GitHub\": a Stripe restricted key " +
        "with Webhook Endpoints = Write, or a fine-grained GitHub token with Webhooks = Read and write. AnyHook registers the app's " +
        "inbound URL at the provider, saves the signing secret it yields and turns on signature verification. The key goes from the " +
        "user to AnyHook, never through this conversation, and is not stored. anyhook_events shows the first event once it is connected.",
    });
  } catch (err) {
    return asApiError(err);
  }
}

export async function handleAppUndelivered(
  input: { appSlug: string; limit?: number; since?: string },
  client: AnyHookClient
) {
  try {
    const result = await client.listUndelivered(input.appSlug, input.limit ?? 50, input.since);
    return asTextContent(projectEvents(result as Row));
  } catch (err) {
    return asApiError(err);
  }
}

export async function handleCodeGet(input: { appSlug: string }, client: AnyHookClient) {
  try {
    return asTextContent(await client.getCode(input.appSlug));
  } catch (err) {
    return asApiError(err);
  }
}

export async function handleCodeDeploy(
  input: { appSlug: string; code: string; schedule?: string | null; enabled?: boolean },
  client: AnyHookClient
) {
  const removed = removedFields(
    "anyhook_code_deploy",
    input,
    "secret values no longer pass through the conversation. Nothing was deployed.",
    `Deploy again without secrets. The user sets them on ${client.dashboardUrl(`/dashboard/apps/${encodeURIComponent(input.appSlug)}#code`)} ` +
      "under Code, and the code reads them as env.NAME; anyhook_code_get lists the names set.",
  );
  if (removed) return removed;
  try {
    // Never secrets: the user sets those in the dashboard, and the code reads them as env.NAME.
    return asTextContent(
      await client.putCode(input.appSlug, { code: input.code, schedule: input.schedule, enabled: input.enabled })
    );
  } catch (err) {
    return asApiError(err);
  }
}

export async function handleCodeTest(input: { appSlug: string; event_id?: string; body?: unknown }, client: AnyHookClient) {
  try {
    return asTextContent(await client.testCode(input.appSlug, { event_id: input.event_id, body: input.body }));
  } catch (err) {
    return asApiError(err);
  }
}

export async function handleUsage(_input: unknown, client: AnyHookClient) {
  try {
    return asTextContent(await client.usage());
  } catch (err) {
    return asApiError(err);
  }
}

export async function handleAppReplayFailed(
  input: { appSlug: string; since?: string; limit?: number; dry_run?: boolean },
  client: AnyHookClient
) {
  try {
    const result = await client.replayFailedForApp(input.appSlug, {
      // A preview unless the caller says otherwise: one call can re-run a
      // hundred handlers, so the first answer shows what would go.
      since: input.since, limit: input.limit, ...(input.dry_run === false ? {} : { dry_run: true }),
    });
    // The API's own counts, as they are: `replayed: true` here once read as
    // success with nothing replayed, and hid `more` from the agent.
    return asTextContent({ appSlug: input.appSlug, ...(result as Record<string, unknown>) });
  } catch (err) {
    return asApiError(err);
  }
}


/**
 * Zero-config bootstrap: create a free ephemeral AnyHook account + endpoint
 * + API key in one call (no signup). The server upgrades itself to remote
 * mode in-session with the returned key.
 */
export async function handleQuickstart(
  input: { destination_url?: string; source?: string },
  apiBase: string
) {
  try {
    const res = await fetch(`${apiBase}/api/v1/quickstart`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": USER_AGENT },
      body: JSON.stringify(input ?? {}),
    });
    const body = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      return asErrorContent({
        status: res.status,
        ...body,
        error: body?.error ?? `quickstart failed (${res.status})`,
        fix: body?.fix ?? (res.status === 429
          ? "Too many trial inboxes from this network: wait a few minutes, or sign in at https://anyhook.net/mcp and create the inbox in an account."
          : "Try again shortly. To keep an inbox for longer than a trial, sign in at https://anyhook.net/mcp."),
      });
    }
    return asTextContent({
      ...body,
      mcp_note:
        "Give the sender inbound_url. AnyHook keeps receiving after this process exits. " +
        "This session is connected: list deliveries with anyhook_events, then read one payload with anyhook_inspect. " +
        "During the trial, keep the api_key in your MCP client's secret configuration as ANYHOOK_API_KEY to resume. " +
        "Keep the key out of chat replies and sender configuration. Give the owner claim_url privately before expires_at " +
        "to keep the same URL beyond the 7-day trial. Claiming revokes trial keys by default. " +
        "After claiming, sign in to hosted MCP with the claiming account or configure a new key from that account.",
    });
  } catch (err) {
    return asApiError(err);
  }
}
