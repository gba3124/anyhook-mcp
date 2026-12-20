# AnyHook receiver for Shopify

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgba3124%2Fanyhook-mcp%2Ftree%2Fmain%2Fexamples%2Fshopify&project-name=anyhook-shopify-receiver&repository-name=anyhook-shopify-receiver)

A Next.js route, `POST /api/webhook`, for Shopify webhooks that AnyHook
forwards. It checks Shopify's `X-Shopify-Hmac-Sha256` header, skips a webhook
it has already handled, and answers 200. Your code goes in `handleWebhook` in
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
Shopify".

## 2. Set the URL as your AnyHook app's destination

In AnyHook, open your app → **Destinations** → **Add destination**, paste the
URL from step 1 and press **Save changes**. (AnyHook also makes an
AnyHook-Signature secret for the destination. This receiver checks Shopify's
signature instead, so you can leave it.)

## 3. Change the URL at Shopify

Use your AnyHook app's **inbound URL** (`https://in.anyhook.net/<you>/<app>`,
shown on the app's page), not the Vercel URL.

- **Webhook made in the Shopify admin:** **Settings** → **Notifications** →
  **Webhooks** → **Create webhook**. Pick the event, set **Format** to JSON and
  paste the URL.
- **Webhook made by an app:** change the subscription's `uri` in
  `shopify.app.toml` (then `shopify app deploy`), or its callback URL through
  the Admin API.

Then give the receiver the secret Shopify signs with. Which one depends on how
the webhook was made:

| Webhook made | Secret to use |
|---|---|
| In the Shopify admin | The key shown under the webhook list on **Settings** → **Notifications** → **Webhooks** ("Your webhooks will be signed with ...") |
| By an app | The app's **client secret** (Partner Dashboard or Dev Dashboard → the app → its credentials) |

In Vercel, open the project → **Settings** → **Environment Variables** and add
`SHOPIFY_WEBHOOK_SECRET` with that value. Then **Deployments** → the latest
one → **⋯** → **Redeploy**. Until it is set, the receiver answers 503 and
AnyHook retries, so nothing sent in the meantime is lost.

Optional: paste the same secret into the AnyHook app under **Source
verification** with Shopify selected, and AnyHook rejects forged requests at
its edge as well.

## 4. Send a test from Shopify

Admin webhook: on **Settings** → **Notifications** → **Webhooks**, open the
webhook's **⋯** menu and choose **Send test**.

App webhook: from your app's folder, run the line below. The CLI asks for the
API version and your client secret, which it signs the sample with.

```bash
shopify app webhook trigger --topic orders/create \
  --address https://in.anyhook.net/<you>/<app>
```

## 5. See "Delivered · 200" in AnyHook

Open the app's events in AnyHook. The event shows **Delivered · 200**, and
the recorded response is `{"received":true,"id":"..."}` with the
`X-Shopify-Webhook-Id`. Your Vercel function logs show the topic and the shop.

## Exercise: stop the server, then start it again

This shows a retry and a replay. It takes about ten minutes, most of it
waiting for the first retry.

1. **Stop it.** In Vercel, add the environment variable `SIMULATE_OUTAGE` with
   the value `1` and redeploy. The receiver now answers 503 to everything, as
   a server that is down would.
2. Send another test from Shopify. Shopify gets its 200 from AnyHook straight
   away. In AnyHook the delivery fails with 503 and a retry is scheduled in 5
   minutes.
3. **Start it again.** Delete `SIMULATE_OUTAGE` and redeploy.
4. **Retry.** Wait for the scheduled retry. The event turns
   **Delivered · 200** on attempt 2, with no action from you.
5. **Replay.** Open the event in AnyHook and press **Replay**. It arrives
   again and the receiver answers `{"received":true,"duplicate":true,...}`:
   it recognised the `X-Shopify-Webhook-Id` and did not run your code a second
   time.

The ids are remembered in memory, per server instance, and a redeploy or a
cold start forgets them. If the replay lands on a fresh instance, it runs
again. For production, swap the two functions in
[`lib/dedupe.ts`](lib/dedupe.ts) for a unique insert in your database.

## Notes

- Shopify's HMAC is over the raw body and has no timestamp. AnyHook forwards
  the bytes and headers Shopify sent, so the check holds on every retry and
  replay.
- Shopify waits 5 seconds for an answer and removes an app's subscription
  after repeated failures. AnyHook answers Shopify at once and does the
  waiting and retrying for you.
- Order ids are 64-bit and `JSON.parse` rounds them. Use
  `admin_graphql_api_id`, or a big-number-safe parser, when you need them
  exact.

| | |
|---|---|
| Signature | `X-Shopify-Hmac-Sha256`: base64 HMAC-SHA256 of the raw body |
| Dedupe key | `X-Shopify-Webhook-Id` |
| Environment | `SHOPIFY_WEBHOOK_SECRET` (required), `SIMULATE_OUTAGE` (exercise only) |
| Answers | 200 handled or duplicate · 401 bad signature · 415 not JSON (AnyHook does not retry a 4xx) · 503 not configured or simulated outage (AnyHook retries) |

Run it locally with `npm install` and `npm run dev`.
