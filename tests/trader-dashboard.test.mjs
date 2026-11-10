import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {traderOverview,makeDashboardServer} from '../trader/dashboard-api.mjs';

test('vue Trader en lecture seule avec dossier absent',async()=>{
 const d=await mkdtemp(path.join(os.tmpdir(),'ainet-dash-'));
 try {const r=await traderOverview(d);assert.equal(r.mode,'read-only');assert.deepEqual(r.forecasts,[]);assert.equal(r.traders.length,4);}
 finally{await rm(d,{recursive:true,force:true});}
});
test('résume recherches et audits sans exposer les enregistrements bruts',async()=>{
 const d=await mkdtemp(path.join(os.tmpdir(),'ainet-dash-'));
 try{
  for(const n of ['research','audits','market'])await mkdir(path.join(d,n));
  await writeFile(path.join(d,'research','f.json'),JSON.stringify({kind:'exploratory-paper-forecast',id:'forecast-1',createdAt:'2026-11-10T23:00:00Z',referenceDate:'2026-11-10',status:'PROVISIONAL',source:{symbol:'NVDA',quality:{status:'PROVISIONAL'}},analyst:{model:'qwen3:4b',result:{direction:'bullish',expectedReturnPct:0.15,confidence:.75},trace:{inputTokens:10,outputTokens:20}},skeptic:{model:'qwen3:4b',result:{verdict:'challenge'},trace:{inputTokens:15,outputTokens:25}}}));
  await writeFile(path.join(d,'audits','a.json'),JSON.stringify({researchId:'forecast-1',summary:{warnings:4},findings:[{agent:'ANALYST',code:'SMA',severity:'warning',why:'Test'}]}));
  const r=await traderOverview(d);assert.equal(r.forecasts.length,1);assert.equal(r.forecasts[0].inputTokens,25);assert.equal(r.forecasts[0].outputTokens,45);assert.equal(r.audits[0].summary.warnings,4);assert.equal(JSON.stringify(r).includes('promptSha256'),false);
 }finally{await rm(d,{recursive:true,force:true});}
});
test('API refuse écriture et retourne overview GET',async()=>{
 const d=await mkdtemp(path.join(os.tmpdir(),'ainet-dash-'));
 const server=makeDashboardServer({dataRoot:d});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const url=`http://127.0.0.1:${server.address().port}/trader-api/overview`;
 try{assert.equal((await fetch(url,{method:'POST'})).status,405);const get=await fetch(url);assert.equal(get.status,200);assert.equal((await get.json()).mode,'read-only');}
 finally{await new Promise(resolve=>server.close(resolve));await rm(d,{recursive:true,force:true});}
});
