// A recorded-world fetch for the tests: no network. Each source answers from the fixture you pass.
export const TSLA_PROXY = '0x4a1166a659a55625345e9515b32adecea5547c38', TSLA247_PROXY = '0x39edf5ef54150a30d2c4f1b982fbb8f93050bc37';
export const SPY_PROXY = '0x319724394d3a0e3669269846abe664cd621f9f6a', SGOV_PROXY = '0xa0df4ee0fff975306345875e3548fcc519577a11';
export const BEACON = '0xe10b6f6b275de231345c20d14ab812db62151b00';
export const DIRECTORY = [
  {name: 'Robinhood TSLA / USD', proxyAddress: TSLA_PROXY, heartbeat: 86400, threshold: 0.5, decimals: 8, feedType: 'Crypto', docs: {marketHours: 'us_equities_24/5', baseAsset: 'TSLA'}},
  {name: 'Robinhood TSLA (24/7)', proxyAddress: TSLA247_PROXY, heartbeat: 86400, threshold: 0.5, decimals: 8, feedType: '247Price', docs: {baseAsset: 'TSLA'}},
  {name: 'Robinhood SPY / USD', proxyAddress: SPY_PROXY, heartbeat: 86400, threshold: 0.5, decimals: 8, feedType: 'Crypto', docs: {marketHours: 'us_equities_24/5', baseAsset: 'SPY'}},
  {name: 'Robinhood SGOV-USD', proxyAddress: SGOV_PROXY, heartbeat: 86400, threshold: 0.5, decimals: 8, feedType: '', docs: {marketHours: 'us_equities_24/5'}},
  {name: 'BTC / USD', proxyAddress: '0x' + '1'.repeat(40), heartbeat: 3600, threshold: 0.5, decimals: 8, feedType: 'Crypto', docs: {marketHours: 'Crypto', baseAsset: 'BTC'}},
];
const w = n => BigInt(n).toString(16).padStart(64, '0');
const str = s => { const h = Buffer.from(s).toString('hex'); return '0x' + w(32) + w(s.length) + h.padEnd(Math.ceil(h.length / 64) * 64 || 64, '0'); };
export const round = (price, updatedMs) => '0x' + w(1) + w(Math.round(price * 1e8)) + w(Math.floor(updatedMs / 1000)) + w(Math.floor(updatedMs / 1000)) + w(1);
export const haltRow = (sym, mdy, time, code, market = 'NASDAQ', resume = {}) => `<item><title>${sym}</title><ndaq:HaltDate>${mdy}</ndaq:HaltDate><ndaq:HaltTime>${time}</ndaq:HaltTime>` +
  `<ndaq:IssueSymbol>${sym}</ndaq:IssueSymbol><ndaq:IssueName>${sym} Inc</ndaq:IssueName><ndaq:Market>${market}</ndaq:Market><ndaq:ReasonCode>${code}</ndaq:ReasonCode>` +
  `<ndaq:PauseThresholdPrice /><ndaq:ResumptionDate>${resume.date || ''}</ndaq:ResumptionDate><ndaq:ResumptionQuoteTime /><ndaq:ResumptionTradeTime>${resume.time || ''}</ndaq:ResumptionTradeTime></item>`;
export const haltsXml = rows => `<?xml version="1.0"?><rss><channel><ndaq:numItems>${rows.length}</ndaq:numItems>${rows.join('')}</channel></rss>`;

// world: {feeds: {proxyLower: [price, updatedMs]}, marks: {'xyz:TSLA': 400}, atUpdate: {'xyz:TSLA': 398}, halts: xml | {status},
//         tokens: {addrLower: {beacon, symbol, name}}, directory: [...] | {status}}
export function fakeFetch(world) {
  const calls = [];
  const f = async (url, init = {}) => {
    const u = String(url); calls.push(u);
    const ok = body => new Response(typeof body === 'string' ? body : JSON.stringify(body), {status: 200});
    if (u.includes('reference-data-directory')) return world.directory?.status ? new Response('x', {status: world.directory.status}) : ok(world.directory || DIRECTORY);
    if (u.includes('nasdaqtrader.com')) return world.halts?.status ? new Response('x', {status: world.halts.status}) : ok(world.halts ?? haltsXml([]));
    if (u.includes('nyse.com/api/trade-halts')) return world.nyse?.status ? new Response('x', {status: world.nyse.status}) : ok(world.nyse ?? {totalCount: 0, results: {tradeHalts: []}});
    if (u.includes('hyperliquid')) {
      const b = JSON.parse(init.body);
      if (world.hlDown) return new Response('x', {status: 502});
      if (b.type === 'metaAndAssetCtxs') { const names = Object.keys(world.marks || {}); return ok([{universe: names.map(name => ({name}))}, names.map(n => ({markPx: String(world.marks[n])}))]); }
      if (b.type === 'candleSnapshot') { const px = world.atUpdate?.[b.req.coin]; const t0 = b.req.startTime; return ok(px == null ? [] : [{t: t0, T: b.req.endTime, o: String(px), c: String(world.closeAfter?.[b.req.coin] ?? px)}]); }
    }
    if (u.includes('robinhood')) {
      const {method, params} = JSON.parse(init.body);
      const reply = result => ok({jsonrpc: '2.0', id: 1, result});
      if (method === 'eth_getStorageAt') { const t = world.tokens?.[params[0].toLowerCase()]; return reply('0x' + (t?.beacon || '0x0').slice(2).padStart(64, '0')); }
      if (method === 'eth_call') {
        const to = params[0].to.toLowerCase(), data = params[0].data;
        if (data === '0xfeaf968c') { const f = world.feeds?.[to]; return f ? reply(round(f[0], f[1])) : reply('0x'); }
        if (data === '0x7284e416') return reply(str(Object.values(DIRECTORY).find(e => e.proxyAddress === to)?.name.replace('Robinhood ', '') || ''));
        const t = world.tokens?.[to];
        if (data === '0x95d89b41') return reply(t ? str(t.symbol) : '0x');
        if (data === '0x06fdde03') return reply(t ? str(t.name) : '0x');
      }
      return reply('0x');
    }
    return new Response('not in fixture: ' + u, {status: 404});
  };
  f.calls = calls;
  return f;
}
// An instant from an Eastern wall-clock time: etMs('2026-11-27', '12:00', -5) (offset: -5 EST, -4 EDT).
export const etMs = (date, clock, offset) => Date.parse(`${date}T${clock}:00${offset < 0 ? '-' : '+'}${String(Math.abs(offset)).padStart(2, '0')}:00`);
