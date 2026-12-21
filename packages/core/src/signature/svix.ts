/**
 * How a Svix signature is read, shared by the edge's verifier (this package)
 * and the forwarder that signs it again on each attempt (AnyHook's
 * lib/sender-resign, which imports this file). One reading in both places, so
 * a request cannot pass the edge on one tuple and be signed again as another.
 *
 * Pure and dependency-free: it runs in a Cloudflare Worker and in Node.
 */

/** Svix, Clerk and Resend send svix-*; Standard Webhooks senders send webhook-*. */
export const SVIX_FAMILIES = [
  { id: "svix-id", timestamp: "svix-timestamp", signature: "svix-signature" },
  { id: "webhook-id", timestamp: "webhook-timestamp", signature: "webhook-signature" },
] as const;
export type SvixFamily = (typeof SVIX_FAMILIES)[number];

/** Svix's libraries refuse a timestamp more than 5 minutes from now, either way. */
export const SVIX_TOLERANCE_S = 300;

/** Unix seconds as senders write them: digits only, no sign, no fraction. */
const SECONDS = /^\d{1,12}$/;

export type SvixTuple = {
  id: string;
  timestamp: string;
  /** The base64 values of every "v1," entry; other version labels are ignored. */
  signatures: string[];
  /** Every family the request carried, all with this id, timestamp and signature. */
  families: SvixFamily[];
};

/**
 * The one Svix tuple a request carries, or null. A request may carry one
 * family, or both with the same id, timestamp and signature header. A family
 * with only some of its three headers, or two families that disagree, could
 * pass a check on one tuple and be read as another, so it is no tuple at all.
 * `get` returns null or undefined for an absent header; an empty value counts
 * as present.
 */
export function readSvix(get: (name: string) => string | null | undefined): SvixTuple | null {
  const families: SvixFamily[] = [];
  for (const family of SVIX_FAMILIES) {
    const present = [family.id, family.timestamp, family.signature].filter((name) => get(name) != null).length;
    if (present === 0) continue;
    if (present < 3) return null;
    families.push(family);
  }
  const [first, ...rest] = families;
  if (!first) return null;
  const tuple = (f: SvixFamily) => [get(f.id), get(f.timestamp), get(f.signature)].join("\n");
  if (rest.some((f) => tuple(f) !== tuple(first))) return null;
  const id = get(first.id) ?? "";
  const timestamp = get(first.timestamp) ?? "";
  if (!id || !SECONDS.test(timestamp)) return null;
  const signatures = (get(first.signature) ?? "")
    .split(" ")
    .map((part) => part.trim())
    .filter((part) => part.startsWith("v1,") && part.length > 3)
    .map((part) => part.slice(3));
  if (!signatures.length) return null;
  return { id, timestamp, signatures, families };
}

/**
 * Whether a signed Unix-seconds timestamp is within `windowS` of a moment, to
 * the millisecond: a request 300.4 s old is outside a 300 s window, at the edge
 * and in the forwarder alike.
 */
export function withinWindow(timestampSeconds: string, atMs: number, windowS: number): boolean {
  if (!SECONDS.test(timestampSeconds) || !Number.isFinite(atMs)) return false;
  return Math.abs(atMs - Number(timestampSeconds) * 1000) <= windowS * 1000;
}

/**
 * A Svix secret ("whsec_" + base64) as key bytes, or null unless the base64 is
 * canonical: standard alphabet, padded, and decoding then encoding gives the
 * same text (no stray pad bits). Used where a key is about to sign; the edge's
 * own check reads keys more loosely, so a key this refuses is never used to
 * sign anything new.
 */
export function svixKeyBytes(secret: string): Uint8Array | null {
  const encoded = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded) || encoded.length % 4 !== 0) return null;
  let binary: string;
  try {
    binary = atob(encoded);
  } catch {
    return null;
  }
  if (!binary.length || btoa(binary) !== encoded) return null;
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
