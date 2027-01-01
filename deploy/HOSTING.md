# Hosting without a card

Providers' pages checked on 28 December 2026; the figures under "What the service needs" are from 31 December. Deployed on Railway on 1 January 2027: https://nomos-production-efbb2e75.up.railway.app

## What the service needs
Measured with the Docker image in a Linux VM on a Mac, limited to 512 MB, with 28,652 list entries. A real free host can be slower:

| Need | Value |
|---|---|
| Memory | About 370 MB at peak under a load of 1,600 heavy requests, with the 256 MB heap limit from the Dockerfile. A 512 MB host fits, a 256 MB one does not |
| Start | 47 to 56 seconds with 0.1 CPU, a few seconds with a full one |
| One sanctions query | About 5 ms on the Mac; the first one took 2 seconds with 0.1 CPU |
| One company lookup | About 1 to 4 seconds, up to 4 requests to GLEIF |
| Outbound HTTPS | To api.gleif.org, for company lookups only |

Telegraph waits up to 90 seconds for an answer during validation and does not retry a timeout. A host that sleeps and has little CPU can miss that.

## Comparison
| Host | Card | Free allowance | Sleeps when idle | Fit |
|---|---|---|---|---|
| **Railway** | Not required, stated for both Trial and Free | Trial: $5 once, 30 days, 1 GB RAM. Free: $5 of usage a month, 1 vCPU, 0.5 GB RAM | Trial: no. Free: after 5 to 10 minutes without outbound traffic | **Best fit** while the trial lasts |
| **Render** | "No credit card required" for free Docker and Node services | 750 hours a month, 512 MB RAM, 0.1 CPU, 5 GB bandwidth | After 15 minutes; waking takes "about one minute" | Works, but slow to wake |
| **Deno Deploy** | Not confirmed: the pages we read do not mention it | 1M requests, 10 CPU hours, 20 GiB out a month | After about 20 to 30 seconds | Every wake repeats the indexing. Our code is untested there |
| **Vercel Hobby** | Not confirmed on Vercel's own pages | 1M calls, 4 CPU hours, 2 GB RAM | Runs per request | Needs a small adapter around `createHandler`, not written |
| **Cloudflare Workers** | Not confirmed: the plans page does not mention it | 100,000 requests a day, 10 ms CPU each, 128 MB RAM, 1 second to start | No server to sleep | Not for sanctions: memory, CPU and start limits are all too low. The company route alone is untested |
| **Fly.io** | Not required for a one-time $1 credit, which expires after 7 days | $5 a month only with a card | Configurable | Too short |
| **Hugging Face Spaces** | A paid plan is needed to create a Docker Space | None for Docker | Yes | No |
| **Koyeb** | Not confirmed: its site refused our requests (HTTP 403) | Not confirmed | Not confirmed | Check by hand |

A Cloudflare Quick Tunnel from your own computer needs no account. Its address changes each time and Cloudflare says it is "for testing and development", so it suits a trial run, not a registration.

## Recommendation
1. **Railway Trial.** It does not sleep and has 1 GB of RAM. Connect GitHub to get the Full Trial: the Limited Trial restricts outbound network access, which could break company lookups. At Railway's rates, 0.4 GB of RAM costs about $4 for a full month, so $5 roughly covers the trial. After it, the service stops until you switch to Free.
2. **Render** as the fallback. With 0.1 CPU, the start took 47 to 56 seconds in our VM, on top of the wake-up minute. The service must be kept awake: one service running all month fits in 750 hours. Render may also suspend free services that send unusually high outbound traffic.

## Before you deploy
- Read `lists/TERMS.md` first. The UN list's reuse terms are an open point, and the build puts UN data into the image, so keep the image private.
- Keep the source private until the evaluation material has been reviewed. The Dockerfile does not copy `cases/`, but a connected repository would contain it if it were committed.
- The Dockerfile downloads the lists during the build. They are fixed at build time, so rebuild without the build cache to refresh them, then check the dates at `/health`.
- The image was built and run on 31 December 2026 (nerdctl, arm64 Linux). An x86 host has not been tried.

## Deploy
1. Point the host at the `Dockerfile`. It installs what it needs and takes no secrets. The host sets `PORT`; the default is 8787.
2. Set the health check path to `/health`.
3. Open `/health`, one `/registry` and one `/sanctions` query on the public address.
4. Put that address in `base_url` in both files in `deploy/`, then validate them at anjoman.ai/dashboard/earn. Both slugs were free on 28 December 2026; check again before registering.

One deployment serves both miners. GLEIF's limit of about 60 requests a minute may be shared with others if the host shares its outbound address.

## Pages read
- Railway: https://docs.railway.com/reference/pricing/free-trial and https://docs.railway.com/reference/pricing/plans (no date shown)
- Render: https://render.com/docs/free , https://render.com/hosting/docker and https://render.com/pricing (no date shown)
- Deno Deploy: https://deno.com/deploy/pricing (no date shown) and https://docs.deno.com/deploy/pricing_and_limits/ (updated 12 November 2026). They disagree on memory: 768 MB and 512 MB
- Vercel: https://vercel.com/docs/plans/hobby (updated 12 November 2026) and https://vercel.com/docs/functions/limitations (updated 11 December 2026)
- Cloudflare Workers: https://developers.cloudflare.com/workers/platform/limits/ (updated 22 December 2026) and https://www.cloudflare.com/plans/developer-platform/ (no date shown)
- Cloudflare Quick Tunnels: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/do-more-with-tunnels/trycloudflare/ (updated 21 December 2026)
- Fly.io: https://docs.fly.io/about/free-trial (no date shown)
- Hugging Face: https://huggingface.co/docs/hub/spaces-overview (no date shown)
- Koyeb: https://www.koyeb.com/pricing (refused)
