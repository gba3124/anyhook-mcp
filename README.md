# AnyHook

AnyHook is a hosted webhook inbox. Connect from claude.ai, ChatGPT or Claude Code with OAuth. There’s no server to run. Your inbox keeps receiving webhooks after you close the chat. Come back later to see what arrived.

![Example AnyHook recap of two webhooks received while chat was closed. The creation webhook for order #1042 was delivered (HTTP 200). The shipment webhook for order #1043 needs attention (HTTP 503).](packages/mcp/assets/webhook-inbox-hero.png)

Add `https://anyhook.net/mcp` as a connector and sign in to AnyHook. Ask “What arrived overnight, and what needs attention?”

| Package | npm | What it is |
|---------|-----|------------|
| [`anyhook-mcp`](packages/mcp) | [![npm](https://img.shields.io/npm/v/anyhook-mcp)](https://www.npmjs.com/package/anyhook-mcp) | Connect to AnyHook over stdio, inspect events and replay deliveries |
| [`anyhook-verify`](packages/verify) | [![npm](https://img.shields.io/npm/v/anyhook-verify)](https://www.npmjs.com/package/anyhook-verify) | Verify `AnyHook-Signature` headers on your server (HMAC-SHA256, retry-safe) |
| `@anyhook/core` | not published | Shared internals (signature logic, provider fixtures), bundled into the two above |

## Forward webhooks to localhost

```bash
npx -y anyhook-mcp listen 3000
```

Prints a public webhook URL and forwards every event to that port, with no
account. The URL survives a restart, and your server gets the bytes the provider
sent, so signatures verify. Webhooks only: details in
[`packages/mcp`](packages/mcp#forward-webhooks-to-localhost).

## Starter receivers

Need a server that answers 200? [`examples/`](examples) has one-click Vercel
receivers for [Stripe](examples/stripe), [Shopify](examples/shopify),
[GitHub](examples/github) and [any other sender](examples/generic). Each
checks the signature, dedupes on the event id, and walks you from deploy to
"Delivered · 200" in AnyHook.

## Connect an agent

Already have an AnyHook account? Add `https://anyhook.net/mcp` to Claude Code,
claude.ai, ChatGPT, Codex or VS Code and sign in through the browser, no key to copy.
Steps for each app, Cursor included: <https://anyhook.net/mcp>.

No account yet? Run the package locally:

```json
{ "mcpServers": { "anyhook": { "command": "npx", "args": ["-y", "anyhook-mcp"] } } }
```

Its `anyhook_quickstart` tool makes a live webhook endpoint and key without an
account (7-day TTL, claimable into a free account later). That endpoint is new,
not an account you already have. From there the agent creates apps, reads and
inspects events, replays failures, and mocks or verifies signed payloads.

Prefer plain HTTP? The same bootstrap is one curl:

```bash
curl -X POST https://anyhook.net/api/v1/quickstart
```

## Development

pnpm workspace. Node 20+.

```bash
pnpm install
pnpm test    # vitest across all packages
pnpm build   # tsup
```

The hosted relay itself (ingress, forwarder, dashboard) is a separate closed-source service — this repo is the client tooling. API reference: [openapi.json](https://anyhook.net/openapi.json) · agent docs: [llms.txt](https://anyhook.net/llms.txt) · pricing: [pricing.md](https://anyhook.net/pricing.md) · MCP setup: [anyhook.net/mcp](https://anyhook.net/mcp)

## License

Apache-2.0
