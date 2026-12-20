/**
 * Remembers which events this server has already handled, so a retry or a
 * replay of the same event gets a 200 without running your code twice.
 *
 * This copy lives in memory. Each server instance has its own, and a redeploy
 * or a cold start empties it. That is enough to watch deduplication work, not
 * to rely on. For production, replace these two functions with a unique
 * insert in your database and treat "already there" as a duplicate:
 *
 *   INSERT INTO processed_webhooks (id) VALUES ($1) ON CONFLICT DO NOTHING
 */
const MAX_IDS = 10_000;
const seen = new Set<string>();

export function alreadyProcessed(id: string): boolean {
  return seen.has(id);
}

export function markProcessed(id: string): void {
  seen.add(id);
  if (seen.size > MAX_IDS) {
    const oldest = seen.values().next().value;
    if (oldest !== undefined) seen.delete(oldest);
  }
}
