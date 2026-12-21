# AnyHook

AnyHook is a hosted webhook inbox. Connect from claude.ai, ChatGPT or Claude Code with OAuth. There’s no server to run. Your inbox keeps receiving webhooks after you close the chat. Come back later to see what arrived.

![Example AnyHook recap of two webhooks received while chat was closed. The creation webhook for order #1042 was delivered (HTTP 200). The shipment webhook for order #1043 needs attention (HTTP 503).](https://raw.githubusercontent.com/gba3124/anyhook-mcp/main/packages/mcp/assets/webhook-inbox-hero.png)

## Receive webhooks between chats

1. Connect to `https://anyhook.net/mcp` and sign in. In the full AnyHook connection, ask **“Create a webhook inbox called order-updates and give me its URL.”** Give the returned inbound URL to the service sending webhooks.
2. Close the chat. An active hosted inbox keeps receiving. Later, reconnect the same AnyHook account and ask **“What arrived in order-updates in the last 24 hours, and which deliveries need attention?”**
3. Clients with an MCP prompt menu also offer **Catch up on webhook deliveries** (`webhook-inbox-catch-up`). Enter an app slug to narrow the recap. Stored-only events, confirmed forwarding and failures are reported separately. Ask for an event by ID when you want its payload.

On a team connection, the recap covers the selected workspace and requires event access. The Plugin connection reads existing inboxes. If you started with a seven-day trial over stdio, reconnect with the original `ANYHOOK_API_KEY` in your client's secret settings. Claim the endpoint before the trial expires to keep the URL.

## Forward webhooks to localhost

A public webhook URL that forwards to your machine, with no account:

```bash
npx -y anyhook-mcp listen 3000
```

```text
Webhook URL   https://in.anyhook.net/q-3fa9c1d2/listen
Forwards to   http://localhost:3000/

This URL is temporary and lasts until Nov 11. To keep it: https://anyhook.net/claim/...

Paste the URL into Stripe, GitHub or any webhook sender. Ctrl-C to stop.
While this is stopped, events are logged but not forwarded.

Connected. Waiting for events.
12:00:03  200  41 ms  invoice.paid
12:00:19  500  12 ms  invoice.paid  AnyHook retries on its schedule
```

- **The URL stays.** Restart the command and it is the same URL, so there is nothing to paste into the provider again.
- **Signatures verify.** Your server gets the bytes the provider sent, so `stripe.webhooks.constructEvent` and friends work as they do in production. A retry or replay keeps the provider's original timestamp, so a check that refuses old timestamps, like Stripe's default, needs a longer tolerance locally.
- **Nothing is lost when your laptop is shut.** Events are stored either way. A failed delivery is retried, and one that arrived while this was stopped can be replayed.

`listen 3000/api/webhooks` sets the path. With `ANYHOOK_API_KEY` set it uses that account, and `--app <slug>` picks the app. Needs Node 22 or newer.

It is for webhooks, not a general tunnel. The sender gets its answer from AnyHook, so your server's response goes to the event log rather than back to the sender. To expose a whole site, use ngrok or Cloudflare Tunnel.

## Already have an AnyHook account?

Connect the hosted endpoint instead of running anything: add `https://anyhook.net/mcp`
to claude.ai, ChatGPT, Claude Code, Codex or VS Code and sign in through the browser, no key
to copy. Steps for each app: <https://anyhook.net/mcp>.

## No account yet (local mode)

No API key needed to start:

```bash
claude mcp add anyhook -- npx -y anyhook-mcp
```

Then ask your agent to run **`anyhook_quickstart`**, it creates a free relay
endpoint + API key instantly (no signup), and this MCP session auto-connects.
All account tools (events, replay, apps) work immediately. The response includes
a `claim_url` to keep the endpoint permanently; unclaimed, it expires in 7 days.
It is a new endpoint, not an account you already have.

## What it does

Drop this MCP server into Claude Desktop / Cursor / Claude Code and your agent can:

- `anyhook_quickstart`, create a free seven-day inbox with no account; listed only without a key
- `anyhook_apps_list`, see every app in your AnyHook account with its inbound URL and its email address
- `anyhook_apps_create`, spin up a new app from a prompt
- `anyhook_destination_add`, forward an existing app's events to a URL
- `anyhook_connect`, send the user to the app's page, where they paste a Stripe key or GitHub token once: the webhook is registered at the provider and signature-checked from the first event (the key never passes through the chat and is not stored)
- `anyhook_events`, list recent events, filter by app / status, or with `needs_attention` only those that have not reached a destination: failed, held, still retrying, or logged while `listen` was stopped
- `anyhook_inspect`, pull a single event's headers and body (a long body in pages of `max_body_chars`)
- `anyhook_replay`, re-send a stored event to its destinations (outside the monthly quota, within a daily replay limit and the compute allowance; an event held for quota counts as new)
- `anyhook_usage`, the plan's limits and what the account has used of each, with when they reset
- `anyhook_replay_failed`, bulk-replay an app's failed events, oldest first (the last 24 hours and 50 per call by default, up to 100), saying when more are waiting. By default it only lists what it would replay; `dry_run: false` sends
- `anyhook_code_get`, read the code that runs on an app's events, the names of its secrets and the runs used this month
- `anyhook_code_deploy`, save a handler that runs on every event an app receives, in an isolated sandbox, and optionally on a cron schedule (Pro and Scale; secrets are set in the dashboard, never through the chat)
- `anyhook_code_test`, run the saved handler on a stored event or a body you give, and see its logs and return value (it counts as a run)
- `anyhook_mock`, generate a signed Stripe / GitHub / Slack payload for local handler testing (`store: true` without an account keeps it in memory for `anyhook_events` and `anyhook_inspect`)
- `anyhook_verify`, verify any incoming signature against your secret
- The `anyhook://providers` resource lists the providers `anyhook_mock` can generate, with their event types

Upgrading from 0.7: 0.8.0 merged four tools into others. The old names still work
in 0.8.0, though they are no longer listed, and the release after it removes them.

| Old name | Use instead |
|---|---|
| `anyhook_undelivered` | `anyhook_events` with `needs_attention: true` and `appSlug` |
| `anyhook_inbox` | `anyhook_apps_list`: every app carries its `inboxAddress` |
| `anyhook_providers` | the `anyhook://providers` resource |
| `anyhook_simulate` | `anyhook_mock` with `store: true` |

The inbound URL an app gives you accepts webhook POSTs and also answers provider
setup handshakes automatically: Meta's `GET` carrying `hub.mode=subscribe` gets its
`hub.challenge` echoed back, even before the app is configured, so the URL can be
registered in the Meta App Dashboard first and wired up after.

Two modes:

| Mode | When | What works |
|---|---|---|
| **remote** | `ANYHOOK_API_KEY` is set | All tools above, live against your AnyHook account |
| **local** | No API key | Provider toolkit (`anyhook_mock`, `anyhook_verify`) + an in-memory store `anyhook_mock` can keep events in. Useful for trying it out before signing up. |

---

## Quick start

```bash
npm install -g anyhook-mcp
# or run without installing
npx -y anyhook-mcp
```

Get an API key from <https://anyhook.net/dashboard/settings>. Keys start with `ahk_live_`.

---

## Install in Claude Desktop

Edit `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "anyhook": {
      "command": "npx",
      "args": ["-y", "anyhook-mcp"],
      "env": {
        "ANYHOOK_API_KEY": "ahk_live_xxxxxxxx"
      }
    }
  }
}
```

Restart Claude Desktop. The tools appear under the hammer icon.

---

## Install in Cursor

Open `Settings → MCP → Add new MCP server`. Or edit `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "anyhook": {
      "command": "npx",
      "args": ["-y", "anyhook-mcp"],
      "env": {
        "ANYHOOK_API_KEY": "ahk_live_xxxxxxxx"
      }
    }
  }
}
```

---

## Install in Claude Code

```bash
claude mcp add anyhook -e ANYHOOK_API_KEY=ahk_live_xxxxxxxx -- npx -y anyhook-mcp
```

Or add the same `mcpServers` entry to your project's `.mcp.json`.

---

## Remote endpoint (no local process)

The same server is hosted at `https://anyhook.net/mcp` (streamable HTTP,
stateless). Claude Code, claude.ai, ChatGPT, Codex and VS Code sign in through the
browser (OAuth), no key to copy: <https://anyhook.net/mcp> has the steps for
each. Any other client sends `Authorization: Bearer ahk_live_...` with a key
from the dashboard:

```json
{ "mcpServers": { "anyhook": { "url": "https://anyhook.net/mcp", "headers": { "Authorization": "Bearer ahk_live_..." } } } }
```

The endpoint has no `anyhook_quickstart`: that tool exists only in local mode.

---

## Local-only mode (no account needed)

Skip the env var:

```json
{
  "mcpServers": {
    "anyhook": {
      "command": "npx",
      "args": ["-y", "anyhook-mcp"]
    }
  }
}
```

The agent gets `anyhook_mock` (with `store: true` to keep the event in memory), `anyhook_verify`, `anyhook_events` (against memory store), and `anyhook_inspect` (against memory store). Useful for "generate me a signed Stripe `payment_intent.succeeded` and POST it to localhost:3000" flows during local dev.

---

## Example conversations

**Triage a failing endpoint:**

> "Show me undelivered events for the `stripe-prod` app from the last hour, then replay them."

The agent calls `anyhook_events` with `needs_attention`, then `anyhook_replay_failed`, which first lists what it would replay and sends once called with `dry_run: false`.

**Create an app for a new integration:**

> "Make a new AnyHook app called `replicate-video-jobs`, source `generic`, point it at `https://my-app.vercel.app/api/replicate-callback`."

Calls `anyhook_apps_create`, returns the inbound URL you paste into Replicate.

**Sanity-check a signature failure:**

> "Here's an inbound payload from Stripe that AnyHook is rejecting. Verify the signature manually with secret `whsec_xxx`."

Calls `anyhook_verify` with the supplied headers + body + secret and returns `valid`, with what to check when it is false.

**Mock a webhook for local testing:**

> "Generate a Stripe `payment_intent.succeeded` event and POST it to <http://localhost:3000/api/webhooks/stripe>."

Calls `anyhook_mock` with `targetUrl` set; returns the request that was sent + your handler's response.

---

## Environment variables

| Var | Required | Default | Purpose |
|---|---|---|---|
| `ANYHOOK_API_KEY` | for remote mode | - | `ahk_live_*` from <https://anyhook.net/dashboard/settings> |
| `ANYHOOK_API_BASE` | no | `https://anyhook.net` | Override the API base URL |

---

## Why this is interesting

AI agents have been blind to their own webhook infrastructure. They can write the integration code, but once an event misbehaves in production they can't see it, you tell them what happened. With this MCP server, Claude / Cursor can read the actual event log, replay deliveries, debug signature failures, and even spin up new apps. It closes the loop between writing webhook code and operating it.

---

## License

Apache-2.0 © AnyHook
