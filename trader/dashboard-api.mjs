import {communityProjection} from './community-registry.mjs';
import {listMissionRuns} from './mission-engine.mjs';
import http from 'node:http';
import path from 'node:path';
import {readdir,readFile,stat} from 'node:fs/promises';

const safeId = s => /^[A-Za-z0-9_.-]{1,140}$/.test(s);
async function readEntries(dir, limit=100) {
  let names;
  try { names=(await readdir(dir)).filter(n=>safeId(n)&&n.endsWith('.json')).sort().reverse().slice(0,limit); }
  catch(e){ if(e.code==='ENOENT') return []; throw e; }
  const records=[];
  for(const name of names){
    const file=path.join(dir,name);
    try {
      const st=await stat(file);
      if(!st.isFile() || st.size>1_000_000) continue;
      records.push({name,data:JSON.parse(await readFile(file,'utf8'))});
    } catch { /* invalid or partially written files excluded */ }
  }
  return records;
}
export async function traderOverview(dataRoot='data/trader') {
  const [research,audits,market]=await Promise.all([
    readEntries(path.join(dataRoot,'research')),
    readEntries(path.join(dataRoot,'audits')),
    readEntries(path.join(dataRoot,'market'))
  ]);
  const forecasts=research.filter(x=>x.data?.kind==='exploratory-paper-forecast'&&typeof x.data?.id==='string').map(({data:d})=>({
    id:d.id,symbol:d.source?.symbol??null,referenceDate:d.referenceDate??null,createdAt:d.createdAt??null,
    status:d.status??'UNKNOWN',referenceClose:d.referenceClose??null,horizonTradingSessions:d.horizonTradingSessions??null,
    direction:d.analyst?.result?.direction??null,expectedReturnPct:d.analyst?.result?.expectedReturnPct??null,
    confidence:d.analyst?.result?.confidence??null,thesis:d.analyst?.result?.thesis??null,
    skepticVerdict:d.skeptic?.result?.verdict??null,skepticReasoning:d.skeptic?.result?.reasoning??null,
    analystModel:d.analyst?.model??null,skepticModel:d.skeptic?.model??null,
    inputTokens:(d.analyst?.trace?.inputTokens??0)+(d.skeptic?.trace?.inputTokens??0),
    outputTokens:(d.analyst?.trace?.outputTokens??0)+(d.skeptic?.trace?.outputTokens??0),
    evaluationStatus:d.evaluation?.status??null,
    quality:d.source?.quality?.status??'UNKNOWN'
  })).sort((a,b)=>(b.createdAt??'').localeCompare(a.createdAt??''));
  const auditSummaries=audits.filter(x=>x.data?.researchId).map(({data:d})=>({
    researchId:d.researchId,version:d.auditorVersion??d.auditVersion??null, createdAt:d.auditedAt??d.createdAt??null,
    summary:d.summary??null, findings:Array.isArray(d.findings)?d.findings.map(f=>({agent:f.agent,code:f.code,severity:f.severity,why:f.why})):[]
  }));
  const snapshots=market.filter(x=>Array.isArray(x.data?.bars)&&x.data?.symbol).map(({data:d})=>({
    symbol:d.symbol,provider:d.provider,interval:d.interval,currency:d.currency,collectedAt:d.collectedAt,
    bars:d.bars.length,lastDate:d.bars.at(-1)?.date??null,lastClose:d.bars.at(-1)?.close??null,
    adjustments:d.adjustments,completeness:d.completeness
  }));
  return {schemaVersion:1,mode:'read-only',generatedAt:new Date().toISOString(), forecasts,audits:auditSummaries,snapshots,
    traders:[
      {id:'trader-market',name:'MARKET',role:'Données financières',kind:'deterministic',execution:'cli',status:'not_monitored'},
      {id:'trader-analyst',name:'ANALYST',role:'Analyse prospective',kind:'ollama',execution:'cli',status:'not_monitored'},
      {id:'trader-skeptic',name:'SKEPTIC',role:'Contradiction scientifique',kind:'ollama',execution:'cli',status:'not_monitored'},
      {id:'trader-auditor',name:'Scientific Auditor',role:'Audit déterministe',kind:'deterministic',execution:'cli',status:'not_monitored'}
    ]};
}
export function makeDashboardServer({dataRoot='data/trader'}={}) {
 return http.createServer(async(req,res)=>{
   res.setHeader('Content-Type','application/json; charset=utf-8');
   res.setHeader('Cache-Control','no-store');
   if(req.method!=='GET') {res.writeHead(405,{Allow:'GET'});res.end(JSON.stringify({error:'Lecture seule'}));return;}
   const route=req.url?.split('?')[0];
   if(!['/trader-api/overview','/trader-api/community','/trader-api/mission-runs'].includes(route)) {res.statusCode=404;res.end(JSON.stringify({error:'Not found'}));return;}
   try{if(route==='/trader-api/mission-runs'){const runs=await listMissionRuns(dataRoot);res.end(JSON.stringify({schemaVersion:1,mode:'read-only',runs:runs.map(m=>({id:m.id,symbol:m.symbol,status:m.status,createdAt:m.createdAt,updatedAt:m.updatedAt,referenceDate:m.referenceDate,quality:m.quality,model:m.model,stages:m.stages,events:m.events,reviewReason:m.reviewReason,researchId:m.researchId??null,auditSummary:m.auditSummary??null}))}));return;}const overview=await traderOverview(dataRoot);res.end(JSON.stringify(route==='/trader-api/community'?communityProjection(overview):overview));}
   catch(e){console.error('Trader dashboard:',e.message);res.statusCode=500;res.end(JSON.stringify({error:'Erreur de lecture des données Trader'}));}
 });
}
if(process.argv[1] && path.resolve(process.argv[1])===path.resolve(new URL(import.meta.url).pathname)){
 const host='127.0.0.1',port=Number(process.env.TRADER_DASHBOARD_PORT||8790);
 makeDashboardServer().listen(port,host,()=>console.log(`Trader read-only API http://${host}:${port}/trader-api/overview`));
}
