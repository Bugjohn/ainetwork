import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseStooqCsv, collectStooq, saveSnapshot } from '../trader/market-data.mjs';

const sample = 'Date,Open,High,Low,Close,Volume\n2026-11-06,100,105,99,103,12345\n2026-11-09,103,110,102,108,23456\n';
test('parse CSV réel-format OHLCV, ordre chronologique', () => {
  const bars = parseStooqCsv(sample);
  assert.equal(bars.length, 2);
  assert.equal(bars[1].close, 108);
});
test('refuse date doublonnée', () => {
  assert.throws(() => parseStooqCsv(sample + '2026-11-09,103,110,102,108,23456\n'), /dupliquée/);
});
test('refuse OHLC incohérent et champ vide', () => {
  assert.throws(() => parseStooqCsv('Date,Open,High,Low,Close,Volume\n2026-11-09,100,98,99,101,1'), /incohérent/);
  assert.throws(() => parseStooqCsv('Date,Open,High,Low,Close,Volume\n2026-11-09,100,105,99,101,'), /numérique/);
});
test('refuse message quota et HTML à la place du CSV', () => {
  assert.throws(() => parseStooqCsv('Exceeded the daily hits limit'), /Format inattendu/);
});
test('refuse période future et ticker non valide', async () => {
  const now = () => new Date('2026-11-10T22:00:00Z');
  await assert.rejects(collectStooq({ symbol: 'NVDA', from: '2026-11-01', to: '2026-11-11', now }), /future/);
  await assert.rejects(collectStooq({ symbol: '../etc', from: '2026-11-01', to: '2026-11-10', now }), /Ticker/);
});
test('collecte simulée: provenance, horodatage, hash, sauvegarde JSON', async () => {
  let requested;
  const snapshot = await collectStooq({
    symbol: 'NVDA', from: '2026-11-06', to: '2026-11-09', now: () => new Date('2026-11-10T20:00:00Z'),
    fetchImpl: async url => { requested = url; return { ok: true, text: async () => sample }; }
  });
  assert.match(requested, /nvda\.us/);
  assert.equal(snapshot.adjustments, 'unverified');
  assert.equal(snapshot.bars.length, 2);
  assert.match(snapshot.rawSha256, /^[a-f0-9]{64}$/);
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ainetwork-market-'));
  const file = await saveSnapshot(snapshot, { dataDir: dir });
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), snapshot);
});
test('refuse une réponse HTTP non valide', async () => {
  await assert.rejects(collectStooq({ symbol:'NVDA', from:'2026-11-06', to:'2026-11-09', now:()=>new Date('2026-11-10T20:00:00Z'), fetchImpl:async()=>({ok:false,status:429}) }), /429/);
});
