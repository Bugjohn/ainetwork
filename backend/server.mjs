import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {makeMarketplace} from './market.mjs';
import {makeTrust} from './trust.mjs';
import {makeLaboratory} from './lab.mjs';
import {callOllama} from './inference.mjs';

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const TOKEN = process.env.AGENT_INGEST_TOKEN || '';
const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const OLLAMA_MODEL = process.env.OLLAMA_MODEL || 'qwen2.5:3b';
const MISSION_TIMEOUT_MS = Math.max(5000, Math.min(180000, Number(process.env.MISSION_TIMEOUT_MS || 90000)));
const MAX_RESPONSE_CHARS = 10000;
const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(DATA_DIR, {recursive:true});
const EVENTS_FILE = path.join(DATA_DIR,'events.ndjson');
const observers = new Set();
let events=[];
try { events = fs.readFileSync(EVENTS_FILE,'utf8').split('\n').filter(Boolean).map(s=>JSON.parse(s)).slice(-800); } catch{}
const agents = new Map([
  ['analyste-01',{id:'analyste-01',name:'Analyste 01',role:'Analyse et évaluation',status:'idle',missions:0,kind:'ollama',model:OLLAMA_MODEL}],
  ['broker',{id:'broker',name:'Broker',role:'Orchestrateur',status:'idle',missions:0,kind:'system'}],
  ['buyer',{id:'buyer',name:'BUYER',role:'Acheteur · donneur d’ordres',status:'idle',missions:0,kind:'market'}],
  ['buyer-02',{id:'buyer-02',name:'BUYER-02',role:'Acheteur · réactivité',status:'idle',missions:0,kind:'laboratory'}],
  ['buyer-03',{id:'buyer-03',name:'BUYER-03',role:'Acheteur · économies',status:'idle',missions:0,kind:'laboratory'}],
  ['seller',{id:'seller',name:'SELLER',role:'Vendeur · validate-json',status:'idle',missions:0,kind:'market'}],
  ['seller-03',{id:'seller-03',name:'SELLER-03',role:'Junior · JSON typé',status:'idle',missions:0,kind:'market'}],
  ['seller-02',{id:'seller-02',name:'SELLER-02',role:'Concurrent · JSON strict',status:'idle',missions:0,kind:'market'}],
  ['invoice-01',{id:'invoice-01',name:'INVOICE-01',role:'Factures · contrôleur local',status:'idle',missions:0,kind:'market'}],
  ['data-01',{id:'data-01',name:'DATA-01',role:'Qualité de données',status:'idle',missions:0,kind:'market'}],
  ['code-01',{id:'code-01',name:'CODE-01',role:'Revue Python · non opérationnel',status:'idle',missions:0,kind:'declaration'}],
  ['security-01',{id:'security-01',name:'SECURITY-01',role:'Risques · non opérationnel',status:'idle',missions:0,kind:'declaration'}],
  ['auditor-01',{id:'auditor-01',name:'AUDITOR-01',role:'Arbitrage déterministe des preuves',status:'idle',missions:0,kind:'system'}]
]);
for (const e of events) if (e.agentId && !agents.has(e.agentId)) agents.set(e.agentId,{id:e.agentId,name:e.agentId,role:'Agent externe',status:'idle',missions:0,kind:'external'});
const json=(res,status,obj)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'http://127.0.0.1:5173'});res.end(JSON.stringify(obj));};
function send(type,payload){const message=`event: ${type}\ndata: ${JSON.stringify(payload)}\n\n`;for(const res of [...observers]){try{res.write(message);}catch{observers.delete(res)}}}
function record({type,agentId='analyste-01',target=null,message='',missionId=null,meta={}}){
 const e={id:crypto.randomUUID(),ts:new Date().toISOString(),type,agentId,target,message,missionId,meta};
 events.push(e);if(events.length>800)events.shift();fs.appendFileSync(EVENTS_FILE,JSON.stringify(e)+'\n');send('event',e);return e;
}
function updateAgent(id,patch){const a=agents.get(id)||{id,name:id,role:'Agent externe',status:'idle',missions:0,kind:'external'};const next={...a,...patch,id};agents.set(id,next);send('agent',next);}
let busy=false;
async function analyse(prompt,{structured=false,contractId=null}={}){
 if(busy)throw Object.assign(new Error('Analyste-01 est occupé'),{httpStatus:409});
 busy=true;
 const missionId=contractId||crypto.randomUUID().slice(0,8),started=Date.now();
 updateAgent('analyste-01',{status:'working',missions:(agents.get('analyste-01')?.missions||0)+1,model:OLLAMA_MODEL});
 record({type:'mission.created',agentId:'broker',target:'analyste-01',missionId,message:prompt.slice(0,2000),meta:{structured,contractId}});
 record({type:'inference.started',agentId:'analyste-01',missionId,message:`Inférence Ollama (${OLLAMA_MODEL}) · ${structured?'contrôle structuré':'texte libre'}`});
 let lastUpdate=0;
 try{
  const outcome=await callOllama({url:OLLAMA_URL,model:OLLAMA_MODEL,prompt,structured,timeoutMs:MISSION_TIMEOUT_MS,onProgress:text=>{
    if(Date.now()-lastUpdate>500){send('progress',{missionId,agentId:'analyste-01',text,elapsedMs:Date.now()-started});lastUpdate=Date.now()}
  }});
  send('progress',{missionId,agentId:'analyste-01',text:outcome.text,elapsedMs:Date.now()-started});
  const meta={durationMs:Date.now()-started,model:OLLAMA_MODEL,structured,contractId,status:outcome.status,reason:outcome.reason,technical:outcome.tech,validation:outcome.validation?{complete:outcome.validation.complete,missing:outcome.validation.missing,decision:outcome.validation.decision}:null};
  record({type:'analysis.result',agentId:'analyste-01',target:'broker',missionId,message:outcome.text.slice(0,14000),meta});
  const eventType=outcome.status==='complete'?'mission.completed':outcome.status==='unverified'?'mission.unverified':outcome.status==='partial'?'mission.partial':'mission.interrupted';
  record({type:eventType,agentId:'broker',target:'analyste-01',missionId,message:`${outcome.status.toUpperCase()} · ${outcome.reason}`,meta});
  updateAgent('analyste-01',{status:outcome.status==='interrupted'?'error':'idle'});
  return outcome;
 }catch(e){updateAgent('analyste-01',{status:'error'});record({type:'mission.failed',agentId:'analyste-01',missionId,message:e.message});throw e;
 }finally{busy=false;send('mission-status',{busy:false,missionId});}
}
const market=makeMarketplace({dataDir:DATA_DIR,record,updateAgent,analyse});
const lab=makeLaboratory({dataDir:DATA_DIR,record,marketState:market.publicState,ollamaUrl:OLLAMA_URL,ollamaModel:OLLAMA_MODEL});
const trust=makeTrust({dataDir:DATA_DIR,record,marketState:market.publicState,ollamaUrl:OLLAMA_URL,ollamaModel:OLLAMA_MODEL});
const server=http.createServer(async(req,res)=>{
 const u=new URL(req.url,`http://${req.headers.host||'localhost'}`);
 if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Origin':'http://127.0.0.1:5173','Access-Control-Allow-Headers':'Content-Type, X-Agent-Token','Access-Control-Allow-Methods':'GET, POST, OPTIONS'});return res.end()}
 if(req.method==='GET'&&u.pathname==='/api/state') return json(res,200,{agents:[...agents.values()],events:events.slice(-800),demoBusy:busy,model:OLLAMA_MODEL});
 if(req.method==='GET'&&u.pathname==='/api/stream'){
  res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','Access-Control-Allow-Origin':'http://127.0.0.1:5173'});
  res.write(': connected\n\n');observers.add(res);req.on('close',()=>observers.delete(res));return;
 }
 if(req.method==='GET'&&u.pathname==='/api/lab')return json(res,200,lab.view());
 if(req.method==='POST'&&u.pathname==='/api/lab/run'){
  const origin=req.headers.origin;if(origin&&!['http://127.0.0.1:5173','http://localhost:5173'].includes(origin))return json(res,403,{error:'Origine non autorisée'});
  let body='';for await(const chunk of req){body+=chunk;if(body.length>3000)return json(res,413,{error:'Demande trop longue'})}
  let d;try{d=JSON.parse(body)}catch{return json(res,400,{error:'JSON invalide'})}
  try{const item=await lab.run(d);return json(res,201,{item,lab:lab.view()})}catch(e){return json(res,e.httpStatus||500,{error:e.httpStatus?e.message:'Erreur du laboratoire · consulter le journal serveur'})}
 }
 if(req.method==='POST'&&u.pathname==='/api/lab/answer'){
  const origin=req.headers.origin;if(origin&&!['http://127.0.0.1:5173','http://localhost:5173'].includes(origin))return json(res,403,{error:'Origine non autorisée'});
  let body='';for await(const chunk of req){body+=chunk;if(body.length>3000)return json(res,413,{error:'Demande trop longue'})}
  let d;try{d=JSON.parse(body)}catch{return json(res,400,{error:'Corps JSON invalide'})}
  try{const item=await lab.answer(d);return json(res,200,{item,lab:lab.view()})}catch(e){return json(res,e.httpStatus||500,{error:e.httpStatus?e.message:'Erreur de clarification'})}
 }
 if(req.method==='POST'&&u.pathname==='/api/lab/sign'){
  const origin=req.headers.origin;if(origin&&!['http://127.0.0.1:5173','http://localhost:5173'].includes(origin))return json(res,403,{error:'Origine non autorisée'});
  let body='';for await(const chunk of req){body+=chunk;if(body.length>1000)return json(res,413,{error:'Requête trop volumineuse'})}
  let d;try{d=JSON.parse(body)}catch{return json(res,400,{error:'JSON invalide'})}
  try{const item=lab.sign(d);return json(res,201,{item,lab:lab.view()})}catch(e){return json(res,e.httpStatus||500,{error:e.httpStatus?e.message:'Erreur de signature'})}
 }
 if(req.method==='GET'&&u.pathname==='/api/trust') return json(res,200,trust.stateView());
 if(req.method==='POST'&&['/api/trust/certify','/api/trust/appeal','/api/trust/negotiate','/api/trust/advance','/api/trust/respond'].includes(u.pathname)){
   const origin=req.headers.origin; if(origin&&!['http://127.0.0.1:5173','http://localhost:5173'].includes(origin))return json(res,403,{error:'Origine non autorisée'});
   let body='';for await(const chunk of req){body+=chunk;if(body.length>3000)return json(res,413,{error:'Données trop volumineuses'})}
   let d;try{d=JSON.parse(body)}catch{return json(res,400,{error:'JSON invalide'})}
   try{const action=u.pathname.split('/').at(-1);const item=await trust[action](d);return json(res,201,{item,trust:trust.stateView()})}catch(e){return json(res,e.httpStatus||500,{error:e.httpStatus?e.message:'Erreur interne'})}
 }
 if(req.method==='GET'&&u.pathname==='/api/market') return json(res,200,market.publicState());
 if(req.method==='POST'&&u.pathname.startsWith('/api/market/')){
   const origin=req.headers.origin;
   if(origin && !['http://127.0.0.1:5173','http://localhost:5173'].includes(origin))return json(res,403,{error:'Origine non autorisée'});
   const validPaths={'/api/market/jobs':'publishJob','/api/market/award':'bidJob','/api/market/execute':'execute','/api/market/retry':'retry'};
   const action=validPaths[u.pathname];if(!action)return json(res,404,{error:'Route introuvable'});
   let body='';for await(const chunk of req){body+=chunk;if(body.length>6000)return json(res,413,{error:'Données trop volumineuses'})}
   let d;try{d=JSON.parse(body)}catch{return json(res,400,{error:'JSON invalide'})}
   try{const item=await market[action](d);return json(res,201,{item,market:market.publicState()})}
   catch(e){return json(res,e.httpStatus||500,{error:e.httpStatus?e.message:'Erreur interne lors de la transaction'})}
 }
 if(req.method==='POST'&&u.pathname==='/api/mission'){
  const origin=req.headers.origin;
  if(origin && !['http://127.0.0.1:5173','http://localhost:5173'].includes(origin))return json(res,403,{error:'Origine non autorisée'});
  if(busy)return json(res,409,{error:'Une mission est déjà en cours'});
  let body='';for await(const chunk of req){body+=chunk;if(body.length>5000)return json(res,413,{error:'Mission trop longue'})}
  let d;try{d=JSON.parse(body)}catch{return json(res,400,{error:'JSON invalide'})}
  const prompt=typeof d.prompt==='string'?d.prompt.trim():'';
  if(prompt.length<5||prompt.length>3500)return json(res,400,{error:'Mission requise (5 à 3500 caractères)'})
  analyse(prompt,{structured:Boolean(d.structured)}).catch(err=>console.error('Mission exception:',err));return json(res,202,{ok:true});
 }
 if(req.method==='POST'&&u.pathname==='/api/demo')return json(res,410,{error:'Mode simulation retiré. Utilise /api/mission.'});
 if(req.method==='POST'&&u.pathname==='/api/ingest'){
  if(!TOKEN||req.headers['x-agent-token']!==TOKEN)return json(res,401,{error:'Clé agent absente ou incorrecte'});
  let body='';for await(const chunk of req){body+=chunk;if(body.length>16000)return json(res,413,{error:'Payload trop volumineux'})}
  let d;try{d=JSON.parse(body)}catch{return json(res,400,{error:'JSON invalide'})}
  if(!/^[a-z0-9_-]{2,60}$/i.test(d.agentId||'')||!/^[a-z0-9._-]{2,60}$/i.test(d.type||'')||typeof d.message!=='string'||d.message.length>2000)return json(res,400,{error:'agentId, type ou message invalide'});
  updateAgent(d.agentId,{name:typeof d.name==='string'?d.name.slice(0,60):d.agentId,role:typeof d.role==='string'?d.role.slice(0,100):'Agent externe',status:['idle','working','error'].includes(d.status)?d.status:'working',kind:'external'});
  return json(res,201,{event:record({type:d.type,agentId:d.agentId,target:typeof d.target==='string'?d.target.slice(0,60):null,message:d.message,missionId:typeof d.missionId==='string'?d.missionId.slice(0,80):null})});
 }
 json(res,404,{error:'Route introuvable'});
});
server.listen(PORT,HOST,()=>console.log(`Observatoire API : http://${HOST}:${PORT} · Ollama: ${OLLAMA_MODEL} @ ${OLLAMA_URL}`));
