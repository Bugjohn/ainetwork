import { createHash } from 'node:crypto';
import { parseStooqCsv } from './market-data.mjs';

const iso = d => d.toISOString().slice(0, 10);
const validDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(`${v}T00:00:00Z`)) && iso(new Date(`${v}T00:00:00Z`)) === v;

export function parseYahooChart(raw, { from, to }) {
  let body;
  try { body = JSON.parse(raw); } catch { throw new Error('Yahoo: réponse non JSON.'); }
  if (body?.chart?.error) throw new Error(`Yahoo: ${body.chart.error.description || body.chart.error.code || 'erreur fournisseur'}`);
  const results = body?.chart?.result;
  if (!Array.isArray(results) || results.length !== 1) throw new Error('Yahoo: résultat absent ou ambigu.');
  const result = results[0], times = result?.timestamp, q = result?.indicators?.quote?.[0];
  if (!Array.isArray(times) || !times.length || !q || !['open','high','low','close','volume'].every(k => Array.isArray(q[k]) && q[k].length === times.length)) throw new Error('Yahoo: chandeliers incomplets.');
  const csv = ['Date,Open,High,Low,Close,Volume'];
  for (let i = 0; i < times.length; i++) {
    const sec = times[i];
    if (!Number.isSafeInteger(sec) || sec <= 0) throw new Error('Yahoo: horodatage invalide.');
    // Les barres quotidiennes US sont datées sur leur séance en UTC.
    const date = iso(new Date(sec * 1000));
    if (date < from || date > to) continue;
    const v = ['open','high','low','close','volume'].map(k => q[k][i]);
    if (v.some(n => n === null || !Number.isFinite(n))) throw new Error(`Yahoo: OHLCV manquant ou non numérique : ${date}`);
    csv.push([date, ...v].join(','));
  }
  // Réutiliser exactement les validations déterministes de MARKET.
  return parseStooqCsv(csv.join('\n'), { from, to });
}

export async function collectYahoo({ symbol, from, to, fetchImpl = fetch, now = () => new Date() }) {
  if (typeof symbol !== 'string' || !/^[A-Za-z]{1,6}$/.test(symbol)) throw new Error('Ticker US invalide.');
  if (!validDate(from) || !validDate(to) || from > to) throw new Error('Période invalide.');
  const stamp = now();
  if (!(stamp instanceof Date) || !Number.isFinite(stamp.getTime())) throw new Error('Horloge invalide.');
  if (to > iso(stamp)) throw new Error('Fin de période future interdite.');
  const ticker = symbol.toUpperCase();
  const url = new URL(`https://query1.finance.yahoo.com/v8/finance/chart/${ticker}`);
  const start = Date.parse(`${from}T00:00:00Z`) / 1000;
  const endExclusive = Date.parse(`${to}T00:00:00Z`) / 1000 + 86400;
  url.searchParams.set('period1', String(start));
  url.searchParams.set('period2', String(endExclusive));
  url.searchParams.set('interval', '1d');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetchImpl(url.toString(), { signal: controller.signal, headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (compatible; AINETWORK-Trader/0.8.0)' } });
    if (!response.ok) throw new Error(`Yahoo indisponible : HTTP ${response.status}`);
    const raw = await response.text();
    if (raw.length > 8_000_000) throw new Error('Yahoo: réponse trop volumineuse.');
    const bars = parseYahooChart(raw, { from, to });
    return { schemaVersion: 1, provider: 'yahoo-chart', sourceUrl: url.toString(), symbol: ticker, currency: 'USD', interval: '1d', requestedRange: { from, to }, collectedAt: stamp.toISOString(), rawSha256: createHash('sha256').update(raw).digest('hex'), adjustments: 'unverified', completeness: 'not_guaranteed', bars };
  } finally { clearTimeout(timeout); }
}
