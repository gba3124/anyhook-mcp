# AnyHook receiver for Stripe

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgba3124%2Fanyhook-mcp%2Ftree%2Fmain%2Fexamples%2Fstripe&project-name=anyhook-stripe-receiver&repository-name=anyhook-stripe-receiver)

A Next.js route, `POST /api/webhook`, for Stripe events that AnyHook forwards.
It checks the `AnyHook-Signature` header, skips an event it has already
handled, and answers 200. Your code goes in `handleEvent` in
[`app/api/webhook/route.ts`](app/api/webhook/route.ts).

You need an AnyHook app. Make one at <https://anyhook.net/dashboard>, or ask
your agent to "create a webhook URL" if AnyHook is connected to it.

## 1. Deploy

Press **Deploy with Vercel** above. When it finishes, your receiver is at

```text
https://<your-project>.vercel.app/api/webhook
```

Use the project's production domain (`<your-project>.vercel.app`). The longer
per-deployment URLs sit behind Vercel's Deployment Protection and answer 401
to AnyHook. Opening the domain in a browser shows "AnyHook receiver for
Stripe".

## 2. Set the URL as your AnyHook app's destination

1. In AnyHook, open your app → **Destinations** → **Add destination**, paste
   the URL from step 1 and press **Save changes**.
2. AnyHook shows the destination's **AnyHook-Signature secret** once. Copy it.
3. In Vercel, open the project → **Settings** → **Environment Variables** and
   add `ANYHOOK_SIGNING_SECRET` with that value. Then **Deployments** → the
   latest one → **⋯** → **Redeploy**, so the new variable takes effect.

Until the variable is set, the receiver answers 503 and AnyHook retries, so
nothing sent in the meantime is lost.

## 3. Change the URL at Stripe

In the Stripe Dashboard, **Developers** → **Webhooks** → add an endpoint (or
edit the one you have). Paste your AnyHook app's **inbound URL**
(`https://in.anyhook.net/<you>/<app>`, shown on the app's page), not the
Vercel URL. Pick the events you want.

Recommended: open the endpoint in Stripe, reveal its **Signing secret**
(`whsec_...`), and paste it into the AnyHook app's settings under **Source verification**,
with Stripe selected. AnyHook then checks Stripe's signature at its edge and
rejects forged requests before it signs anything to you.

## 4. Send a test from Stripe

With the [Stripe CLI](https://docs.stripe.com/stripe-cli), in test mode:

```bash
stripe trigger payment_intent.succeeded
```

Stripe sends the resulting events to every test-mode endpoint, including your
AnyHook URL.

## 5. See "Delivered · 200" in AnyHook

Open the app's events in AnyHook. Each event shows **Delivered · 200**, and
the recorded response is `{"received":true,"id":"evt_..."}`. Your Vercel
function logs show one line per event.

## Exercise: stop the server, then start it again

This shows a retry and a replay. It takes about ten minutes, most of it
waiting for the first retry.

1. **Stop it.** In Vercel, add the environment variable `SIMULATE_OUTAGE` with
   the value `1` and redeploy. The receiver now answers 503 to everything, as
   a server that is down would.
2. Run `stripe trigger payment_intent.succeeded` again. Stripe gets its 200
   from AnyHook straight away. In AnyHook the delivery fails with 503 and a
   retry is scheduled in 5 minutes.
3. **Start it again.** Delete `SIMULATE_OUTAGE` and redeploy.
4. **Retry.** Wait for the scheduled retry. The event turns
   **Delivered · 200** on attempt 2, with no action from you.
5. **Replay.** Open the event in AnyHook and press **Replay**. It arrives
   again and the receiver answers `{"received":true,"duplicate":true,...}`:
   it recognised the Stripe event id and did not run your code a second time.

The ids are remembered in memory, per server instance, and a redeploy or a
cold start forgets them. If the replay lands on a fresh instance, it runs
again. For production, swap the two functions in
[`lib/dedupe.ts`](lib/dedupe.ts) for a unique insert in your database.

## Why this checks AnyHook's signature, not Stripe's

AnyHook forwards Stripe's body and headers unchanged, `Stripe-Signature`
included. That header carries Stripe's original timestamp, and Stripe's SDK
refuses a timestamp more than five minutes old, so
`stripe.webhooks.constructEvent()` would reject every AnyHook retry and every
replay. `AnyHook-Signature` is made fresh for each attempt, so it holds.
With your Stripe secret on the AnyHook app (step 3), AnyHook has already
checked Stripe's signature before it signs the delivery to you.

**Switching later.** Once AnyHook re-signs Stripe deliveries with a fresh
`Stripe-Signature`, you can check Stripe's signature yourself. The place is
marked `SWITCH LATER` in [`app/api/webhook/route.ts`](app/api/webhook/route.ts):
`npm i stripe`, set `STRIPE_WEBHOOK_SECRET`, and call
`stripe.webhooks.constructEvent(await req.text(), signature, secret)` instead
of `verifyWebhookOrThrow`.

## Details

| | |
|---|---|
| Signature | `AnyHook-Signature`, checked with [`anyhook-verify`](https://www.npmjs.com/package/anyhook-verify) |
| Dedupe key | Stripe's event id, `id` in the body (`evt_...`) |
| Environment | `ANYHOOK_SIGNING_SECRET` (required), `SIMULATE_OUTAGE` (exercise only) |
| Answers | 200 handled or duplicate · 401 bad signature (AnyHook does not retry it) · 503 not configured or simulated outage (AnyHook retries) |

Run it locally with `npm install` and `npm run dev`.
