import { verifyWebhookOrThrow, WebhookVerificationError } from "anyhook-verify";
import { alreadyProcessed, markProcessed } from "@/lib/dedupe";

type StripeEvent = {
  id: string;
  type: string;
  data: { object: Record<string, unknown> };
};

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

  // 1. Verify.
  //
  // This checks AnyHook-Signature, not Stripe-Signature. AnyHook signs every
  // attempt afresh, but it forwards Stripe-Signature as Stripe sent it, with
  // Stripe's original timestamp. Stripe's SDK refuses a timestamp older than
  // five minutes, so stripe.webhooks.constructEvent() would reject every retry
  // and every replay. Add your Stripe endpoint secret to the AnyHook app's
  // Stripe source and AnyHook checks Stripe-Signature at its edge before it
  // signs anything to you.
  //
  // SWITCH LATER: once AnyHook re-signs Stripe deliveries with a fresh
  // Stripe-Signature, you can check Stripe's own signature here instead
  // (npm i stripe):
  //
  //   const payload = await req.text();
  //   const event = stripe.webhooks.constructEvent(
  //     payload,
  //     req.headers.get("stripe-signature") ?? "",
  //     process.env.STRIPE_WEBHOOK_SECRET!,
  //   );
  let payload: string;
  try {
    ({ payload } = await verifyWebhookOrThrow(req, secret));
  } catch (err) {
    if (err instanceof WebhookVerificationError) {
      return new Response(`AnyHook-Signature check failed: ${err.reason}\n`, { status: 401 });
    }
    throw err;
  }

  let event: StripeEvent;
  try {
    event = JSON.parse(payload) as StripeEvent;
  } catch {
    return new Response("Body is not JSON.\n", { status: 400 });
  }
  if (typeof event.id !== "string") {
    return new Response("No Stripe event id in the body.\n", { status: 400 });
  }

  // 2. Dedupe on Stripe's event id (evt_...). It stays the same through
  // Stripe's retries, AnyHook's retries and AnyHook replays.
  if (alreadyProcessed(event.id)) {
    console.log(`duplicate ${event.id}, skipped`);
    return Response.json({ received: true, duplicate: true, id: event.id });
  }

  // 3. Your code. Mark the event done only after it succeeds, so a failure
  // here (a 500) is retried and runs again.
  await handleEvent(event, req.headers.get("x-anyhook-attempt"));
  markProcessed(event.id);

  return Response.json({ received: true, id: event.id });
}

async function handleEvent(event: StripeEvent, attempt: string | null) {
  console.log(`stripe ${event.type} ${event.id} (AnyHook attempt ${attempt ?? "?"})`);
  switch (event.type) {
    case "payment_intent.succeeded":
      // fulfil the order
      break;
    case "customer.subscription.deleted":
      // revoke access
      break;
    default:
      break;
  }
}
