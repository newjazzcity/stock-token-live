#!/usr/bin/env node
// stock-token-live <SYMBOL | 0xTOKEN> [--json]: is this Robinhood Chain stock token's price live right now?
import {check} from '../src/check.mjs';

const args = process.argv.slice(2), json = args.includes('--json'), input = args.find(a => !a.startsWith('--'));
if (!input) { console.error('usage: stock-token-live <SYMBOL | 0xTOKEN> [--json]   e.g. stock-token-live TSLA'); process.exit(2); }
const r = await check(input);
if (json) { console.log(JSON.stringify(r, null, 1)); process.exit(r.verdict === 'unknown' ? 1 : 0); }
const line = (k, v) => v != null && console.log(k.padEnd(10), v);
console.log(`${r.symbol || r.input}: ${r.verdict.toUpperCase()}`);
console.log(r.why);
line('session', r.session && `${r.session.state} · ${r.session.et}`);
line('feed', r.feed && `${r.feed.name} ${r.feed.proxy} · ${r.feed.price} · updated ${r.feed.updatedAt}`);
line('feed 24/7', r.feed247 && (r.feed247.error ? `${r.feed247.name} (${r.feed247.error})` : `${r.feed247.name} · ${r.feed247.price} · updated ${r.feed247.updatedAt}`));
line('perp', r.perp?.market && `${r.perp.market} mark ${r.perp.mark} · ${r.perp.driftPct ?? '?'}% since the feed update (${r.perp.interval} candle)`);
line('halt', r.halt && (r.halt.error ? `unreadable: ${r.halt.error}` : r.halt.active ? `${r.halt.reason} since ${r.halt.since}` : 'none listed now'));
line('token', r.token && `${r.token.address} · ${r.token.name} · ${r.token.verified ? 'Robinhood token beacon' : 'NOT a Robinhood token'}`);
process.exit(r.verdict === 'unknown' ? 1 : 0);
