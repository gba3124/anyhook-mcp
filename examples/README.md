# Starter receivers

Each folder is a small Next.js app with one route, `POST /api/webhook`, that
takes what AnyHook forwards: it checks the signature, skips an event it has
already handled, and answers 200. Each deploys to Vercel in one click and
walks you from deploy to **Delivered · 200** in AnyHook.

| Sender | Checks | Dedupes on | |
|---|---|---|---|
| [Stripe](stripe) | `AnyHook-Signature` | Stripe event id (`evt_...`) | [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgba3124%2Fanyhook-mcp%2Ftree%2Fmain%2Fexamples%2Fstripe&project-name=anyhook-stripe-receiver&repository-name=anyhook-stripe-receiver) |
| [Shopify](shopify) | `X-Shopify-Hmac-Sha256` | `X-Shopify-Webhook-Id` | [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgba3124%2Fanyhook-mcp%2Ftree%2Fmain%2Fexamples%2Fshopify&project-name=anyhook-shopify-receiver&repository-name=anyhook-shopify-receiver) |
| [GitHub](github) | `X-Hub-Signature-256` | `X-GitHub-Delivery` | [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgba3124%2Fanyhook-mcp%2Ftree%2Fmain%2Fexamples%2Fgithub&project-name=anyhook-github-receiver&repository-name=anyhook-github-receiver) |
| [Any sender](generic) | `AnyHook-Signature` | `X-AnyHook-Delivery` | [![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fgba3124%2Fanyhook-mcp%2Ftree%2Fmain%2Fexamples%2Fgeneric&project-name=anyhook-receiver&repository-name=anyhook-receiver) |

The examples are not part of the pnpm workspace. To work on one:

```bash
cd examples/stripe
npm install
npm run typecheck
npm run build
```
