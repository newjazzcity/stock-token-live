// HTTP route: GET <path>?token=<0x… or SYMBOL>  →  the check as JSON. Runs as a Cloudflare Worker (export default) or inside
// any fetch-style server (handle(request)). CORS open, cached 30 s: the answer moves with the market.
import {check} from './check.mjs';

const H = {'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=30'};
export async function handle(request, {fetch = globalThis.fetch, now} = {}) {
  if (request.method === 'OPTIONS') return new Response(null, {status: 204, headers: {...H, 'access-control-allow-methods': 'GET', 'access-control-allow-headers': 'content-type'}});
  if (request.method !== 'GET') return new Response(JSON.stringify({error: 'GET only'}), {status: 405, headers: H});
  const q = new URL(request.url).searchParams, input = q.get('token') || q.get('symbol');
  if (!input) return new Response(JSON.stringify({error: 'token is a Robinhood Chain stock token address (0x…) or a symbol (TSLA)', example: '?token=TSLA'}), {status: 400, headers: H});
  const r = await check(input, {fetch, now: now ?? Date.now()});
  return new Response(JSON.stringify(r), {status: 200, headers: H});
}
export default {fetch: request => handle(request)};
