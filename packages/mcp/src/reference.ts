/**
 * Reference text an agent reads when it needs it, as MCP resources, instead of
 * carrying it in every tool description on every turn. A tool description
 * points here in one clause ("the anyhook://… resource has …").
 */
import { listEvents, listProviders } from "@anyhook/core/mock";

export const PROVIDERS_URI = "anyhook://providers";
export const EVENT_STATUSES_URI = "anyhook://reference/event-statuses";
export const CODE_HANDLER_URI = "anyhook://reference/code-handler";

/** What anyhook_mock can generate, per provider. */
export function providersCatalog() {
  return { providers: listProviders().map((provider) => ({ provider, events: listEvents(provider) })) };
}

export const EVENT_STATUSES_REFERENCE = `# AnyHook event statuses

An event's status says where its delivery stands. deliveryState says what the
destination's answer showed.

## status (account)

- queued: received and waiting for its first delivery attempt.
- success: done. With a destination, it answered 2xx (deliveryState "forwarded").
  With no destination the event is stored for reading and nothing was sent
  (deliveryState "stored"). "unknown" means AnyHook has no answer to show.
- retrying: an attempt failed in a way worth retrying (5xx, 408, 429, a network
  error); AnyHook tries again on its retry ladder until the plan's attempts run out.
- failed: delivery stopped: a 3xx or 4xx answer, the attempts ran out, the
  destination was removed, or the compute allowance could not pay for another
  attempt. Replay it once the destination is fixed.
- rejected: AnyHook refused it (a bad sender signature, a blocked destination
  URL). It never reached a destination and can never be replayed.
- circuit_open: held because the destination kept failing and its circuit
  breaker opened, or it was switched off, or the code handler hit its limit.
  Replayable after the destination recovers.
- quota_exceeded: held past the plan's monthly quota or daily replay limit.
  Replayable after an upgrade or once the limit resets.

## status (the stdio package's local store, without an account)

- received, forwarded, failed, retrying: what happened to a simulated event.

## deliveryState

- stored: logged with no destination; nothing was sent.
- forwarded: the destination answered 2xx.
- pending: still queued, retrying or held.
- failed, rejected: as the status.
- unknown: success without an answer AnyHook can show.

Delivery is at least once: a handler can receive the same event more than once.
X-AnyHook-Delivery carries the event id, the same on every retry; a replay is a
new event with a new id, so deduplicate on the sender's own event id too.
`;

export const CODE_HANDLER_REFERENCE = `# AnyHook code handlers

A code handler is an ES module that runs in a sandboxed Node.js on every event
the app receives, with AnyHook's retries and replay around it.

## Shape

    export default async function (event, { env, store }) {
      // ...
    }

- event: { method, headers, body, raw_body, delivery_id, attempt }. method is
  always POST; the query string, path and caller IP are not kept.
- env: the secrets the user set on the app's dashboard page, under Code
  (env.NAME). A key written into the code itself is returned by anyhook_code_get.
- store: the app's own key-value state between events:
  store.get(key), store.set(key, value, { ttl }), store.has(key),
  store.delete(key), store.keys().
- Throwing fails the delivery, which AnyHook retries. Console output and the
  return value are stored as that delivery's response.

## Pipedream code steps

A Pipedream Node.js code step also runs as it is:

    export default defineComponent({ async run({ steps, $ }) {} })

- steps.trigger.event is the same event as above. A step that reads query,
  path, url or client_ip needs changing.
- $.export and $.flow.exit work. @pipedream/platform is a stand-in.
- Every data_store prop is the app's one store.
- An app prop's this.<prop>.$auth.<field> reads the secret <APP>_<FIELD>; any
  other prop reads the secret named after it (channelId reads CHANNEL_ID).

## Packages

npm packages the code imports are installed on deploy. Pin a version as
"pkg@1.2.3", as Pipedream does. A new package list usually takes seconds; a
large one a few minutes.

## Schedules

A handler can also run on a cron schedule: five fields, UTC unless prefixed
CRON_TZ=Area/City, e.g. "*/15 * * * *". Each firing arrives as an
anyhook.schedule event and counts as a run. Only on an app that does not verify
a sender's signature.

## Limits

Pro and Scale. Runs are capped per month with no overage; retries, test runs
and schedule firings each count. Each run and package install is charged to the
monthly compute allowance. A retry of an event whose code already succeeded is
answered without running it again; that means fewer duplicates, not exactly once.

## Templates

Slack, email, Google Sheets, Notion, Claude and more:
https://anyhook.net/code-templates.md
`;
