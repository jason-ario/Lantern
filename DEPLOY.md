# Deploying Vibe-Games

Vibe-Games is one Node process with no dependencies. It needs **Node 22+** and, if you want data to survive restarts, **one persistent folder** (`DATA_DIR`).

## Environment variables

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `5173` | Port to listen on. Hosts like Render set this for you. |
| `PUBLIC_URL` | derived | The site's public address, e.g. `https://vibe-games.com`. Needed for Stripe and Google redirects and for the separate games domain. |
| `ADMIN_EMAILS` | *(none)* | Comma-separated emails of admins. An account with one of these emails becomes an admin once its email is confirmed: review queue, reports, refunds, creators, settings (`/admin`). |
| `ADMIN_PASSWORD` | *(none)* | Break-glass admin unlock for one browser session (Publish → Admin sign-in, or `/admin`). Keep it long, or leave it unset. |
| `DATABASE_URL` | *(none)* | PostgreSQL connection string. When set, all data is stored in Postgres (an existing `DATA_DIR/db.json` is imported on first start). When unset, the JSON file is used. |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` | *(none)* | S3-compatible object storage (Cloudflare R2 recommended; `S3_REGION=auto`). Uploaded game builds and store images are copied there and restored from it if the disk is lost; backups are uploaded there too. |
| `RESEND_API_KEY` | *(none)* | Sends email (verification, password reset, receipts, refunds, review results, admin notices) through Resend. Without it, emails are only logged and shown in **Admin → Email outbox**. |
| `EMAIL_FROM` / `SUPPORT_EMAIL` / `COMPANY_NAME` | `Vibe-Games <hello@vibe-games.com>` / `hyperboxstudiosupport@gmail.com` / `Vibe-Games` | Sender, reply-to and footer of every email. `EMAIL_FROM` must use a domain verified in Resend. |
| `REQUIRE_APPROVAL` | on (off in open local dev) | New games and updates wait in the admin review queue. Admins can also switch this in **Admin → Settings**. |
| `STRIPE_TAX` | off | `1` turns on Stripe Tax for Checkout (register your tax obligations in Stripe first). |
| `STRIPE_PLATFORM_COUNTRY` | `US` | Country of your Stripe account. From the US, UK, EEA, Canada or Switzerland you can pay creators in any of those regions; from anywhere else, only creators in the same country. |
| `DIRECT_GAME_ASSETS` | Automatic for R2 | Set to `0` to keep game delivery on the app or `1` to enable on another compatible S3 endpoint. See the R2 setup below. |
| `TRAILER_MAX_MB` | `200` | Largest store-page trailer (MP4/WebM) a creator can upload. Trailers are streamed to disk and copied to object storage once; mind your disk size. |
| `REFUND_WINDOW_DAYS` / `REFUND_MAX_PLAY_MINUTES` | `14` / `120` | Player self-serve refund rule. Keep it in line with the Refund Policy text (`public/js/legal.js`). |
| `ADSENSE_CLIENT` | *(none)* | Your AdSense publisher ID (`ca-pub-…`). On its own it only publishes `/ads.txt` and the ownership tag, so Google can verify and review the site. |
| `ADSENSE_SLOT` | *(none)* | Number of one responsive display ad unit. Setting it turns ads on. Remove it to turn them off. See [Ads](#ads-google-adsense). |
| `SENTRY_DSN` | *(none)* | Sends server and browser errors to Sentry (or GlitchTip). |
| `DATA_DIR` | `./data` | Where everything the server writes lives: `db.json`, uploaded builds, uploaded images and the signing key. Point it at your persistent disk. |
| `PACKAGE_SIGNING_KEY` | generated | ECDSA P-256 private key that signs every game build. Create one with `npm run gen:signing-key` and keep it **stable**: players' browsers pin the matching public key. If it's unset, a key is generated into `DATA_DIR/keys`, which is fine only if `DATA_DIR` is persistent. |
| `STRIPE_SECRET_KEY` | *(none)* | Turns on real payments with Stripe Checkout. Use a test key (`sk_test_…`) first. When unset, the fake "Vibe Wallet" is used. |
| `STRIPE_WEBHOOK_SECRET` | *(none)* | Signing secret (`whsec_…`) for the webhook endpoint `PUBLIC_URL/api/stripe/webhook`. |
| `CURRENCY` | `usd` | Checkout currency. |
| `STREAMER_SHARE` | `0.05` | Fraction of net revenue paid to qualifying streamers on referral links, live streams and replay purchases. Capped at the remaining platform share. Set to `0` to disable commissions. |
| `CREATOR_SHARE` | `0.9` | The creators' share of each sale, shown in the creator guide and on the Publish page. `0.9` means a 90/10 split. |
| `DEMO_CONTENT` | `everyone` locally, `off` on a real host | Sample content: the fictional demo games and their reviews. `off` hides them, `admins` shows them only to people with creator access (marked "Sample"), `everyone` shows them to all. Once an admin changes it in **Admin → Settings**, the saved choice wins over this variable. |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | *(none)* | Enable "Continue with Google". |
| `GAMES_ORIGIN` | *(none)* | Serve untrusted game files from a separate domain, e.g. `https://play.vibe-games.net`. Requires `PUBLIC_URL`. |
| `NODE_ENV` | — | Set `production` on a host. This also happens automatically on Render. |
| `ACCOUNT_MODE` | `accounts` | `accounts`: visitors browse signed out and must sign up to play, buy, wishlist, review or publish. `single`: the old shared demo account (local demos only). |
| `TRUST_PROXY` | on in production | Reads `X-Forwarded-*` from the host's proxy, so HTTPS, secure cookies and rate limits work correctly. |

`GET /healthz` returns `ok`, for health checks.

## Accounts

- Email and password sign-in works out of the box. Passwords are hashed with scrypt.
- There are no guest accounts. The store and game pages are public; playing (demos included), buying, wishlists, reviews, reports and publishing need an account. Browsers that still hold a guest session from an older build are treated as signed out, and that guest's library is merged into the account when they sign up or sign in.
- `ADMIN_PASSWORD` unlocks admin for an account that is already signed in.
- Email verification and password reset links are sent by email (see Email below). Creators and admins must confirm their email.

**Google sign-in:**

1. In Google Cloud Console, go to **APIs & Services → Credentials → Create OAuth client ID** and choose Web application.
2. Set the authorised redirect URI to `https://YOUR-SITE/api/auth/google/callback`.
3. Set `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `PUBLIC_URL` on your host.

## Payments (Stripe)

1. In the Stripe dashboard, in test mode, copy the secret key and set it as `STRIPE_SECRET_KEY`. Also set `PUBLIC_URL`.
2. Go to **Developers → Webhooks → Add endpoint**:
   - URL: `https://YOUR-SITE/api/stripe/webhook`
   - Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `charge.refunded`
   - Add a **second endpoint** with the same URL that listens to **events on Connected accounts**, with the event `account.updated` (tells us when a creator's payout account is verified).
3. Copy the signing secrets into `STRIPE_WEBHOOK_SECRET`. With two endpoints, separate them with a comma: `whsec_aaa,whsec_bbb`.
4. Test with card number `4242 4242 4242 4242`, any future expiry date and any CVC.

**Creator payouts (Stripe Connect):** in the Stripe dashboard enable **Connect** and choose Express accounts. The platform (you) is the seller of record: players pay you, and each creator's share (90% of price minus tax and the Stripe fee) is sent with a Transfer as soon as their payout account is verified; earlier earnings are held and sent then. Refunds reverse the transfer. Creators set this up under **Publish → Payouts**.

### Vibe Passes

Real sales default to off. Use accounts mode, HTTPS PUBLIC_URL, Connect payouts and Stripe test keys first. Set the platform webhook to 2025-08-27.basil and include invoice.paid, customer.subscription.updated, customer.subscription.deleted, checkout.session.completed, checkout.session.expired, checkout.session.async_payment_succeeded and charge.refunded at /api/stripe/webhook. Keep existing game events. Enable new sales with VIBE_PASSES_ENABLED=1. Turning it off leaves existing subscriptions and cancellation running. Development without Stripe simulates a nonrenewing month.

Test with two accounts before launch. Check the $4.99 USD subscription, renewal and cancellation, a gift and its redemption, tax settings, and net transfers in Stripe. Passes use destination charges outside game earnings. Subscription transfers use 90% and gifts transfer $4.49. Review tax treatment, fees and supported creator regions before enabling. Manage disputes, refunds, transfer reversals and suspended creator subscriptions in Stripe. Subscription refunds alone do not cancel renewal or revoke an already granted month.

**Tax:** set `STRIPE_TAX=1` after registering where you owe tax in **Stripe → Tax**. Games use the "video games (downloaded)" tax code.

**Refunds:** players refund themselves from **Profile → Purchase history** within 14 days and under 2 hours played; admins can refund any order in **Admin → Orders & refunds**.

Buying a game always requires an account. Free games are claimed without checkout. Orders show up under **Profile → Purchase history**.

## Separate games domain

Game code is untrusted, so in production it should come from a different site from the store.

1. Add a second custom domain to the same Render service, e.g. `play.yourgames.net`. It should be a different registrable domain from the store.
2. Set `GAMES_ORIGIN=https://play.yourgames.net` and `PUBLIC_URL=https://store.yourdomain.com`.

After that:
- The games domain serves **only** `/games`, `/sdk` and `/media`. It never serves the store or the API.
- The store no longer serves `/games`.
- Game files can only be framed by `PUBLIC_URL`.

## Offline play and signed packages

- **Pre-download.** After a purchase, the store downloads the game into the browser's Cache Storage. Files are stored by their sha256 hash, so an update only downloads the files that changed.
- **Signed builds.** Every build has a manifest (the list of files with their hashes) signed with `PACKAGE_SIGNING_KEY`. The browser checks the signature and every file's hash both when downloading and before each launch. A tampered or corrupted file is refused.
- **Playing offline.** A service worker keeps the store itself and your library data available offline. Installed games run from the local copy inside the same sandbox. Saves, achievements and playtime are queued while offline and uploaded on reconnect.
- **Settings.** Players can turn auto-download off, or remove downloads, under **Profile → Offline & downloads**.

## Publishing updates

1. Go to **Publish → Your games → Publish update**.
2. Upload the new build with a higher version number and patch notes.

What players see:
- Web players get the new version on their next launch.
- Players with a downloaded copy see an **Update** badge. The update is applied automatically at launch, and only the changed files download.
- Patch notes appear under **Library → What's new**.

## Render: quick start (Free instance, data resets)

1. Render → **New → Web Service** → choose your GitHub repo.
2. Fill in these settings:
   - **Language:** Node
   - **Root Directory:** leave empty
   - **Build Command:** `npm install`
   - **Start Command:** `node server/index.js`
   - **Instance Type:** Free
3. Under **Environment Variables**, add:
   - `ADMIN_PASSWORD`: a long password of your choice.
   - `PUBLIC_URL`: your `https://….onrender.com` address.
   - `PACKAGE_SIGNING_KEY`: the output of `npm run gen:signing-key`.
4. Click **Deploy**. Your site is live at `https://<name>.onrender.com`.

Free instances have no persistent disk. Accounts, purchases, saves and published games reset whenever the service restarts, redeploys or falls asleep. That's fine for showing Vibe-Games to people.

## Render: persistent (paid instance + disk)

Option A, a Blueprint:

1. Render → **New → Blueprint**, then pick the repo. It reads `render.yaml`.
2. Enter `ADMIN_PASSWORD` when asked.

Option B, a manual Web Service. Use the settings above, then:

1. Pick a paid instance type.
2. Under **Advanced → Disk**, add a disk with mount path `/var/data`.
3. Add the environment variable `DATA_DIR=/var/data`.

> **Coming from the Lantern blueprint?** `render.yaml` now names the service `vibe-games` and the disk `vibe-games-data`. Syncing an existing Blueprint with those names creates a *new* service and an empty disk. To keep your data, either rename the existing service in the Render dashboard, or change those two names in `render.yaml` back to `lantern` / `lantern-data` before syncing.

## Custom domain: vibe-games.com

1. In Render → your service → **Settings → Custom Domains**, add `vibe-games.com` and `www.vibe-games.com`.
2. At your registrar, add the DNS records Render shows (an `A`/`ALIAS` record for the apex, a `CNAME` for `www`). Render issues the TLS certificate automatically.
3. Set `PUBLIC_URL=https://vibe-games.com` and redeploy. Update Stripe's webhook URL and Google's OAuth redirect URI to the new domain too.
4. Optional, recommended for production: serve game files from a separate domain, e.g. `play.vibe-games.net`, pointed at the same service, and set `GAMES_ORIGIN=https://play.vibe-games.net`. A different registrable domain keeps untrusted game code away from player sessions.

## Any container host (Fly.io, Railway, a VPS)

```bash
docker build -t vibe-games .
docker run -p 8080:8080 -e ADMIN_PASSWORD=change-me -v vibe-games-data:/data vibe-games
```

Put it behind an HTTPS proxy such as Caddy or nginx, or use your host's built-in TLS.

## After deploying

- Open the site. Visitors can browse right away; the first time they press Play, Try demo, Buy or the wishlist heart they are asked to create a free account.
- To publish a game, go to **Publish**: create an account, confirm your email, accept the Creator Agreement, then upload a `.zip` (make one with `node scripts/pack.mjs <folder>`). Admins' own uploads go live straight away; everyone else's wait in **Admin → Review queue**.
- To wipe everything back to the seeded catalog, open **Profile → Reset entire site** as an admin.

## Email (Resend)

1. Create a Resend account, add the domain `vibe-games.com` and add the DNS records it shows (SPF, DKIM) at your registrar.
2. Create an API key and set `RESEND_API_KEY`. Set `EMAIL_FROM` to an address on the verified domain.
3. Check **Admin → Email outbox** after signing up: every email and its delivery status is listed there.

## Database, uploads and backups

- **Postgres:** set `DATABASE_URL` (the Blueprint wires Render Postgres up for you). On first start with an empty database, the existing `DATA_DIR/db.json` is imported. The server keeps data in memory and writes changes through, so run **one** instance.
- **Object storage:** create a Cloudflare R2 bucket (or S3), an API token with read/write on it, and set the `S3_*` variables. Endpoint for R2: `https://<account-id>.r2.cloudflarestorage.com`.
- **Backups:** `npm run backup` writes a gzipped snapshot to `backups/` and uploads it to the bucket; the Blueprint runs it daily as a cron job. Restore with `npm run restore -- backups/<file>` (or just the file name, to fetch it from the bucket) while the server is stopped. Also keep your database provider's own backups on.

## Ads (Google AdSense)

1. Set `ADSENSE_CLIENT` and deploy. Check `https://vibe-games.com/ads.txt`.
2. In AdSense, add `vibe-games.com` under Sites, verify with the ads.txt or meta tag option, and request review.
3. In AdSense → Privacy & messaging, publish the European regulations message. Google requires a certified consent tool for visitors in the EEA, UK and Switzerland.
4. Once approved, create one responsive **Display** unit, set its number as `ADSENSE_SLOT`, and deploy. Leave **Auto ads off**: the site places its own slots.

Ads appear on the store home, search and game pages (not on sample, placeholder or unpublished games), never to admins. Those pages get the looser CSP AdSense requires. All other pages, `/play` above all, keep the strict one, because downloaded games inherit the policy of the page they run in. Moving between the two kinds of page is a full page load. The list is in `public/js/ad-paths.js`; never add `/play` to it.

## Error tracking

Create a project in Sentry (platform: Node.js), copy its DSN into `SENTRY_DSN`. Server errors (500s, crashes) and browser errors are reported with the release (`RENDER_GIT_COMMIT`). For uptime, point a monitor (Better Stack, UptimeRobot) at `https://vibe-games.com/healthz`.

## Launch checklist

1. Company + Stripe account in a supported country; Connect (Express) and Tax set up; live keys in `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`.
2. Blueprint deployed; `PUBLIC_URL`, `PACKAGE_SIGNING_KEY`, `ADMIN_EMAILS` set; `DEMO_CONTENT=off`.
3. Resend domain verified; `RESEND_API_KEY` set. Sign up with your admin email and confirm it: `/admin` should open.
4. R2 bucket + `S3_*` set; run the backup job once from the Render dashboard and check `backups/` in the bucket.
5. `SENTRY_DSN` set; uptime monitor on `/healthz`.
6. Legal texts reviewed by a lawyer and the seller’s legal name, postal address and governing law added (`public/js/legal.js`), bump `LEGAL_VERSIONS` if the text changed.
7. Custom domain + `GAMES_ORIGIN` domain live over HTTPS; Stripe webhook and Google redirect URLs point at vibe-games.com.
8. Do a real £/$1 test purchase with a live card, refund it, and check the transfer and reversal in Stripe.

## Still prototype-grade

- The server holds data in memory (persisted to Postgres or the JSON file), so it runs as a single instance.
- Offline saves use last-write-wins when they sync.
- Games in local (offline) mode can't use `<script type="module">` or `eval`. Classic scripts, WASM, workers, images and audio all work.
- Without `STRIPE_SECRET_KEY` the checkout is the fake wallet, and without `GAMES_ORIGIN` games share the store's domain. They are still sandboxed either way.

## Large game uploads

Run one web instance with Node 22 or later. Use HTTPS (or localhost for development) and allow 8 MiB PUT bodies. The browser checks each part and the server stages it under DATA_DIR/staging. Inactive uploads expire after 24 hours at the next hourly sweep. A different file replaces that creator’s staged upload.

Size the persistent disk **before rollout**. Allow at least 3 GiB free per simultaneous maximum-size inspection plus headroom for the database, media, and all installed versions. The Blueprint proposes a 10 GB disk. Check the actual disk and pricing on existing services. R2 backs up published builds and can serve large assets directly. The server retains a local copy. Publishing returns after local installation while the backup runs in the background. Startup backfill retries missing objects.

By default uploads go through the app. For direct browser PUTs to a private R2 or S3 bucket, configure the S3 variables above, allow PUT from the exact platform origin in bucket CORS (allow Content-Type), permit the service to read, write and delete objects under staging/, and expire that prefix after one day to remove abandoned parts. Set DIRECT_PACKAGE_UPLOADS=1 and restart. The server issues 15-minute URLs for individual parts, retrieves each part for verification and local staging, and deletes the temporary object. Failed direct transfers retry through the app. Test from the deployed origin and confirm PUTs reach the bucket before relying on direct uploads.

## Direct game asset delivery from Cloudflare R2

Keep the bucket **private**. It can contain database backups. Use the existing S3 credentials, bucket name and R2 API endpoint (`https://<account-id>.r2.cloudflarestorage.com`), with region `auto`. Direct downloads are independent of direct uploads.

In R2 → bucket → Settings → CORS, add the following read rule to the existing array. Preserve any existing PUT rule for uploads. The wildcard accommodates the sandboxed game's opaque origin. Each download still requires a signed URL.

```json
[
  {
    "AllowedOrigins": ["*"],
    "AllowedMethods": ["GET", "HEAD"],
    "AllowedHeaders": ["Range"],
    "ExposeHeaders": ["Content-Range", "Accept-Ranges", "ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

After deployment, open a published game with DevTools Network open and caching disabled. For a supported file of at least 1 MiB (such as .data, .pck, .wasm, .glb or .mp4), expect a 307 from /games/ followed by a 200 or 206 from R2. Treat the destination URL as a temporary credential. Avoid copying it into logs or tickets. For a command-line check, use GET rather than HEAD and omit the Location header from output.

```sh
curl --silent --range 0-0 --output /dev/null --write-out '%{http_code}\n' 'https://<games-host>/games/<id>/<version>/<asset>'
```

The server checks one byte before redirecting, caches success for five minutes and retries failed checks after 30 seconds. Missing objects, incompatible MIME types, CORS issues or probe timeouts keep delivery on the app when a local copy exists. Older R2 objects stored as application/octet-stream may need their Content-Type updated to match server/mime.js. HTML, JavaScript, the game entry file and small files stay on the app. If R2 fails after a redirect, the browser can see an error until the redirect expires. Set DIRECT_GAME_ASSETS=0 and restart to disable new redirects.

Render still handles initial requests, backup transfers and local responses. R2 handles the redirected bytes. R2 storage and request charges can still apply.

### Storefront media

Direct store media delivery follows DIRECT_GAME_ASSETS by default. Set DIRECT_STORE_MEDIA=0 to disable it independently. The same private R2 bucket and read CORS rule cover trailers, covers, banners, featured art and screenshots, regardless of size. The service identity needs read and write access to media/. No public domain is required.

On first access, older generic media objects are restored locally if needed and refreshed with the correct browser MIME type after a size check. Bundled images and the sample trailer are mirrored on demand under media/_bundled/ using a content hash. The initial request can use the local file while the copy finishes. Test a catalog media path with a one-byte GET as above. A 307 followed by a 206 from R2 indicates successful delivery. Browser navigation directly to a file stays on the sandboxed host.

Featured and gallery trailers start muted after 250 ms with at least 40% of the video visible, pause offscreen or in background tabs, and release their source on navigation. Chart trailers play on demand. Reduced motion, data saving and slow 2G connections disable automatic previews.
