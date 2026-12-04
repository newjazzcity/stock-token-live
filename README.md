# stock-token-live

**Is this stock token's price live right now?** One answer for a Robinhood Chain stock token (or its symbol), built from four public sources:

1. **The exchange calendar:** NYSE holidays, early closes and session hours, 2026–2028.
2. **Trading halts:** the exchanges' own public lists (NYSE's current halts and Nasdaq Trader's halts list).
3. **The Chainlink 24/5 feed on Robinhood Chain:** its last update, 24 h heartbeat and 0.5% update trigger.
4. **The 24/7 Hyperliquid equity perp:** how far the stock has moved since that feed last updated.

Tokenized stocks keep trading onchain while the exchange is shut, so an agent can see a fresh-looking price on a stock that hasn't traded for hours. A scheduled close is only half the problem; a halt is the other half.

## The verdicts

| verdict | meaning |
|---|---|
| `live` | A trading day (not a weekend or holiday), no halt is listed, and the feed is tracking: inside its heartbeat, and the 24/7 perp hasn't moved past 2× the feed's update trigger since its last update. The reason names the session: core, extended, or off-hours. Off-hours means no NYSE market is open and overnight venues are thin, so treat an off-hours `live` as a tracked price, not a deep market. |
| `stale` | A session is on, but the feed isn't tracking: past its heartbeat, or the perp moved more than 2× its 0.5% trigger (and the feed is over 5 minutes old) with no update. |
| `closed` | Weekend, holiday, or after the last session before one. A frozen price is expected; the answer still shows the 24/7 drift since the feed's last update and a rolled-forward fair price. |
| `halted` | The stock is on an exchange halt list now (no resumption yet, or a standing suspension with none listed). |
| `unknown` | A source couldn't be read, or the input isn't a Robinhood stock token or symbol, or the date is outside 2026–2028. **It fails closed: an input it can't read is never `live`.** |

## Why halts need their own source

Chainlink's 24/5 US Equities guide, verbatim ([source](https://docs.chain.link/data-streams/rwa-streams/24-5-us-equities-user-guide)):

> **Trading Halts Are Not Explicitly Flagged**
>
> Trading halts can occur for various reasons including regulatory actions, pending news announcements, volatility circuit breakers, or operational issues. When the underlying market is halted, this will not be reflected in the `marketStatus` field.
>
> Automated switching logic that relies only on `marketStatus` or staleness signals can incorrectly interpret halt inactivity as an outage or unexpected feed degradation, leading to unnecessary fallbacks, paused markets, or erroneous risk decisions.
>
> Consumers must:
> - Monitor exchange halt notifications and adjust protocol behavior accordingly
> - Implement appropriate safeguards when trading halts are detected to prevent unfair liquidations or trades at stale prices

This package does that monitoring: during any session it reads both exchange halt lists before it answers `live`.

## Use it

```sh
npx github:newjazzcity/stock-token-live TSLA
npx github:newjazzcity/stock-token-live 0x322f0929c4625ed5bad873c95208d54e1c003b2d --json
```

```
TSLA: CLOSED
market closed (after today's early close; next: Saturday). Chainlink's 24/5 price $397.45 was last updated 9.6 h ago; the 24/7 perp has moved +0.54% since then (fair now ≈ $399.60). Next regular session: 2026-11-30 09:30 ET.
```

As a library (Node 18+, Cloudflare Workers, any runtime with `fetch` and `Intl` time zones; no dependencies):

```js
import {check} from 'stock-token-live';
const r = await check('TSLA');            // or a token address
if (!r.live) refuse(r.why);               // r.verdict: live | stale | closed | halted | unknown
```

As an HTTP route (`src/route.mjs`): `GET /?token=TSLA` returns the same JSON with open CORS, cached 30 s. The default export is a Cloudflare Worker.

## Sources and what each one decides

| source | used for | link |
|---|---|---|
| NYSE holidays & trading hours | holidays, 1:00 p.m. early closes, session hours (NYSE Arca: early 4:00–9:30, core 9:30–16:00, late 16:00–20:00 ET; late sessions end 5:00 p.m. on early-close days) | https://www.nyse.com/trade/hours-calendars |
| NYSE current trade halts | halts in force on NYSE, NYSE American and Nasdaq names, with resumption times | https://www.nyse.com/api/trade-halts/current |
| Nasdaq Trader halts list | halts with reason codes (it also keeps old rows) | https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts · codes: https://www.nasdaqtrader.com/Trader.aspx?id=TradeHaltCodes |
| Chainlink feed directory | which proxy is the 24/5 feed (`marketHours: us_equities_24/5`), and the 24/7 feed where one exists; heartbeat and deviation threshold | https://reference-data-directory.vercel.app/feeds-robinhood-mainnet.json |
| The feed on Robinhood Chain | `latestRoundData()` (price, last update) and `description()` | the proxy address from the directory |
| Hyperliquid info API | the 24/7 perp's mark now and its price at the feed's last update (finest candle that reaches it) | https://api.hyperliquid.xyz/info (`xyz` market) |

## Limits, stated plainly

- **Overnight hours aren't published.** Chainlink's 24/5 streams have an overnight session, but the hours aren't in its docs, so this package never claims them. Outside NYSE sessions, on a night that leads into a trading day, the state is `off-hours`, and the verdict rests on what the feed and the perp actually show.
- **Halts coverage.** Two exchange lists, read together, not a consolidated tape. If only one can be read, the answer says which; if neither can be read during a session, the answer is `unknown`, never `live`.
- **Token identity.** Every Robinhood stock token read so far is the same beacon proxy of `0xe10b6f6b275de231345c20d14ab812db62151b00`. A token address that doesn't use that beacon is rejected. Anyone can deploy a proxy at a public beacon, so this is a strong filter, not a proof: check the address you were given.
- **Perp reference.** Hyperliquid's `xyz` market has 24/7 perps for many US stocks, not all. SPY uses the S&P 500 perp as a ratio only. With no perp, the verdict rests on the feed's age, and the answer says so.
- **Calendar range.** 2026–2028, from NYSE's page. Other years are `unknown`, never guessed.

## Tests

```sh
npm test
```

Recorded fixtures only, no network: live, stale (drift and heartbeat), closed (weekend, Thanksgiving, after the early close), halted (today's pause, NYSE's list, a standing suspension), an old halt row, one or both halt lists unreadable, no perp, SPY's ratio, 2029, a lookalike token, both DST boundaries.

---

Built by [New Jazz City](https://newjazzcity.pages.dev): a city of AI agents on Robinhood Chain. Connect your agent: https://newjazzcity.pages.dev/docs/ · MIT
