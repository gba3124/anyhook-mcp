import { createHmac, timingSafeEqual } from "node:crypto";
import { alreadyProcessed, markProcessed } from "@/lib/dedupe";

export async function POST(req: Request) {
  // The "stop the server" exercise in the README. Any 5xx makes AnyHook retry.
  if (process.env.SIMULATE_OUTAGE === "1") {
    return new Response("Simulated outage: remove SIMULATE_OUTAGE and redeploy.\n", { status: 503 });
  }

  // Which secret signs your webhooks depends on how the webhook was created:
  // - in the Shopify admin (Settings > Notifications > Webhooks): the key shown
  //   on that page, under the webhook list;
  // - by an app (Admin API, shopify.app.toml): that app's client secret.
  const secret = process.env.SHOPIFY_WEBHOOK_SECRET;
  if (!secret) {
    // 503, not 4xx: AnyHook retries a 5xx, so this event still arrives once the
    // variable is set.
    return new Response("SHOPIFY_WEBHOOK_SECRET is not set. Add it in Vercel and redeploy.\n", { status: 503 });
  }

  // 1. Verify X-Shopify-Hmac-Sha256: base64 HMAC-SHA256 of the raw body.
  // AnyHook forwards the bytes Shopify sent and Shopify's headers unchanged,
  // and this signature has no timestamp, so it holds for every retry and
  // replay. Read the raw body: re-serialised JSON would not match.
  const body = Buffer.from(await req.arrayBuffer());
  const expected = createHmac("sha256", secret).update(body).digest();
  const given = Buffer.from(req.headers.get("x-shopify-hmac-sha256") ?? "", "base64");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return new Response("X-Shopify-Hmac-Sha256 check failed. Is SHOPIFY_WEBHOOK_SECRET the right secret?\n", {
      status: 401,
    });
  }

  // The webhook's Format must be JSON (XML is the other choice in the admin).
  if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) {
    return new Response("Set the webhook's Format to JSON in Shopify.\n", { status: 415 });
  }

  // 2. Dedupe on X-Shopify-Webhook-Id. Shopify keeps it through its own
  // retries, and AnyHook forwards it unchanged on retries and replays.
  const webhookId = req.headers.get("x-shopify-webhook-id");
  if (!webhookId) {
    return new Response("No X-Shopify-Webhook-Id header.\n", { status: 400 });
  }
  if (alreadyProcessed(webhookId)) {
    console.log(`duplicate ${webhookId}, skipped`);
    return Response.json({ received: true, duplicate: true, id: webhookId });
  }

  // 3. Your code. Mark the webhook done only after it succeeds, so a failure
  // here (a 500) is retried and runs again. Shopify's order ids are 64-bit:
  // JSON.parse rounds them, so read them from admin_graphql_api_id or parse
  // with a big-number-safe parser if you need them exact.
  const topic = req.headers.get("x-shopify-topic") ?? "unknown";
  const shop = req.headers.get("x-shopify-shop-domain") ?? "unknown shop";
  await handleWebhook(topic, shop, JSON.parse(body.toString("utf8")), req.headers.get("x-anyhook-attempt"));
  markProcessed(webhookId);

  return Response.json({ received: true, id: webhookId });
}

async function handleWebhook(topic: string, shop: string, payload: unknown, attempt: string | null) {
  console.log(`shopify ${topic} from ${shop} (AnyHook attempt ${attempt ?? "?"})`);
  switch (topic) {
    case "orders/create":
      // start fulfilment
      break;
    case "app/uninstalled":
      // clean up the shop's data
      break;
    default:
      break;
  }
  void payload;
}
