#!/usr/bin/env node
import { collectStooq, saveSnapshot } from './market-data.mjs';
import { collectYahoo } from './yahoo-market.mjs';

const [symbol = 'NVDA', from = '2026-01-01', to = new Date().toISOString().slice(0, 10), provider = 'yahoo'] = process.argv.slice(2);
try {
  if (!['yahoo', 'stooq'].includes(provider)) throw new Error('Fournisseur inconnu : choisir yahoo ou stooq.');
  const snapshot = await (provider === 'yahoo' ? collectYahoo : collectStooq)({ symbol, from, to });
  const file = await saveSnapshot(snapshot);
  console.log(JSON.stringify({ ok: true, provider: snapshot.provider, symbol: snapshot.symbol, bars: snapshot.bars.length, first: snapshot.bars[0].date, last: snapshot.bars.at(-1).date, collectedAt: snapshot.collectedAt, sha256: snapshot.rawSha256, file }, null, 2));
} catch (error) {
  console.error(`MARKET ERROR: ${error.message}`);
  process.exitCode = 1;
}
