// Trading halts from Nasdaq Trader's public halts list (RSS): https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts
// Each row names the market (NASDAQ, NYSE, NYSE Arca, AMEX, ...), a reason code and, once known, the resumption time.
// Coverage, stated plainly: this is Nasdaq Trader's list. It carries rows for NYSE, NYSE Arca and AMEX symbols too, but it is
// not a guaranteed-complete NYSE halt feed. Reason codes: https://www.nasdaqtrader.com/Trader.aspx?id=TradeHaltCodes
// Why it matters: Chainlink's 24/5 guide says halts are not flagged in its market status ("Trading Halts Are Not Explicitly
// Flagged", https://docs.chain.link/data-streams/rwa-streams/24-5-us-equities-user-guide).

export const HALTS_URL = 'https://www.nasdaqtrader.com/rss.aspx?feed=tradehalts';
export const CODES = {
  T1: 'news pending', T2: 'news released', T3: 'news and resumption times', T5: 'single-stock trading pause', T6: 'extraordinary market activity',
  T7: 'single-stock pause / quotation-only period', T8: 'exchange-traded fund halt', T12: 'additional information requested by Nasdaq',
  H4: 'non-compliance', H9: 'not current', H10: 'SEC trading suspension', H11: 'regulatory concern', LUDP: 'volatility trading pause',
  LUDS: 'volatility trading pause (straddle condition)', M: 'volatility trading pause', MWC1: 'market-wide circuit breaker, level 1',
  MWC2: 'market-wide circuit breaker, level 2', MWC3: 'market-wide circuit breaker, level 3', O1: 'operations halt', D: 'security deletion',
  IPO1: 'IPO not yet trading',
};
// Codes that stay in force until a regulator or the exchange lifts them: an older row with no resumption is still reported.
const STANDING = new Set(['H4', 'H9', 'H10', 'H11', 'T12']);

const tag = (s, name) => { const m = new RegExp(`<ndaq:${name}>([^<]*)</ndaq:${name}>`).exec(s); return m ? m[1].trim() : ''; };
const iso = mdy => { const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(mdy || ''); return m ? `${m[3]}-${m[1]}-${m[2]}` : null; };

// The rows of the RSS, oldest-format-safe (no XML library: the feed is flat).
export function parseHalts(xml) {
  if (typeof xml !== 'string' || !xml.includes('<ndaq:IssueSymbol>')) {
    if (typeof xml === 'string' && /<channel>/.test(xml) && /<ndaq:numItems>0</.test(xml)) return [];
    throw Error('not a Nasdaq Trader halts feed');
  }
  return xml.split('<item>').slice(1).map(it => ({
    symbol: tag(it, 'IssueSymbol').toUpperCase(), name: tag(it, 'IssueName'), market: tag(it, 'Market'), code: tag(it, 'ReasonCode'),
    haltDate: iso(tag(it, 'HaltDate')), haltTime: tag(it, 'HaltTime').slice(0, 8), resumeDate: iso(tag(it, 'ResumptionDate')),
    resumeTradeTime: tag(it, 'ResumptionTradeTime').slice(0, 8),
  })).filter(r => r.symbol);
}

// Is `symbol` halted at ET date/time `today`/`clock` ("HH:MM")? Active when:
//   - a row from today has no resumption trade time yet, or a resumption later than now; or
//   - an older row with a standing code (SEC suspension, regulatory concern, ...) has no resumption at all.
export function haltFor(rows, symbol, today, clock) {
  const mine = rows.filter(r => r.symbol === String(symbol).toUpperCase());
  const at = (d, t) => `${d} ${(t || '00:00:00').slice(0, 8)}`, now = at(today, clock.length === 5 ? clock + ':00' : clock);
  for (const r of mine.sort((a, b) => at(b.haltDate, b.haltTime).localeCompare(at(a.haltDate, a.haltTime)))) {
    const resumed = r.resumeTradeTime && at(r.resumeDate || r.haltDate, r.resumeTradeTime) <= now;
    const label = `${r.code}${CODES[r.code] ? ` (${CODES[r.code]})` : ''}`;
    if (r.haltDate === today && at(r.haltDate, r.haltTime) <= now && !resumed)
      return {active: true, since: `${r.haltDate} ${r.haltTime} ET`, code: r.code, reason: label, market: r.market,
        resumes: r.resumeTradeTime ? `${r.resumeDate || r.haltDate} ${r.resumeTradeTime} ET` : null};
    if (r.haltDate && r.haltDate < today && STANDING.has(r.code) && !r.resumeTradeTime)
      return {active: true, since: `${r.haltDate} ${r.haltTime} ET`, code: r.code, reason: label, market: r.market, resumes: null, standing: true};
  }
  const last = mine[0];
  return {active: false, lastListed: last ? {since: `${last.haltDate} ${last.haltTime} ET`, code: last.code, resumed: last.resumeTradeTime ? `${last.resumeDate || last.haltDate} ${last.resumeTradeTime} ET` : null} : null};
}
