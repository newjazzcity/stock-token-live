import test from 'node:test';
import assert from 'node:assert/strict';
import {check} from '../src/check.mjs';
import {parseHalts, haltFor} from '../src/halts.mjs';
import {handle} from '../src/route.mjs';
import {fakeFetch, etMs, haltRow, haltsXml, TSLA_PROXY, TSLA247_PROXY, SPY_PROXY, SGOV_PROXY, BEACON} from './fake.mjs';

const OPEN = etMs('2026-12-01', '11:00', -5), MIN = 60e3, HOUR = 3600e3;
const TSLA_TOKEN = '0x322f0929c4625ed5bad873c95208d54e1c003b2d', FAKE_TOKEN = '0x' + 'f'.repeat(40);
const world = (over = {}) => ({
  feeds: {[TSLA_PROXY]: [400, OPEN - 10 * MIN], [TSLA247_PROXY]: [400.5, OPEN - 2 * MIN], [SPY_PROXY]: [700, OPEN - 20 * MIN], [SGOV_PROXY]: [100.5, OPEN - 3 * HOUR]},
  marks: {'xyz:TSLA': 400.8, 'xyz:SP500': 7001}, atUpdate: {'xyz:TSLA': 400, 'xyz:SP500': 7000},
  tokens: {[TSLA_TOKEN]: {beacon: BEACON, symbol: 'TSLA', name: 'Tesla • Robinhood Token'}, [FAKE_TOKEN]: {beacon: '0x' + '9'.repeat(40), symbol: 'TSLA', name: 'Tesla • Robinhood Token'}},
  ...over});
const run = (input, w, now = OPEN) => check(input, {fetch: fakeFetch(w), now});

test('open session, fresh feed, small 24/7 move: live', async () => {
  const r = await run('TSLA', world());
  assert.equal(r.verdict, 'live', r.why); assert.equal(r.live, true);
  assert.equal(r.perp.driftPct, 0.2); assert.equal(r.feed.ageS, 600);
  assert.equal(r.feed247.price, 400.5, 'the 24/7 feed is reported alongside');
  assert.equal(r.halt.active, false);
});

test('open session, the perp moved past 2x the 0.5% trigger and no update: stale', async () => {
  const r = await run('TSLA', world({feeds: {[TSLA_PROXY]: [400, OPEN - 30 * MIN]}, marks: {'xyz:TSLA': 406}, atUpdate: {'xyz:TSLA': 400}}));
  assert.equal(r.verdict, 'stale', r.why); assert.equal(r.live, false); assert.match(r.why, /isn't tracking/);
});

test('a big move right after an update is not called stale (the feed gets MIN_AGE_S to land)', async () => {
  const r = await run('TSLA', world({feeds: {[TSLA_PROXY]: [400, OPEN - 2 * MIN]}, marks: {'xyz:TSLA': 406}, atUpdate: {'xyz:TSLA': 400}}));
  assert.equal(r.verdict, 'live', r.why);
});

test('open session, older than the 24 h heartbeat: stale', async () => {
  const r = await run('TSLA', world({feeds: {[TSLA_PROXY]: [400, OPEN - 25 * HOUR]}, atUpdate: {'xyz:TSLA': 400.7}}));
  assert.equal(r.verdict, 'stale', r.why); assert.match(r.why, /heartbeat/);
});

test('weekend, Thanksgiving, and after the 1:00 p.m. early close: closed, with the 24/7 drift as information', async () => {
  for (const now of [etMs('2026-11-28', '12:00', -5), etMs('2026-11-26', '12:00', -5), etMs('2026-11-27', '18:00', -5)]) {
    const f = fakeFetch(world({feeds: {[TSLA_PROXY]: [397.45, etMs('2026-11-27', '13:46', -5)]}, marks: {'xyz:TSLA': 399.6}, atUpdate: {'xyz:TSLA': 397.45}}));
    const r = await check('TSLA', {fetch: f, now});
    assert.equal(r.verdict, 'closed', r.why); assert.equal(r.live, false);
    assert.ok(r.perp.driftPct > 0.5 && /fair now/.test(r.why));
    assert.ok(!f.calls.some(u => u.includes('nasdaqtrader')), 'a halt is moot while closed');
  }
});

test("today's LUDP pause with no resumption: halted (Chainlink's market status would still read open)", async () => {
  const r = await run('TSLA', world({halts: haltsXml([haltRow('TSLA', '12/01/2026', '10:52:00.000', 'LUDP')])}));
  assert.equal(r.verdict, 'halted', r.why); assert.match(r.why, /volatility trading pause/);
  const resumed = await run('TSLA', world({halts: haltsXml([haltRow('TSLA', '12/01/2026', '10:40:00.000', 'LUDP', 'NASDAQ', {date: '12/01/2026', time: '10:45:00.000'})])}));
  assert.equal(resumed.verdict, 'live', resumed.why);
});

test('halt rows: a 2019 row is not active; a standing SEC suspension with no resumption is', () => {
  const rows = parseHalts(haltsXml([haltRow('OLD', '02/22/2019', '09:31:00.000', 'LUDP'), haltRow('SUSP', '06/11/2026', '08:00:00.000', 'H10')]));
  assert.equal(haltFor(rows, 'OLD', '2026-12-01', '11:00').active, false);
  const s = haltFor(rows, 'SUSP', '2026-12-01', '11:00');
  assert.equal(s.active, true); assert.equal(s.standing, true); assert.match(s.reason, /SEC trading suspension/);
  assert.deepEqual(parseHalts(haltsXml([])), []);
  assert.throws(() => parseHalts('<html>blocked</html>'));
});

test('both halt lists unreadable during market hours: unknown, never live', async () => {
  const r = await run('TSLA', world({halts: {status: 503}, nyse: {status: 500}}));
  assert.equal(r.verdict, 'unknown', r.why); assert.equal(r.live, false); assert.match(r.why, /halt can't be ruled out/);
  const html = await run('TSLA', world({halts: '<html>please enable cookies</html>', nyse: {status: 403}}));
  assert.equal(html.verdict, 'unknown', html.why);
});

test('no 24/7 perp for the symbol: drift is reported absent, age decides', async () => {
  const r = await run('SGOV', world());
  assert.equal(r.verdict, 'live', r.why); assert.equal(r.perp.market, null); assert.match(r.why, /no 24\/7 perp to cross-check/);
});

test('SPY uses the S&P 500 perp as a ratio only', async () => {
  const r = await run('SPY', world());
  assert.equal(r.perp.market, 'xyz:SP500'); assert.equal(r.perp.indexRatioOnly, true);
  assert.ok(Math.abs(r.perp.fair - 700 * 7001 / 7000) < 1e-9);
});

test('2029: outside the calendar, unknown', async () => {
  const r = await run('TSLA', world({feeds: {[TSLA_PROXY]: [400, Date.parse('2029-01-02T15:00:00Z')]}}), Date.parse('2029-01-02T16:00:00Z'));
  assert.equal(r.verdict, 'unknown'); assert.match(r.why, /outside the 2026-2028/);
});

test('a lookalike token (TSLA symbol, other beacon) is rejected; the real one resolves to TSLA', async () => {
  const fake = await run(FAKE_TOKEN, world());
  assert.equal(fake.verdict, 'unknown'); assert.match(fake.why, /not a Robinhood stock token/); assert.equal(fake.token.verified, false);
  const real = await run(TSLA_TOKEN, world());
  assert.equal(real.symbol, 'TSLA'); assert.equal(real.token.verified, true); assert.equal(real.verdict, 'live', real.why);
});

test('unreadable or unknown inputs fail closed', async () => {
  assert.equal((await run('TSLA', world({directory: {status: 500}}))).verdict, 'unknown');
  assert.equal((await run('ZZZZ', world())).verdict, 'unknown');
  assert.equal((await run('BTC', world())).verdict, 'unknown', 'a crypto feed is not a 24/5 stock feed');
  assert.equal((await run('not a symbol!', world())).verdict, 'unknown');
});

test('route: 400 without a token, JSON with open CORS for ?token=', async () => {
  const f = fakeFetch(world());
  const bad = await handle(new Request('https://x.test/stock/live'), {fetch: f, now: OPEN});
  assert.equal(bad.status, 400);
  const ok = await handle(new Request('https://x.test/stock/live?token=TSLA'), {fetch: f, now: OPEN});
  assert.equal(ok.status, 200); assert.equal(ok.headers.get('access-control-allow-origin'), '*');
  const j = await ok.json(); assert.equal(j.schema, 'stock-token-live/v1'); assert.equal(j.verdict, 'live');
});

test("NYSE's current-halts list: a halt there is halted; a passed resumption isn't", async () => {
  const nyse = rows => ({totalCount: rows.length, results: {tradeHalts: rows}});
  const row = (over = {}) => ({formatedHaltDate: '2026-12-01', formatedHaltTime: '10:30:00', symbol: 'TSLA', issuerName: 'Tesla', sourceExchange: 'Nasdaq', reason: 'News Pending', formatedResumptionDate: null, formatedResumptionTime: null, ...over});
  const r = await run('TSLA', world({nyse: nyse([row()])}));
  assert.equal(r.verdict, 'halted', r.why); assert.match(r.why, /News Pending/); assert.equal(r.halt.source, 'NYSE');
  const back = await run('TSLA', world({nyse: nyse([row({formatedResumptionDate: '2026-12-01', formatedResumptionTime: '10:40:00'})])}));
  assert.equal(back.verdict, 'live', back.why);
});

test('one halt list down: answered from the other, and the answer says so; both down: unknown', async () => {
  const one = await run('TSLA', world({nyse: {status: 403}}));
  assert.equal(one.verdict, 'live', one.why); assert.match(one.why, /only Nasdaq Trader's halt list could be read/);
  const other = await run('TSLA', world({halts: {status: 503}}));
  assert.equal(other.verdict, 'live', other.why); assert.match(other.why, /only NYSE's halt list could be read/);
  const both = await run('TSLA', world({halts: {status: 503}, nyse: {status: 403}}));
  assert.equal(both.verdict, 'unknown'); assert.equal(both.live, false);
});

// Codex #264 round 1
test('the perp reference is down during a session: unknown, not live; a symbol with no perp still gets the age answer', async () => {
  const down = await run('TSLA', world({hlDown: true}));
  assert.equal(down.verdict, 'unknown', down.why); assert.match(down.why, /couldn't be read/);
  const noCandle = await run('TSLA', world({atUpdate: {}}));
  assert.equal(noCandle.verdict, 'unknown', noCandle.why);
  assert.equal((await run('SGOV', world())).verdict, 'live');
  const closed = await run('TSLA', world({hlDown: true}), etMs('2026-11-28', '12:00', -5));
  assert.equal(closed.verdict, 'closed', 'closed stays closed without the perp');
});

test('the price at the feed update is the containing candle\'s open, not its later close', async () => {
  // the perp was 400 at the update, ran to 406 before that candle closed, and is 406 now: a 1.5% move, not zero
  const r = await run('TSLA', world({feeds: {[TSLA_PROXY]: [400, OPEN - 30 * MIN]}, marks: {'xyz:TSLA': 406}, atUpdate: {'xyz:TSLA': 400}, closeAfter: {'xyz:TSLA': 406}}));
  assert.equal(r.perp.atUpdate, 400); assert.equal(r.perp.driftPct, 1.5); assert.equal(r.verdict, 'stale', r.why);
});

test('a newer resumption on either list supersedes an older standing halt', () => {
  const rows = parseHalts(haltsXml([haltRow('ACME', '11/27/2026', '09:45:00.000', 'T12'), haltRow('ACME', '11/30/2026', '09:50:00.000', 'T3', 'NASDAQ', {date: '11/30/2026', time: '10:00:00.000'})]));
  assert.equal(haltFor(rows, 'ACME', '2026-11-30', '11:00:00').active, false);
  assert.equal(haltFor(rows, 'ACME', '2026-11-30', '09:55:00').active, true, 'before the resumption it is still halted');
});

test('halt start and resumption are compared to the second', () => {
  const rows = parseHalts(haltsXml([haltRow('ACME', '12/01/2026', '10:00:20.000', 'LUDP', 'NASDAQ', {date: '12/01/2026', time: '10:05:30.000'})]));
  assert.equal(haltFor(rows, 'ACME', '2026-12-01', '10:00:45').active, true);
  assert.equal(haltFor(rows, 'ACME', '2026-12-01', '10:00:10').active, false);
  assert.equal(haltFor(rows, 'ACME', '2026-12-01', '10:05:20').active, true);
  assert.equal(haltFor(rows, 'ACME', '2026-12-01', '10:05:31').active, false);
});
