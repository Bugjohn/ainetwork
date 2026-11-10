import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {createMission,executeMission,readMission,listMissionRuns} from '../trader/mission-engine.mjs';
import {makeDashboardServer} from '../trader/dashboard-api.mjs';

const snapshot=()=>({schemaVersion:1,symbol:'TEST',currency:'USD',interval:'1d',provider:'mock',collectedAt:'2026-11-10T22:00:00Z',adjustments:'unverified',completeness:'not_guaranteed',bars:Array.from({length:35},(_,i)=>({date:`2026-10-${String(i+1).padStart(2,'0')}`,open:100,high:101,low:99,close:100,volume:1000}))});
// Use real Gregorian dates, strictly ascending.
const makeSnapshot=()=>{const s=snapshot();s.bars=s.bars.map((b,i)=>({...b,date:new Date(Date.UTC(2026,8,1+i)).toISOString().slice(0,10)}));return s;};
async function fixture(t){const root=await mkdtemp(path.join(os.tmpdir(),'ainet-j22-'));t.after(()=>rm(root,{recursive:true,force:true}));const file=path.join(root,'snapshot.json');await writeFile(file,JSON.stringify(makeSnapshot()));return {root,file};}
test('mission créée et journalisée en PENDING sans inférence',async t=>{const {root,file}=await fixture(t);const m=await createMission({snapshotFile:file,root});assert.equal(m.status,'PENDING');assert.equal(m.stages.length,3);assert.equal((await readMission(root,m.id)).status,'PENDING');});
test('pas de second run pour un snapshot identique',async t=>{const {root,file}=await fixture(t);await createMission({snapshotFile:file,root});await assert.rejects(createMission({snapshotFile:file,root}),/déjà/);});
test('pipeline séquentiel, provenance et rapport sans véritable Ollama',async t=>{const {root,file}=await fixture(t);const m=await createMission({snapshotFile:file,root});let count=0;
 const res=await executeMission({id:m.id,root,research:async ({outDir})=>{count++;await mkdir(outDir,{recursive:true});const f=path.join(outDir,'r.json');await writeFile(f,'{}');return {file:f,record:{id:'research-test'}};},audit:async (file,{outDir})=>{assert.ok(file.endsWith('r.json'));await mkdir(outDir,{recursive:true});return {file:path.join(outDir,'a.json'),audit:{summary:{warnings:2}}};}});
 assert.equal(count,1);assert.equal(res.status,'COMPLETED');assert.deepEqual(res.stages.map(x=>x.status),['COMPLETED','COMPLETED','COMPLETED']);assert.equal(res.events.filter(e=>e.kind==='STEP_COMPLETED').length,3);await assert.rejects(executeMission({id:m.id,root}),/reprise automatique interdite/);
});
test('échec d inférence = REVIEW_REQUIRED, sans redémarrage implicite',async t=>{const {root,file}=await fixture(t);const m=await createMission({snapshotFile:file,root});const r=await executeMission({id:m.id,root,research:async()=>{throw Error('Ollama indisponible');}});assert.equal(r.status,'REVIEW_REQUIRED');assert.equal(r.stages[1].status,'INTERRUPTED');assert.match(r.reviewReason,/Ollama/);await assert.rejects(executeMission({id:m.id,root}),/reprise automatique interdite/);});
test('snapshot modifié après création bloqué avant Ollama',async t=>{const {root,file}=await fixture(t);const m=await createMission({snapshotFile:file,root});let calls=0;const changed=makeSnapshot();changed.bars[0].close=99;await writeFile(file,JSON.stringify(changed));const r=await executeMission({id:m.id,root,research:async()=>{calls++;}});assert.equal(r.status,'REVIEW_REQUIRED');assert.equal(calls,0);});
test('API mission-runs seulement GET, sans divulgation des chemins fichiers',async t=>{const {root,file}=await fixture(t);await createMission({snapshotFile:file,root});const srv=makeDashboardServer({dataRoot:root});await new Promise(ok=>srv.listen(0,'127.0.0.1',ok));t.after(()=>new Promise(ok=>srv.close(ok)));const base=`http://127.0.0.1:${srv.address().port}`;const response=await fetch(base+'/trader-api/mission-runs');assert.equal(response.status,200);const raw=await response.text();assert.equal(JSON.parse(raw).runs.length,1);assert.ok(!raw.includes('snapshotFile'));assert.equal((await fetch(base+'/trader-api/mission-runs',{method:'POST'})).status,405);});
