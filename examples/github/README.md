# AnyHook receiver for GitHub

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgba3124%2Fanyhook-mcp%2Ftree%2Fmain%2Fexamples%2Fgithub&project-name=anyhook-github-receiver&repository-name=anyhook-github-receiver)

A Next.js route, `POST /api/webhook`, for GitHub webhooks that AnyHook
forwards. It checks GitHub's `X-Hub-Signature-256` header, skips a delivery it
has already handled, and answers 200. Your code goes in `handleEvent` in
[`app/api/webhook/route.ts`](app/api/webhook/route.ts).

GitHub does not retry a failed delivery by itself: if your server is down,
the event is gone unless someone presses Redeliver within three days. With
AnyHook in front, GitHub gets its answer from AnyHook, and AnyHook retries
your server on its schedule.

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
GitHub".

## 2. Set the URL as your AnyHook app's destination

In AnyHook, open your app → **Destinations** → **Add destination**, paste the
URL from step 1 and press **Save changes**. (AnyHook also makes an
AnyHook-Signature secret for the destination. This receiver checks GitHub's
signature instead, so you can leave it.)

## 3. Change the URL at GitHub

1. Make up a secret, for example with `openssl rand -hex 32`.
2. In Vercel, open the project → **Settings** → **Environment Variables** and
   add `GITHUB_WEBHOOK_SECRET` with it. Then **Deployments** → the latest one
   → **⋯** → **Redeploy**.
3. In GitHub, open the repository → **Settings** → **Webhooks** → **Add
   webhook** (or edit the one you have):
   - **Payload URL**: your AnyHook app's **inbound URL**
     (`https://in.anyhook.net/<you>/<app>`, shown on the app's page), not the
     Vercel URL.
   - **Content type**: `application/json`. The default,
     `application/x-www-form-urlencoded`, gets a 415 from this receiver.
   - **Secret**: the same secret.

Optional: paste the same secret into the AnyHook app under **Source
verification** with GitHub selected, and AnyHook rejects forged requests at
its edge as well.

## 4. Send a test from GitHub

GitHub sends a `ping` event as soon as you save the webhook. To send it again:
the webhook's **Recent Deliveries** tab → the ping → **Redeliver**. Any real
event (a push, an issue) works too.

## 5. See "Delivered · 200" in AnyHook

Open the app's events in AnyHook. The event shows **Delivered · 200**, and
the recorded response is `{"received":true,"id":"..."}` with the
`X-GitHub-Delivery` id. Your Vercel function logs show the event and the
repository.

## Exercise: stop the server, then start it again

This shows a retry and a replay. It takes about ten minutes, most of it
waiting for the first retry.

1. **Stop it.** In Vercel, add the environment variable `SIMULATE_OUTAGE` with
   the value `1` and redeploy. The receiver now answers 503 to everything, as
   a server that is down would.
2. Push a commit, or redeliver the ping. GitHub gets its 200 from AnyHook
   straight away. In AnyHook the delivery fails with 503 and a retry is
   scheduled in 5 minutes. Without AnyHook, this delivery would simply be
   lost.
3. **Start it again.** Delete `SIMULATE_OUTAGE` and redeploy.
4. **Retry.** Wait for the scheduled retry. The event turns
   **Delivered · 200** on attempt 2, with no action from you.
5. **Replay.** Open the event in AnyHook and press **Replay**. It arrives
   again and the receiver answers `{"received":true,"duplicate":true,...}`:
   it recognised the `X-GitHub-Delivery` id and did not run your code a
   second time. GitHub's own Redeliver keeps that id too.

The ids are remembered in memory, per server instance, and a redeploy or a
cold start forgets them. If the replay lands on a fresh instance, it runs
again. For production, swap the two functions in
[`lib/dedupe.ts`](lib/dedupe.ts) for a unique insert in your database.

## Notes

- GitHub's signature is over the raw body and has no timestamp. AnyHook
  forwards the bytes and headers GitHub sent, so the check holds on every
  retry and replay.
- GitHub waits 10 seconds for an answer. AnyHook answers GitHub at once and
  gives your server longer.

| | |
|---|---|
| Signature | `X-Hub-Signature-256`: `sha256=` + hex HMAC-SHA256 of the raw body |
| Dedupe key | `X-GitHub-Delivery` |
| Environment | `GITHUB_WEBHOOK_SECRET` (required), `SIMULATE_OUTAGE` (exercise only) |
| Answers | 200 handled or duplicate · 401 bad signature · 415 not JSON (AnyHook does not retry a 4xx) · 503 not configured or simulated outage (AnyHook retries) |

Run it locally with `npm install` and `npm run dev`.
