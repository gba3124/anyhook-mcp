# AnyHook receiver for any sender

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgba3124%2Fanyhook-mcp%2Ftree%2Fmain%2Fexamples%2Fgeneric&project-name=anyhook-receiver&repository-name=anyhook-receiver)

A Next.js route, `POST /api/webhook`, for webhooks from any sender that
AnyHook forwards. It checks the `AnyHook-Signature` header, skips a delivery
it has already handled, and answers 200. Your code goes in `handleDelivery`
in [`app/api/webhook/route.ts`](app/api/webhook/route.ts).

Use it when your sender has no template here, or signs in a way you don't
want to check yourself. For Stripe, Shopify and GitHub, see the
[other examples](../README.md).

You need an AnyHook app. Make one at <https://anyhook.net/dashboard>, or ask
your agent to "create a webhook URL" if AnyHook is connected to it.

## 1. Deploy

Press **Deploy with Vercel** above. When it finishes, your receiver is at

```text
https://<your-project>.vercel.app/api/webhook
```

Use the project's production domain (`<your-project>.vercel.app`). The longer
per-deployment URLs sit behind Vercel's Deployment Protection and answer 401
to AnyHook. Opening the domain in a browser shows "AnyHook receiver for any
sender".

## 2. Set the URL as your AnyHook app's destination

1. In AnyHook, open your app → **Destinations** → **Add destination**, paste
   the URL from step 1 and press **Save changes**.
2. AnyHook shows the destination's **AnyHook-Signature secret** once. Copy it.
3. In Vercel, open the project → **Settings** → **Environment Variables** and
   add `ANYHOOK_SIGNING_SECRET` with that value. Then **Deployments** → the
   latest one → **⋯** → **Redeploy**, so the new variable takes effect.

Until the variable is set, the receiver answers 503 and AnyHook retries, so
nothing sent in the meantime is lost.

## 3. Change the URL at the sender

Wherever your sender asks for a webhook, callback or notification URL, paste
your AnyHook app's **inbound URL** (`https://in.anyhook.net/<you>/<app>`,
shown on the app's page), not the Vercel URL.

If AnyHook supports your sender's signature, paste the sender's secret into
the AnyHook app under **Source verification**, and AnyHook rejects forged
requests at its edge before it signs anything to you.

## 4. Send a test from the sender

Use the sender's test button if it has one. Or post one yourself:

```bash
curl -X POST https://in.anyhook.net/<you>/<app> \
  -H "content-type: application/json" \
  -d '{"hello":"world"}'
```

## 5. See "Delivered · 200" in AnyHook

Open the app's events in AnyHook. The event shows **Delivered · 200**, and
the recorded response is `{"received":true,"id":"..."}` with the
`X-AnyHook-Delivery` id. Your Vercel function logs show one line per
delivery.

## Exercise: stop the server, then start it again

This shows a retry and a replay. It takes about ten minutes, most of it
waiting for the first retry.

1. **Stop it.** In Vercel, add the environment variable `SIMULATE_OUTAGE` with
   the value `1` and redeploy. The receiver now answers 503 to everything, as
   a server that is down would.
2. Send another test. The sender gets its answer from AnyHook straight away.
   In AnyHook the delivery fails with 503 and a retry is scheduled in 5
   minutes.
3. **Start it again.** Delete `SIMULATE_OUTAGE` and redeploy.
4. **Retry.** Wait for the scheduled retry. The event turns
   **Delivered · 200** on attempt 2, with no action from you. A retry keeps
   the same `X-AnyHook-Delivery`, so the receiver would have skipped it had
   attempt 1 already got through.
5. **Replay.** Open the event in AnyHook and press **Replay**. The replay is
   a new delivery with a new `X-AnyHook-Delivery`, so this receiver runs your
   code again and answers without `"duplicate"`. That is the difference from
   the Stripe, Shopify and GitHub templates, which dedupe on the sender's own
   id. If your sender puts an event id in its body or headers, dedupe on that
   as well.

The ids are remembered in memory, per server instance, and a redeploy or a
cold start forgets them. For production, swap the two functions in
[`lib/dedupe.ts`](lib/dedupe.ts) for a unique insert in your database.

## Details

| | |
|---|---|
| Signature | `AnyHook-Signature: t=<unix seconds>,v1=<hex>`, HMAC-SHA256 of `t.body`, checked with [`anyhook-verify`](https://www.npmjs.com/package/anyhook-verify). Signed afresh on every attempt, so the 5-minute window holds for retries and replays. |
| Dedupe key | `X-AnyHook-Delivery` (same on every retry of one delivery, new on a replay). `X-AnyHook-Attempt` counts the attempts. |
| Environment | `ANYHOOK_SIGNING_SECRET` (required), `SIMULATE_OUTAGE` (exercise only) |
| Answers | 200 handled or duplicate · 401 bad signature (AnyHook does not retry it) · 503 not configured or simulated outage (AnyHook retries) |

The sender's own headers and body arrive unchanged beside AnyHook's, if you
also want to check the sender's signature.

Run it locally with `npm install` and `npm run dev`.
