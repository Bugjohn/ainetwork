import test from 'node:test';
import assert from 'node:assert/strict';
import { collectYahoo, parseYahooChart } from '../trader/yahoo-market.mjs';

const times = ['2026-11-06','2026-11-09'].map(x => Date.parse(`${x}T15:00:00Z`) / 1000);
const body = { chart: { result: [{ timestamp: times, indicators: { quote: [{ open:[100,103], high:[105,110], low:[99,102], close:[103,108], volume:[12345,23456] }] } }], error:null } };
const opts = { from:'2026-11-06', to:'2026-11-09' };
test('Yahoo chart: convertit et valide OHLCV', () => {
 const bars = parseYahooChart(JSON.stringify(body), opts);
 assert.equal(bars.length, 2); assert.equal(bars[1].close, 108);
});
test('Yahoo chart: rejette null et données malformées', () => {
 const bad = structuredClone(body); bad.chart.result[0].indicators.quote[0].close[1] = null;
 assert.throws(() => parseYahooChart(JSON.stringify(bad), opts), /manquant/);
 assert.throws(() => parseYahooChart('<html/>', opts), /non JSON/);
});
test('Yahoo chart: rejette doublons et erreurs fournisseur', () => {
 const bad = structuredClone(body); bad.chart.result[0].timestamp[1] = bad.chart.result[0].timestamp[0];
 assert.throws(() => parseYahooChart(JSON.stringify(bad), opts), /dupliquée/);
 assert.throws(() => parseYahooChart(JSON.stringify({chart:{result:null,error:{code:'Not Found',description:'No data'}}}), opts), /No data/);
});
test('Yahoo chart: collecte mock avec provenance et période', async () => {
 let url;
 const snap = await collectYahoo({ symbol:'NVDA', ...opts, now:()=>new Date('2026-11-10T18:00:00Z'), fetchImpl: async u => { url = u; return {ok:true,text:async()=>JSON.stringify(body)}; } });
 assert.match(url,/query1\.finance\.yahoo\.com/);
 assert.equal(snap.bars.length, 2); assert.equal(snap.provider,'yahoo-chart');
 assert.match(snap.rawSha256,/^[0-9a-f]{64}$/);
});
test('Yahoo chart: rejette HTTP 403 et dates futures', async () => {
 const base = {symbol:'NVDA',...opts,now:()=>new Date('2026-11-10T18:00:00Z')};
 await assert.rejects(collectYahoo({...base,fetchImpl:async()=>({ok:false,status:403})}),/403/);
 await assert.rejects(collectYahoo({...base,to:'2026-11-11'}),/future/);
});
