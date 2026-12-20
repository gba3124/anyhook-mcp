import { verifyWebhookOrThrow, WebhookVerificationError } from "anyhook-verify";
import { alreadyProcessed, markProcessed } from "@/lib/dedupe";

export async function POST(req: Request) {
  // The "stop the server" exercise in the README. Any 5xx makes AnyHook retry.
  if (process.env.SIMULATE_OUTAGE === "1") {
    return new Response("Simulated outage: remove SIMULATE_OUTAGE and redeploy.\n", { status: 503 });
  }

  const secret = process.env.ANYHOOK_SIGNING_SECRET;
  if (!secret) {
    // 503, not 4xx: AnyHook retries a 5xx, so this event still arrives once the
    // variable is set.
    return new Response("ANYHOOK_SIGNING_SECRET is not set. Add it in Vercel and redeploy.\n", { status: 503 });
  }

  // 1. Verify AnyHook-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of
  // "t.body">. AnyHook signs every attempt afresh, so the five-minute window
  // holds for retries and replays. The sender's own headers arrive unchanged
  // beside it, if you also want to check its signature.
  let payload: string;
  try {
    ({ payload } = await verifyWebhookOrThrow(req, secret));
  } catch (err) {
    if (err instanceof WebhookVerificationError) {
      return new Response(`AnyHook-Signature check failed: ${err.reason}\n`, { status: 401 });
    }
    throw err;
  }

  // 2. Dedupe on X-AnyHook-Delivery. It stays the same through AnyHook's
  // retries of one event. A replay is a new delivery with a new id, so a
  // replayed event runs again here. If your sender puts its own event id in
  // the body or a header, dedupe on that as well to catch replays and the
  // sender's own retries.
  const deliveryId = req.headers.get("x-anyhook-delivery");
  if (!deliveryId) {
    return new Response("No X-AnyHook-Delivery header.\n", { status: 400 });
  }
  if (alreadyProcessed(deliveryId)) {
    console.log(`duplicate ${deliveryId}, skipped`);
    return Response.json({ received: true, duplicate: true, id: deliveryId });
  }

  // 3. Your code. Mark the delivery done only after it succeeds, so a failure
  // here (a 500) is retried and runs again.
  await handleDelivery(payload, req.headers.get("content-type"), req.headers.get("x-anyhook-attempt"));
  markProcessed(deliveryId);

  return Response.json({ received: true, id: deliveryId });
}

async function handleDelivery(payload: string, contentType: string | null, attempt: string | null) {
  console.log(`${payload.length} bytes of ${contentType ?? "unknown type"} (AnyHook attempt ${attempt ?? "?"})`);
  if (contentType?.startsWith("application/json")) {
    const data: unknown = JSON.parse(payload);
    void data; // your code
  }
}
