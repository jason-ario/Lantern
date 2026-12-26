# Publishing your game on Vibe-Games

The full, interactive version of this guide is on the Vibe-Games site at **`/developers`**. It includes an earnings calculator and a launch checklist. This file is the same guide for people reading the repo.

You vibed it. Now ship it. If you built it with AI and it runs in a browser, it can be on Vibe-Games, free or at a price you set. Players own it forever, can play it instantly or offline, and get cloud saves and achievements built in.

---

## 1. Earning money

- **Publishers keep 90% of net revenue** under the default split. For eligible stream sales, the streamer earns 5% and Vibe-Games keeps 5%. Each payout rounds down to whole cents.
- **Streaming someone else’s game?** Choose Gameplay at `/broadcast` and select the game. Viewers can buy directly from the live stream or its public replay. Self-purchases, free claims and your own games earn no extra commission. Refunds reverse commissions.
- **Creator dashboard** at `/dashboard` shows channel activity, sales and payouts. Demo wallet earnings are for testing only.
- **One-time purchase.** Choose a price tier from $2.99 to $19.99, or make the game free. There are no subscriptions, ads or per-play fees.
- **Demos sell games.** The optional 5-minute demo lets anyone try the game first. Their progress carries into the full game when they buy.
- **Updates are free to ship.** Owners get every update at no extra cost.
- **Track sales** under **Publish → Your games**. Each game shows its sales and your share.

### Sharing a referral link

Open **Creator dashboard → Game referral links**, select another publisher’s released paid game and choose **Create and copy link**. The same game always gives you the same link. Use it in a Twitch panel, a YouTube description or a social post, even when you’re offline. Include a disclosure such as “I earn a commission if you buy through this link.”

The latest valid link for that game gets credit if the buyer starts checkout in the same browser tab, including after signing in or playing the demo. Direct purchases from a live stream or replay credit that broadcast instead. Each order earns at most one commission. The dashboard shows link sales, refunds and commissions by game.

> **Payouts.** Your share is 90% of *net* revenue: the price minus sales tax/VAT and the card processing fee. Payouts go through Stripe Connect: set them up once under **Publish → Payouts**, then each sale is transferred to you automatically. Earnings made before setup are held and sent when you finish; refunded sales are reversed. Operators can change the split with the `CREATOR_SHARE` environment variable. The full terms are in the Creator Agreement (`/legal/creators`).

| Price | $2.99 | $4.99 | $7.99 | $9.99 | $14.99 | $19.99 |
|---|---|---|---|---|---|---|
| You keep up to | $2.69 | $4.49 | $7.19 | $8.99 | $13.49 | $17.99 |

These amounts are before card fees. Card fees are usually a few percent plus a fixed amount per sale.

## 2. Quick start (about 10 minutes)

1. **Download the starter kit** from `/creator/vibe-games-starter.zip`. The source is in [`samples/starter`](samples/starter). It's a small complete game, "Firefly Jar", with cloud saves, achievements and pause handling.
2. **Run it locally.** Open a terminal in the unzipped folder, run `npx serve -l 8000` or `python -m http.server 8000`, then open `http://localhost:8000`. Outside Vibe-Games, the included `vibe-dev.js` stands in for the SDK: saves go to localStorage and achievements are logged to the console.
3. **Vibe it into your game.** Open the folder in your AI tool (Claude Code, Cursor, Copilot, …), tell it to read `VIBE.md` first, then describe the game you want. Or drop in your own game and keep the three `<script>` tags from `index.html`.

   `VIBE.md` is a short brief written for coding assistants: package format, SDK calls, what the sandbox blocks (network, ES modules, `eval`, `localStorage`) and the quality bar. It's also at `/creator/VIBE.md` and has a copy button on `/developers`.
4. **Zip it.** Zip the folder contents. You can also run `node scripts/pack.mjs path/to/game` from this repo.
5. **Publish.** Go to **Publish**, drop the zip, fill in the store page and the vibe, then click **Ship it**.

## 3. Package format

```
my-game/
  manifest.json     describes the game
  index.html        entry page, loads the SDK
  game.js           your code (bundled into classic scripts)
  assets/           images, audio, fonts, wasm …
```

```json
{
  "name": "Firefly Jar",
  "version": "1.0.0",
  "entry": "index.html",
  "sdk": "1",
  "input": ["mouse", "touch"],
  "achievements": [
    { "id": "first_catch", "name": "First Light", "description": "Catch your first firefly." }
  ]
}
```

| Field | Required | Meaning |
|---|---|---|
| `name` | yes | The game's name. The store title you enter when publishing takes priority. |
| `version` | yes | `1.0.0` style. Every update needs a higher version. |
| `entry` | yes | The HTML file to open, relative to the zip root. |
| `sdk` | yes | Always `"1"`. |
| `achievements` | no | `{ id, name, description }`. Ids are `lowercase_snake_case`, up to 40 characters. |
| `input`, `runtime` | no | Informational for now. |

Limits:
- Up to 1 GB per upload (1,073,741,824 bytes), 2 GB extracted, 2,000 entries including folders, and 1 MB for manifest.json.
- If interrupted, select the same file again within 24 hours. Only one staged build per creator is kept. Selecting a different build replaces it.
- For faster launches, compress assets and load levels on demand. Players can download builds over 100 MB manually from their Library for offline play. Browser memory and storage limits apply.
- File paths may use `A–Z a–z 0–9 . _ - /` and spaces.
- Published versions are immutable.

## 4. Platform SDK

Load the SDK with this exact path. Vibe-Games serves it, so don't bundle it into your zip.

```html
<script src="/sdk/v1/platform-sdk.js"></script>
<script src="vibe-dev.js"></script>  <!-- optional: runs outside Vibe-Games -->
<script src="game.js"></script>
```

```js
const launch = await Platform.ready();          // { gameId, gameTitle, version, mode: 'full'|'demo', locale, sdk, runtime }
const player = await Platform.user.getCurrentUser(); // { id, displayName }, pseudonymous and per game

const save = (await Platform.storage.load('progress')) ?? { level: 1 };
await Platform.storage.save('progress', save);  // { revision, savedAt }

await Platform.achievements.unlock('first_catch'); // { id, newlyUnlocked, unlockedAt }

Platform.game.onPause(() => game.pause());
Platform.game.onResume(() => game.resume());
Platform.game.onExit(() => Platform.storage.save('progress', save)); // up to ~1.5 s before quit
```

| Call | Returns | Notes |
|---|---|---|
| `ready()` | launch context | `mode` is `'demo'` during a demo |
| `user.getCurrentUser()` | `{ id, displayName }` | id is stable per player, per game |
| `storage.save(key, value)` | `{ revision, savedAt }` | Any JSON value up to 256 KB. Keys match `[A-Za-z0-9_.-]{1,64}` |
| `storage.load(key)` | value or `null` | |
| `storage.list()` | `[{ key, sizeBytes, updatedAt }]` | |
| `storage.remove(key)` | `true` | |
| `achievements.unlock(id)` | `{ id, newlyUnlocked, unlockedAt }` | Idempotent. The id must be in the manifest |
| `achievements.list()` | `[{ id, name, description, unlockedAt }]` | |
| `game.onExit / onPause / onResume(fn)` | – | Lifecycle hooks |
| `game.exit()` | `true` | Asks Vibe-Games to close the game |
| `game.reportPlaytime()` | `{ sessionSeconds }` | Optional |

Errors reject with a `code`:

| Code | Meaning |
|---|---|
| `invalid_key` | Bad save key |
| `invalid_value` | Value isn't JSON |
| `too_large` | Save is over 256 KB |
| `save_failed` | The save couldn't be stored |
| `invalid_id` | Bad achievement id |
| `unlock_failed` | Achievement id isn't in the manifest |
| `rate_limited` | More than 30 calls per second |
| `unknown_method` | The method name doesn't exist |
| `closed` | The game is shutting down |

## 5. Saves that last

- Save at checkpoints, such as level ends, unlocks, every minute or so, and in `onExit`. Don't save every frame.
- Put a version number (`v`) in your save data so later builds can migrate old saves.
- Use one key per slot or per system to stay well under 256 KB.
- Offline play is automatic. Offline saves are uploaded later, and if two devices both played offline, the last upload wins.

## 6. What games can and can't do

Games run in a sandbox, isolated from the store, player accounts and other games.

**Works:**
- Canvas, WebGL, WebGL2 and WASM
- Web Audio (start it after the first click or tap)
- Workers from your own files
- Pointer lock, keyboard, touch and gamepad
- `fetch()` of files inside your package
- CSS, fonts and images bundled in your package

**Doesn't work:**
- Requests to other servers, including CDNs, analytics, ads and external APIs
- `localStorage`, IndexedDB and cookies (use `Platform.storage`)
- Popups, forms, iframes and navigating away
- `<script type="module">` and `eval` in downloaded copies
- Multithreaded builds that need SharedArrayBuffer

If you use modules, bundle them into one classic script, for example `npx esbuild src/main.js --bundle --format=iife --outfile=game.js`.

## 7. Test before you ship

1. Test locally with `vibe-dev.js`. It enforces the same limits as the real runtime.
2. Drop the zip on **Publish** to run the package check. Fix every error.
3. After publishing, play from your library. Quit and relaunch to check that the save loads. Try it on a phone. Download it, turn off Wi-Fi and play again.

## 8. Publishing

Anyone can become a creator: create an account, confirm your email, and accept the Creator Agreement on the Publish page.

On the Publish page, provide:
- The zip
- A title (2–60 characters) and developer name
- A price, a short description and a longer description
- Up to 8 tags
- Key art: one PNG, JPG or WebP image up to 8 MB, cropped for the capsule, header and banner, so keep the subject centred
- **Featured art** (optional): 1780×840 with your game's logo on it. If your game is featured on the store home, this picture is shown exactly as you made it, with nothing printed over it. Without it, the banner is used. Leave the logo off the banner and header: those pages add it for you
- Up to 6 screenshots, 16:9 at 1280×720 or larger. Reorder, remove or add them any time from **Edit store page** (drag them, or use the arrows)
- Optional trailer: MP4 (H.264 + AAC) or WebM, 16:9, up to 200 MB. It always plays first on your store page, and when your game is in the Featured slot on the store home it plays there instead of the banner (muted until the player turns sound on). Upload or replace it at publish time or from **Edit store page**
- Whether to offer the demo
- **The vibe:** the AI tools you built it with (at least one, up to five), and optionally the prompt that started it (up to 400 characters) and roughly how many hours it took. It shows on your store page under "How it was vibed", and players can browse and search by tool.

Every new game and every update is reviewed by a person before players see it, usually within a couple of days. You can play your game and preview its store page while it waits. You're emailed when it's approved, or with the reviewer's note if it needs changes. After publishing you can edit the store page (price, text, tags, vibe) from **Publish → Your games → Edit page**; those edits go live straight away.

## 9. Updates

Go to **Publish → Your games → Publish update**, upload a higher version and write patch notes.

- Players see the notes in **Library → What's new**.
- Downloaded copies only fetch files that changed.
- Keep existing achievement ids. You can add new ones.
- Migrate old saves in code.

## 10. How discovery works

Nobody hand-picks the store. Every shelf is built from how players actually play, and there's no review queue or fee to get in.

1. **Discovery window.** Every new game goes on the **Fresh off the prompt** shelf until it has had 200 players or 30 days pass. Games with the fewest players are shown first, so each one gets a fair first audience.
2. **Vibe Score (0–100).** Built from five signals. Until enough people have played, scores start near a neutral middle, so a handful of players can't make or break a game.
3. **Promotion.** After the window, games scoring **45+** go to the front page, Trending, Hidden gems and recommendations. The rest stay listed: searchable, buyable and with a store page. Scores update continuously, so a good update can get a game promoted later.
4. **Launch health.** If most launches fail to connect to Vibe-Games or throw uncaught errors, the game is taken off shelves until a fixed update is published.

| Signal | Weight | What it measures |
|---|---|---|
| Hook | 30% | Share of players who play 15+ minutes |
| Retention | 25% | Share of players who come back on another day |
| Engagement | 20% | Median minutes per player (full credit at 2 hours) |
| Conversion | 15% | Paid: demo players who buy. Free: people who claim it and then actually play |
| Reach | 10% | Players in the last 28 days |

- **Free and paid compete equally.** The score uses per-player rates, not revenue, so a free game can top the front page. Revenue only decides **Top Sellers**.
- **Fair counting.** At most 3 players from one network count, and your own plays and purchases are ignored.
- **See your numbers.** Under **Publish → Your games**, click a game's status to see its score, each signal compared with the average promoted game, and your biggest opportunity.

The algorithm lives in [`server/ranking.js`](server/ranking.js), and its thresholds are in `RANK` at the top of that file.
