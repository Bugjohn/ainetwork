import {mkdir,readFile,writeFile,rename,open,readdir,rm} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {assessSnapshot,canonicalDigest} from './quality-gate.mjs';
import {runResearch} from './agent-research.mjs';
import {auditResearchFile} from './scientific-auditor.mjs';

const stages=['MARKET','RESEARCH','AUDITOR'];
const sha=x=>createHash('sha256').update(x).digest('hex');
const timestamp=()=>new Date().toISOString();
const safeId=x=>typeof x==='string'&&/^[a-f0-9-]{36}$/.test(x);
const missionPath=(root,id)=>path.join(root,'missions',`${id}.json`);
async function atomicJSON(file,data) {
 const tmp=`${file}.${randomUUID()}.tmp`;
 await writeFile(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
 try{await rename(tmp,file);}catch(e){await rm(tmp,{force:true});throw e;}
}
export async function readMission(root,id){
 if(!safeId(id))throw new Error('Identifiant de mission invalide.');
 return JSON.parse(await readFile(missionPath(root,id),'utf8'));
}
export async function listMissionRuns(root='data/trader') {
 const dir=path.join(root,'missions');let names;
 try{names=await readdir(dir);}catch(e){if(e.code==='ENOENT')return [];throw e;}
 const results=[];
 for(const n of names.filter(n=>/^[a-f0-9-]{36}\.json$/.test(n)).sort()){
   try{const record=JSON.parse(await readFile(path.join(dir,n),'utf8'));
     if(record.schemaVersion===1&&record.kind==='trader-mission-run')results.push(record);
   }catch{/* ignore corrupt or incomplete entry in read-only views */}
 }
 return results.sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}
export async function createMission({snapshotFile,root='data/trader',model='qwen3:4b'}) {
 if(!/^[a-zA-Z0-9_.:-]{1,80}$/.test(model))throw new Error('Modèle invalide.');
 const snapshot=JSON.parse(await readFile(snapshotFile,'utf8'));
 const quality=assessSnapshot(snapshot);
 if(quality.status==='REJECTED')throw new Error('Snapshot rejeté par MARKET.');
 if(!snapshot.symbol || !Array.isArray(snapshot.bars))throw new Error('Snapshot invalide.');
 const digest=canonicalDigest(snapshot),existing=await listMissionRuns(root);
 if(existing.some(m=>m.snapshotDigest===digest))throw new Error('Une mission existe déjà pour ce snapshot exact. Aucun doublon créé.');
 const id=randomUUID(),now=timestamp();
 const record={schemaVersion:1,kind:'trader-mission-run',id,status:'PENDING',createdAt:now,updatedAt:now,symbol:snapshot.symbol,referenceDate:snapshot.bars.at(-1).date,snapshotFile:path.resolve(snapshotFile),snapshotDigest:digest,model,quality:quality.status,stages:stages.map(name=>({name,status:'PENDING',startedAt:null,finishedAt:null})),events:[{at:now,kind:'MISSION_CREATED',detail:'Mission locale en attente; aucun appel Ollama'}],researchFile:null,auditFile:null,reviewReason:null};
 await mkdir(path.join(root,'missions'),{recursive:true,mode:0o700});
 const fd=await open(missionPath(root,id),'wx',0o600);
 try{await fd.writeFile(JSON.stringify(record,null,2)+'\n');}finally{await fd.close();}
 return record;
}
export async function executeMission({id,root='data/trader',research=runResearch,audit=auditResearchFile,infer}={}) {
 let mission=await readMission(root,id);
 if(mission.status!=='PENDING')throw new Error(`Mission ${mission.status} : reprise automatique interdite.`);
 const lock=path.join(root,'missions','.execution-lock');
 try{await mkdir(lock);}catch(e){if(e.code==='EEXIST')throw new Error('Une mission est déjà active ou un verrou de reprise nécessite une revue humaine.');throw e;}
 const persist=async(kind,detail)=>{mission.updatedAt=timestamp();mission.events.push({at:mission.updatedAt,kind,detail});await atomicJSON(missionPath(root,id),mission);};
 let active=null;
 try{
  mission.status='RUNNING';await persist('MISSION_STARTED','Exécution séquentielle');
  const snapshot=JSON.parse(await readFile(mission.snapshotFile,'utf8'));
  if(canonicalDigest(snapshot)!==mission.snapshotDigest)throw new Error('Empreinte snapshot modifiée : exécution refusée.');
  for(const stage of mission.stages){
   active=stage;stage.status='RUNNING';stage.startedAt=timestamp();await persist('STEP_STARTED',stage.name);
   if(stage.name==='MARKET'){
     const quality=assessSnapshot(snapshot);
     if(quality.status==='REJECTED')throw new Error('Snapshot MARKET rejeté.');
     mission.quality=quality.status;
   } else if(stage.name==='RESEARCH'){
     const r=await research({snapshot,model:mission.model,outDir:path.join(root,'research'),...(infer?{infer}:{})});
     mission.researchFile=path.resolve(r.file);
     mission.researchId=r.record.id;
   } else if(stage.name==='AUDITOR'){
     const r=await audit(mission.researchFile,{outDir:path.join(root,'audits')});
     mission.auditFile=path.resolve(r.file);
     mission.auditSummary=r.audit.summary;
   }
   stage.status='COMPLETED';stage.finishedAt=timestamp();await persist('STEP_COMPLETED',stage.name);active=null;
  }
  mission.status='COMPLETED';await persist('MISSION_COMPLETED','Fin du workflow; prévision toujours provisoire');
 }catch(e){
   mission.status='REVIEW_REQUIRED';mission.reviewReason=String(e.message).slice(0,400);
   if(active){active.status='INTERRUPTED';active.finishedAt=timestamp();}
   await persist('REVIEW_REQUIRED',mission.reviewReason);
 }finally{await rm(lock,{recursive:true,force:true});}
 return mission;
}
