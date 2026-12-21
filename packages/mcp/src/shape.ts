/**
 * What a listing hands an agent: each row reduced to what it needs to decide
 * the next step. Shared by the stdio and hosted servers (tools.ts) and the
 * hosted workspace server (src/lib/workspace-mcp.ts), so all three read alike.
 */

export type Row = Record<string, unknown>;

/** The longest event type a listing repeats: it is the sender's to choose. */
const EVENT_TYPE_CHARS = 120;

/**
 * One event as a listing shows it to an agent: what arrived, where it stands
 * and whether anyone has to act, and nothing that is null, false or repeated
 * on every row. About half the API's summary; the events card reads
 * the same names (id, createdAt, eventType, source, status, deliveryState,
 * outboundStatus). Anything else is one anyhook_inspect away.
 */
export function eventLine(e: Row): Row {
  const type = typeof e.eventType === "string" && e.eventType.length > EVENT_TYPE_CHARS
    ? `${e.eventType.slice(0, EVENT_TYPE_CHARS)}…` : e.eventType;
  const line: Row = {
    id: e.id,
    createdAt: e.createdAt ?? e.receivedAt,
    app: e.appName,
    source: e.source,
    eventType: type,
    status: e.status,
    // Says more than status only for a success: stored, forwarded or unknown.
    deliveryState: e.status === "success" ? e.deliveryState : undefined,
    // "HTTP 200" next to outboundStatus 200 says nothing new; "Timed out" does.
    outcome: e.outcome === `HTTP ${e.outboundStatus}` ? undefined : e.outcome,
    outboundStatus: e.outboundStatus,
    destination: e.outboundUrl,
    latencyMs: e.latencyMs,
    attempt: typeof e.attempt === "number" && e.attempt > 1 ? e.attempt : undefined,
    nextRetryAt: e.nextRetryAt,
    replayOf: e.isReplay ? e.replayOf : undefined,
  };
  return Object.fromEntries(Object.entries(line).filter(([, v]) => v !== null && v !== undefined && v !== ""));
}

/** A listing's page with each event reduced to eventLine, everything else as it came. */
export function projectEvents<T extends Row>(page: T): T {
  return Array.isArray(page.events)
    ? { ...page, events: (page.events as unknown[]).map((e) => (e && typeof e === "object" ? eventLine(e as Row) : e)) }
    : page;
}

/**
 * An app as the list shows it: where it receives, where it sends and whether
 * that works. The full row (delivery controls, header names, every health
 * counter) is anyhook_apps_list with appSlug.
 */
export function appLine(app: Row): Row {
  const health = app.health && typeof app.health === "object" ? app.health as Row : null;
  const destinations = Array.isArray(app.destinations) ? app.destinations as Row[] : [];
  const line: Row = {
    slug: app.slug,
    name: app.name,
    source: app.source,
    isActive: app.isActive,
    inboundUrl: app.inboundUrl,
    inboxAddress: app.inboxAddress,
    legacyInboundUrls: Array.isArray(app.legacyInboundUrls) && app.legacyInboundUrls.length ? app.legacyInboundUrls : undefined,
    destinations: destinations.map((d) => Object.fromEntries(Object.entries({
      url: d.url,
      enabled: d.enabled,
      has_signing_secret: d.has_signing_secret,
      signing_secret_hint: d.signing_secret_hint,
    }).filter(([, v]) => v !== undefined))),
    health: health ? {
      breakerState: health.breakerState ?? undefined,
      success24h: health.success24h,
      failed24h: health.failed24h,
    } : undefined,
    createdAt: app.createdAt,
  };
  return Object.fromEntries(Object.entries(line).filter(([, v]) => v !== undefined && v !== null));
}
