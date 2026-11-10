import { createHash } from 'node:crypto';
import { mkdir, writeFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HEADER = 'Date,Open,High,Low,Close,Volume';

function dateOk(value) {
  if (!DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function assertRange(from, to) {
  if (!dateOk(from) || !dateOk(to) || from > to) throw new Error('Période invalide : dates YYYY-MM-DD et début <= fin requis.');
}
export function parseStooqCsv(csv, { from, to } = {}) {
  if (typeof csv !== 'string' || csv.length > 8_000_000) throw new Error('Réponse CSV invalide ou trop volumineuse.');
  const text = csv.replace(/^\uFEFF/, '').trim();
  const lines = text.split(/\r?\n/);
  if (lines[0] !== HEADER) throw new Error('Format inattendu : en-tête OHLCV Stooq absent (quota, refus ou source modifiée).');
  if (lines.length < 2) throw new Error('Aucune séance retournée.');
  const seen = new Set();
  const bars = [];
  for (const line of lines.slice(1)) {
    const cols = line.split(',');
    if (cols.length !== 6) throw new Error(`Ligne CSV mal formée : ${line.slice(0, 70)}`);
    const [date, ...values] = cols;
    if (!dateOk(date) || seen.has(date)) throw new Error(`Date incorrecte ou dupliquée : ${date}`);
    seen.add(date);
    const [open, high, low, close, volume] = values.map(Number);
    if (values.some(x => !x.trim()) || ![open, high, low, close, volume].every(Number.isFinite)) throw new Error(`OHLCV non numérique : ${date}`);
    if ([open, high, low, close].some(x => x <= 0) || !Number.isSafeInteger(volume) || volume < 0 || low > high || low > Math.min(open, close) || high < Math.max(open, close)) {
      throw new Error(`OHLCV incohérent : ${date}`);
    }
    if ((from && date < from) || (to && date > to)) throw new Error(`Séance hors période demandée : ${date}`);
    bars.push({ date, open, high, low, close, volume });
  }
  bars.sort((a, b) => a.date.localeCompare(b.date));
  return bars;
}

export async function collectStooq({ symbol, from, to, fetchImpl = fetch, now = () => new Date() }) {
  assertRange(from, to);
  if (typeof symbol !== 'string' || !/^[A-Za-z]{1,6}$/.test(symbol)) throw new Error('Ticker US invalide (1 à 6 lettres).');
  const stamp = now();
  if (!(stamp instanceof Date) || !Number.isFinite(stamp.getTime())) throw new Error('Horloge invalide.');
  if (to > stamp.toISOString().slice(0, 10)) throw new Error('Fin de période future interdite.');
  const ticker = symbol.toUpperCase();
  const url = new URL('https://stooq.com/q/d/l/');
  url.searchParams.set('s', `${ticker.toLowerCase()}.us`);
  url.searchParams.set('i', 'd');
  url.searchParams.set('d1', from.replaceAll('-', ''));
  url.searchParams.set('d2', to.replaceAll('-', ''));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  let response;
  try {
    response = await fetchImpl(url.toString(), {
      method: 'GET', signal: controller.signal,
      headers: { Accept: 'text/csv', 'User-Agent': 'AINETWORK-Trader-Research/0.8.0' }
    });
    if (!response.ok) throw new Error(`Source indisponible : HTTP ${response.status}`);
    const raw = await response.text();
    const bars = parseStooqCsv(raw, { from, to });
    return {
      schemaVersion: 1, provider: 'stooq', sourceUrl: url.toString(),
      symbol: ticker, currency: 'USD', interval: '1d',
      requestedRange: { from, to }, collectedAt: stamp.toISOString(),
      rawSha256: createHash('sha256').update(raw).digest('hex'),
      adjustments: 'unverified', // Ne pas supposer le traitement des splits/dividendes.
      completeness: 'not_guaranteed', // Les jours manquants doivent être vérifiés ultérieurement.
      bars
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function saveSnapshot(snapshot, { dataDir = 'data/trader/market' } = {}) {
  if (!snapshot || snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.bars) || !snapshot.bars.length || !/^[A-Z]{1,6}$/.test(snapshot.symbol)) throw new Error('Snapshot invalide.');
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  const key = `${snapshot.symbol}-${snapshot.requestedRange.from}-${snapshot.requestedRange.to}-${snapshot.rawSha256.slice(0, 12)}`;
  const file = path.join(dataDir, `${key}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    await writeFile(tmp, `${JSON.stringify(snapshot, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    await rename(tmp, file);
  } catch (err) {
    await unlink(tmp).catch(() => {});
    throw err;
  }
  return file;
}
