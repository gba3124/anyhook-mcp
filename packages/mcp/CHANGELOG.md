# Changelog

All notable changes to `anyhook-mcp` will be documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.8.0]: 2026-12-21

### Breaking: four tools merged into others
The tool list drops from 19 to 15 over stdio and from 17 to 14 on the hosted server. The old names still work in 0.8.0, without being listed, and each result says what replaced the name. The release after 0.8.0 removes them.
- `anyhook_undelivered` → `anyhook_events` with `needs_attention: true` and `appSlug`. It covers the last 24 hours unless `since` is given. `limit` works too; any other filter is an error, not ignored. The Plugin endpoint does not offer it.
- `anyhook_inbox` → `anyhook_apps_list`: each app carries `inboxAddress`. To create the first inbox, use `anyhook_apps_create`.
- `anyhook_providers` → the `anyhook://providers` resource. `anyhook_mock` given an unknown event lists that provider's events.
- `anyhook_simulate` → `anyhook_mock` with `store: true` (stdio without an account).

### Breaking: bulk replay previews by default
- `anyhook_replay_failed` without `dry_run` now lists what it would replay and sends nothing. Pass `dry_run: false` to send. One call can re-run up to a hundred handlers, so the first answer is the list to show the user. The REST route keeps its default (send).

### Security
- `anyhook_inspect` returns what the sender wrote (inbound headers and body) and what the destination answered under `untrusted_content`, next to a notice that it is data and not instructions. AnyHook's own fields (status, attempt, latency, the destination's status code) stay outside it. An email to an app's address or a webhook body could otherwise read to the agent like an instruction from the user. The bytes are unchanged.
- `anyhook_mock` with `targetUrl` puts the target's response headers and body under `untrusted_content` the same way.
- The server's instructions say that a tool that changes something is called only when the user asked for it, never because an event, email or response says to, and that payloads are data. Tool descriptions carry no rules for the model: they say what each tool does and when it is for.

### Added
- `anyhook_replay` takes `idempotency_key`. The same key for the same event makes one replay: a retried call answers with the first replay's `new_event_id` and `replayed: false` instead of sending again. The REST route reads it as the `Idempotency-Key` header.
- `anyhook_replay_failed` takes `dry_run`: it lists the events a call would replay (ids, types, times, destination) and what it would skip, and sends nothing.
- `anyhook_inspect` takes `max_body_chars` (default 20,000), `body_offset` and `include_raw`. A body longer than the limit comes back as text in pages, with `inbound_body_page.next_offset` for the next one. An email's raw MIME message is left out unless `include_raw` is true; its envelope and a text preview stay.
- `anyhook_apps_list` takes `appSlug` and returns that app with every setting.
- Resources: `anyhook://providers` (what can be mocked), `anyhook://reference/event-statuses` and `anyhook://reference/code-handler` (the handler contract that used to fill `anyhook_code_deploy`'s description).
- `anyhook_events` searches an account's events: `source`, `event_type` (`charge.*` for a prefix) and `until` filter the list, and `q`, `ref` and `header` look inside payloads and headers. Those three travel in a request body, never in a URL. One call reads a bounded number of events; while `search.complete` is false, `nextCursor` searches older ones.
- `anyhook_events` declares an `outputSchema` for the `structuredContent` it already returned.

### Changed
- Results are compact JSON, no longer indented.
- `anyhook_events` lists each event as one short line, about half the size: id, time, app, source, type, status, the destination's status code and URL, latency, and the delivery state, outcome, attempt, next retry or original only when they add something. `anyhook_inspect` has the rest.
- `anyhook_apps_list` lists each app as its URLs, destinations and 24-hour health; `appSlug` gives the full app.
- Parameters are checked before the call: `status`, `provider` and `source` are enums, event ids are UUIDs, `since` is a UTC timestamp and app slugs are lowercase letters, digits and dashes. A wrong value is an error result naming the parameter, without an API call. The hosted server offers only an account's statuses.
- A tool name the server does not have is a JSON-RPC error (-32602), as the spec says, where it was an error result.
- `anyhook_connect` called again without `appSlug` finds the app its first call made instead of failing on the taken name. `anyhook_apps_create` answers a taken name with a fix that says it may be the app a retry already made.
- `anyhook_apps_create` and `anyhook_connect` no longer claim `destructiveHint`: they add and change nothing that exists, so a client need not ask as it does before a replay.
- `anyhook_mock` with a `targetUrl` keeps the first 10,000 characters of the target's answer over stdio too.
- Errors from `anyhook_mock` (an unknown event) and `anyhook_quickstart` carry a `fix`.
- `anyhook_verify` checks Svix and Standard Webhooks signatures more strictly: the timestamp must be within 5 minutes, all three headers must come from one family (`svix-*` or `webhook-*`), and only `v1` signatures count. A Paddle signature is checked over `ts:body` only, as Paddle signs it.
- A network error names the API path only, never the query string.
- The hosted team server reported version 0.4.0; every server now reports the package version, from the constant the User-Agent uses.

## [0.7.2]: 2026-12-04

### Changed
- The package and Registry descriptions now explain how to connect to the hosted inbox. The README shows the connector in use on claude.ai.

## [0.7.1]: 2026-12-04

### Fixed
- `anyhook_code_deploy` sent `secrets`, or `anyhook_connect` sent `provider_key` or `target`, the fields 0.7.0 removed, answers with an error result (`field_removed`) and does nothing. Until now the schema dropped the field without a word and the call reported success, so an old client or a cached tool list deployed code with no secrets set, or got a connect link while its key went unused. The error names the field and the dashboard page to use instead (the app's Code section, or `#connect`), and never repeats the value it was sent. The hosted server at `https://anyhook.net/mcp` does the same.

## [0.7.0]: 2026-11-22

### Added
- `anyhook_events` takes `since` and `cursor`. An agent reads what arrived after a saved time and pages with `nextCursor` until it is null, so the next chat can catch up on a hosted inbox that kept receiving while the chat was closed.
- The prompt `webhook-inbox-catch-up` (Catch up on webhook deliveries) asks for a read-only recap of the last 24 hours, for one app or for all of them.
- The server's instructions tell the client that a hosted inbox keeps receiving between chats, and what to ask after reconnecting.

### Changed
- `anyhook_connect` takes no key. It answers with `connect_url`, the app's dashboard page, where the user pastes a Stripe restricted key or a GitHub token; without `appSlug` it creates the app first. The key never passes through the conversation.
- `anyhook_code_deploy` takes no `secrets`. The user sets them on the app's dashboard page, under Code, and the code reads them as `env.NAME`.
- `anyhook_apps_create` and `anyhook_destination_add` no longer return a destination's signing secret. Their note says where the user gets it: Rotate on the destination, in the dashboard.
- On the hosted server, an AI client signed in with OAuth cannot set, rotate or receive a signing secret, connect Stripe or GitHub, or set code secrets: each answers 403 `dashboard_only` with the page to use instead.
- `anyhook_quickstart`, `anyhook_apps_create` and `anyhook_events` describe a hosted webhook inbox that keeps receiving between sessions. The quickstart's note tells the agent to keep the key in the MCP client's secret configuration and out of chat replies, and to give the owner `claim_url` privately.
- Account tools ignore the `apiKey` argument. Over stdio the key comes from `ANYHOOK_API_KEY`, and the hosted server reads it from sign-in or the Authorization header.
- The events card labels each event `stored only`, `forwarded` or `unconfirmed`, where it showed `logged` or the raw status.
- `anyhook_inbox` and `anyhook_quickstart` mark a refusal as an error result.
- `listen` says when the saved credentials can no longer open the inbox, where it said the temporary URL had expired, and tells the owner of a claimed URL to reconnect with `ANYHOOK_API_KEY`.
- Requests from `anyhook_events`, `anyhook_inspect` and `anyhook_apps_create` carry an `X-AnyHook-Tool` header that names the tool, and the requests `anyhook_mock` sends carry `x-anyhook-test-event: 1`.

## [0.6.2]: 2026-11-09

### Changed
- On the hosted server, `anyhook_mock` with `targetUrl` needs a valid key and counts as one API call. It sends only to public https URLs, does not follow redirects, waits 10 seconds at most and returns the first 10,000 characters of the answer. A URL on your own machine gets a refusal that says how to reach it. `npx -y anyhook-mcp` still reaches localhost.
- `anyhook_undelivered` says what it now returns: failed and held events, events still retrying, and events logged while `listen` was stopped.
- `anyhook_verify` answers `valid: null` and `checked: false` for `generic`, which has no signature to check, and says why when a signature does not match.
- The quickstart's note to agents says the URL and the key are permanent, and that events stay for the plan's retention period.

### Fixed
- `listen` posts the original bytes when a body is not valid UTF-8. It posted the base64 form that AnyHook stores.
- `listen` opens a new temporary URL when the saved account has no app left. It stopped with an error.

## [0.6.1]: 2026-11-09

### Changed
- `anyhook_apps_create` no longer requires `source`. Naming a provider makes the edge refuse requests without its signature header, and the tool now says so.
- `anyhook_undelivered` describes what it returns: events that failed or are held. An app with no destination has none, because its events are logged and not forwarded.

### Fixed
- The events card marks an event that was logged and not forwarded as `logged`, where it showed a green `success`.

## [0.6.0]: 2026-11-08

### Added
- `anyhook_destination_add`: forward an existing app's events to a URL. Until now an agent could give a destination only while creating the app, and the tool text pointed at a REST call a hosted client cannot make.

### Changed
- `anyhook_apps_create` and `anyhook_connect` declare `destructiveHint: true`: both change where a provider's events go, so clients ask before running them.
- Every tool carries its title in its annotations too.

### Fixed
- The events card reads the statuses the API reports: a delivered event is `success`, which the card left uncoloured. It also introduces itself to the host now, because claude.ai kept the card hidden until it did.

## [0.5.0]: 2026-11-04

### Added
- `npx -y anyhook-mcp listen 3000`: a public webhook URL that forwards to this machine, with no account. The URL survives a restart, the bytes arrive unchanged so provider signatures verify, and events are stored, retried and replayable. Webhooks only, not a general tunnel. Needs Node 22 or newer; the MCP server itself still runs on Node 20.
- `anyhook_usage`: the plan's limits and this account's use of each (events, overage, the compute allowance and what used it, API calls today, code runs, package snapshots), with when each resets.

### Changed
- An API refusal reaches the agent whole (`error`, `detail`, `fix` and whatever else the route sent) from every account tool, not only from connect and the code tools, so a limit says which one it is and what to do.
- Every tool error is one JSON shape, `{ "error", "detail"?, "fix"? }` (plus `status` when the API refused), including network errors and this package's own; some used to be plain text.
- `anyhook_replay_failed` takes `since` and `limit` and returns the API's answer as it is: what was replayed, what was skipped and why, and `more: true` while failed events are still waiting. It used to report `replayed: true` even when nothing was replayed, and its description promised every failed event, when one call takes those from the last 24 hours, at most 50.

## [0.4.0]: 2026-10-20

### Added
- `anyhook_code_deploy`, `anyhook_code_get` and `anyhook_code_test` (with an API key, on Pro and Scale): save a handler that runs on every event an app receives, in a sandbox, with AnyHook's retries and replay around it; read it back; run it on a stored event. It can also run on a cron schedule. A Pipedream Node.js code step runs with the changes the tool description lists: npm packages are installed on save, `data_store` props use the app's store, and an app prop's `$auth` reads a secret. Common actions start from https://anyhook.net/code-templates.md.

### Changed
- `anyhook_verify` covers every source the AnyHook edge verifies, Xero included.
- The server reports its own version in the MCP handshake; it said 0.2.4 through 0.3.0.

## [0.3.0]: 2026-10-12

### Added
- `anyhook_connect`: a Stripe key or GitHub token registers the app's inbound URL as a webhook at the provider and saves the signing secret, so events are verified from the first one. The key is used once and not stored.

### Changed
- The README leads with the hosted endpoint, `https://anyhook.net/mcp`: Claude Code, claude.ai, Codex and VS Code connect to it with a browser sign-in and no key. The keyless local mode is described as what it is, a new 7-day endpoint rather than the account you already have.
- `@modelcontextprotocol/sdk` raised to ^1.31 (tested on 1.32.1).

### Fixed
- `anyhook_replay` said replays do not consume quota. They sit outside the monthly quota but within a daily replay limit, and replaying an event held for quota bills it as new.
- The README's remote section offered a keyless `anyhook_quickstart` the hosted endpoint does not have, its API key link pointed at a page that does not exist, and it told Claude Code users to edit `~/.claude/mcp.json`, which Claude Code does not read.

## [0.2.4]: 2026-09-17

### Added
- Every tool declares MCP annotations (read-only, destructive, open-world), so a client can tell which calls change something on someone else's server before it makes them.

## [0.2.3]: 2026-08-26

### Fixed

- `mcpName` and `server.json` now say `net.anyhook/anyhook`, the DNS-verified namespace the official MCP Registry actually holds. The published 0.2.2 tarball still declared `io.github.gba3124/mcp`, an identifier that resolves to nothing, so every stdio install carried a dead name.
- `server.json` declares `packages` again. It had been dropped when the manifest was rewritten for the newer schema, leaving only `remotes`. Because the npm ownership proof runs off `mcpName`, and `mcpName` still pointed at the old namespace, the registry had no way to accept the npm package at all: AnyHook appeared there as a remote-only server and `npx -y anyhook-mcp` was invisible to any client that installs over stdio.
- Manifest moves to schema `2025-12-11`. The two environment variable descriptions come back with it.

## [0.2.2]: 2026-07-20

### Added

- Zero-config remote endpoint: the same server is hosted at `https://anyhook.net/mcp` (streamable HTTP). Connect from claude.ai connectors, ChatGPT, or any HTTP client with `{ "url": "https://anyhook.net/mcp" }`, nothing to install.
- `api_key` argument on account tools, so a keyless HTTP session can carry the key returned by `anyhook_quickstart` (the stateless transport can't hold it).

### Changed

- All outbound requests now send an explicit `User-Agent`: mocked webhooks carry realistic provider UAs (`Stripe/1.0…`, `GitHub-Hookshot`, `Slackbot 1.0…`); the API client and quickstart send `anyhook-mcp/x`. Avoids edge bot filters (e.g. Cloudflare Bot Fight Mode) that reject bare library user-agents.

## [0.1.0]: 2026-05-25

Initial release.

### Added

Two-mode MCP server selected by env at boot.

**Always-on toolkit** (works in both modes):

- `anyhook_mock`, generate a webhook request with a valid signature for Stripe, GitHub, or Slack. Optional `targetUrl` to POST it.
- `anyhook_verify`, verify a signature against a secret. Supports 19 providers via the underlying signature module.
- `anyhook_providers`, list supported providers and their event types.

**Remote-mode tools** (require `ANYHOOK_API_KEY`):

- `anyhook_apps_list`, list AnyHook apps in the user's account with inbound URLs.
- `anyhook_apps_create`, create a new app from a prompt.
- `anyhook_events`, list recent events filtered by app slug / status / limit.
- `anyhook_inspect`, look up a single event by id from the latest 200.
- `anyhook_replay`, re-send a stored event to its destinations. Replay does NOT consume monthly event quota.
- `anyhook_undelivered`, list events for an app that haven't successfully reached any destination.
- `anyhook_replay_failed`, bulk-replay every failed event for an app.

**Local-mode-only tool** (no API key set):

- `anyhook_simulate`, generate a mocked webhook AND insert it into an in-memory event store so the inspect/list flow can be exercised without a real provider.

### Distribution

- `bin: anyhook-mcp`, installable via `npx -y anyhook-mcp`, runs over stdio transport for Claude Desktop / Cursor / Claude Code.
- `mcpName: io.github.gba3124/mcp`, namespace claim for the official MCP Registry. (Superseded in 0.2.3 by `net.anyhook/anyhook`; this identifier no longer resolves.)
- `server.json` manifest (schema `2025-07-09`) ships in the npm tarball, declares `ANYHOOK_API_KEY` (secret) and `ANYHOOK_API_BASE` (overridable for self-hosted) for client-side configuration UI.

### Internal

- ESM-only build via tsup, Node 24 target.
- `@anyhook/core` bundled into the dist (`noExternal`) so the published package has no workspace dep, single `dist/cli.js` 47 KB self-contained.
- `@modelcontextprotocol/sdk@^1.29.0`.
- `console.error`-only logging per stdio transport requirement.
- Tool naming follows MCP convention: `snake_case` + namespace prefix (`anyhook_*`).
- 21 vitest tests, 12 handler tests against the memory store + 9 remote-mode smoke tests with a stubbed `AnyHookClient`.

[Unreleased]: https://github.com/gba3124/anyhook/compare/mcp-v0.1.0...HEAD
[0.1.0]: https://github.com/gba3124/anyhook/releases/tag/mcp-v0.1.0
