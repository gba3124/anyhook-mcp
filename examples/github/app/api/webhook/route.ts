import { createHmac, timingSafeEqual } from "node:crypto";
import { alreadyProcessed, markProcessed } from "@/lib/dedupe";

export async function POST(req: Request) {
  // The "stop the server" exercise in the README. Any 5xx makes AnyHook retry.
  if (process.env.SIMULATE_OUTAGE === "1") {
    return new Response("Simulated outage: remove SIMULATE_OUTAGE and redeploy.\n", { status: 503 });
  }

  // The Secret you typed into the GitHub webhook form.
  const secret = process.env.GITHUB_WEBHOOK_SECRET;
  if (!secret) {
    // 503, not 4xx: AnyHook retries a 5xx, so this event still arrives once the
    // variable is set.
    return new Response("GITHUB_WEBHOOK_SECRET is not set. Add it in Vercel and redeploy.\n", { status: 503 });
  }

  // 1. Verify X-Hub-Signature-256: "sha256=" + hex HMAC-SHA256 of the raw body.
  // AnyHook forwards the bytes GitHub sent and GitHub's headers unchanged, and
  // this signature has no timestamp, so it holds for every retry and replay.
  const body = Buffer.from(await req.arrayBuffer());
  const expected = Buffer.from("sha256=" + createHmac("sha256", secret).update(body).digest("hex"));
  const given = Buffer.from(req.headers.get("x-hub-signature-256") ?? "");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return new Response("X-Hub-Signature-256 check failed. Is GITHUB_WEBHOOK_SECRET the webhook's Secret?\n", {
      status: 401,
    });
  }

  // GitHub's default content type is form-encoded (payload=...). The signature
  // still checks, but this handler reads JSON.
  if (!(req.headers.get("content-type") ?? "").startsWith("application/json")) {
    return new Response("Set the webhook's Content type to application/json in GitHub.\n", { status: 415 });
  }

  // 2. Dedupe on X-GitHub-Delivery. GitHub keeps it when you press Redeliver,
  // and AnyHook forwards it unchanged on retries and replays.
  const deliveryId = req.headers.get("x-github-delivery");
  if (!deliveryId) {
    return new Response("No X-GitHub-Delivery header.\n", { status: 400 });
  }
  if (alreadyProcessed(deliveryId)) {
    console.log(`duplicate ${deliveryId}, skipped`);
    return Response.json({ received: true, duplicate: true, id: deliveryId });
  }

  // 3. Your code. Mark the delivery done only after it succeeds, so a failure
  // here (a 500) is retried and runs again. GitHub itself never retries a
  // failed delivery; AnyHook does.
  const event = req.headers.get("x-github-event") ?? "unknown";
  await handleEvent(event, JSON.parse(body.toString("utf8")), req.headers.get("x-anyhook-attempt"));
  markProcessed(deliveryId);

  return Response.json({ received: true, id: deliveryId });
}

type GitHubPayload = { action?: string; repository?: { full_name?: string }; zen?: string };

async function handleEvent(event: string, payload: GitHubPayload, attempt: string | null) {
  const where = payload.repository?.full_name ?? "unknown repo";
  console.log(`github ${event}${payload.action ? `.${payload.action}` : ""} on ${where} (AnyHook attempt ${attempt ?? "?"})`);
  switch (event) {
    case "ping":
      // sent once when the webhook is created
      break;
    case "push":
      // deploy, run checks, ...
      break;
    default:
      break;
  }
}
