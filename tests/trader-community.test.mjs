import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {communityProjection} from '../trader/community-registry.mjs';
import {makeDashboardServer,traderOverview} from '../trader/dashboard-api.mjs';

test('registre: quatre composants déclarés, aucun n’est faussement marqué actif ou A2A',()=>{
 const r=communityProjection({forecasts:[],audits:[],generatedAt:'2026-11-10T23:00:00Z'});
 assert.equal(r.agents.length,4);assert.equal(r.missions.length,0);
 assert.ok(r.agents.every(a=>!a.registeredWithBroker&&a.runtimeStatus==='not_monitored'&&a.availability==='unknown'));
});
test('mission projetée depuis une prévision archivée, chronologie non inventée',()=>{
 const r=communityProjection({forecasts:[{id:'abc',symbol:'NVDA',quality:'PROVISIONAL',createdAt:'2026-11-10T23:00:00Z',direction:'bullish',skepticVerdict:'challenge',analystModel:'qwen3:4b',skepticModel:'qwen3:4b'}],audits:[{researchId:'abc',version:'1.1.0',summary:{warnings:4}}]});
 assert.equal(r.missions[0].id,'research:abc');assert.equal(r.missions[0].status,'archived');assert.equal(r.missions[0].steps.length,4);
 assert.equal(r.missions[0].steps[0].timestamp,null);assert.equal(r.agents[1].model,'qwen3:4b');
});
test('un audit non lié ne rejoint pas une mission',()=>{
 const r=communityProjection({forecasts:[{id:'a'}],audits:[{researchId:'b'}]});assert.equal(r.missions[0].steps.length,3);
});
test('API community reste en lecture seule et n’altère pas overview',async()=>{
 const dir=await mkdtemp(path.join(os.tmpdir(),'ainet-community-'));
 await mkdir(path.join(dir,'research'));
 await writeFile(path.join(dir,'research','f.json'),JSON.stringify({kind:'exploratory-paper-forecast',id:'test',createdAt:'2026-11-10T12:00:00Z',source:{symbol:'NVDA',quality:{status:'PROVISIONAL'}}}));
 const server=makeDashboardServer({dataRoot:dir});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{const base=`http://127.0.0.1:${server.address().port}`;
  const r=await fetch(base+'/trader-api/community');assert.equal(r.status,200);assert.equal((await r.json()).missions.length,1);
  assert.equal((await fetch(base+'/trader-api/community',{method:'POST'})).status,405);
  assert.equal((await (await fetch(base+'/trader-api/overview')).json()).forecasts.length,1);
 }finally{await new Promise(resolve=>server.close(resolve));await rm(dir,{recursive:true,force:true});}
});
