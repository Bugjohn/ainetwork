// J2.1: a read-only projection of archived work, not a task scheduler.
export const TRADER_IDENTITIES = Object.freeze([
  {id:'trader-market',name:'MARKET',role:'Données financières',kind:'deterministic',model:null,capabilities:['historical-ohlcv','data-quality'],execution:'cli'},
  {id:'trader-analyst',name:'ANALYST',role:'Analyse prospective',kind:'ollama',model:null,capabilities:['five-session-forecast'],execution:'cli'},
  {id:'trader-skeptic',name:'SKEPTIC',role:'Contradiction scientifique',kind:'ollama',model:null,capabilities:['challenge-forecast'],execution:'cli'},
  {id:'trader-auditor',name:'SCIENTIFIC AUDITOR',role:'Audit déterministe',kind:'deterministic',model:null,capabilities:['fact-check','claim-check'],execution:'cli'}
]);
const validIso = x => typeof x === 'string' && Number.isFinite(Date.parse(x)) ? x : null;
export function communityProjection(overview) {
  const agents=TRADER_IDENTITIES.map(a=>({...a,domain:'Trader',identityType:'declared-component',registeredWithBroker:false,availability:'unknown',runtimeStatus:'not_monitored',lastActivityAt:null}));
  const byId=new Map(agents.map(a=>[a.id,a]));
  const missions=[];
  for(const f of overview.forecasts??[]) {
    if(typeof f.id!=='string'||!f.id)continue;
    const audits=(overview.audits??[]).filter(a=>a.researchId===f.id);
    const steps=[
      {id:'market',agentId:'trader-market',kind:'market-snapshot',state:'recorded',timestamp:null,detail:`Source ${f.quality??'UNKNOWN'}`},
      {id:'analyst',agentId:'trader-analyst',kind:'analysis',state:'recorded',timestamp:null,detail:f.direction??'non renseignée'},
      {id:'skeptic',agentId:'trader-skeptic',kind:'challenge',state:'recorded',timestamp:null,detail:f.skepticVerdict??'non renseigné'},
      ...audits.map((a,i)=>({id:`audit-${i}`,agentId:'trader-auditor',kind:'audit',state:'recorded',timestamp:validIso(a.createdAt),detail:`${a.summary?.warnings??0} avertissements · version ${a.version??'historique'}`}))
    ];
    missions.push({id:`research:${f.id}`,sourceId:f.id,domain:'Trader',kind:'exploratory-paper-forecast',symbol:f.symbol??null,createdAt:validIso(f.createdAt),referenceDate:f.referenceDate??null,status:'archived',quality:f.quality??'UNKNOWN',execution:'historical-cli',horizonTradingSessions:f.horizonTradingSessions??null,steps});
    for(const [id,model] of [['trader-analyst',f.analystModel],['trader-skeptic',f.skepticModel]]) {
      const a=byId.get(id);if(model&&a.model===null)a.model=model;
      if(validIso(f.createdAt) && (!a.lastActivityAt||f.createdAt>a.lastActivityAt))a.lastActivityAt=f.createdAt;
    }
    for(const id of ['trader-market','trader-auditor']) {
      const a=byId.get(id);
      if(validIso(f.createdAt) && (!a.lastActivityAt||f.createdAt>a.lastActivityAt))a.lastActivityAt=f.createdAt;
    }
  }
  missions.sort((a,b)=>(b.createdAt??'').localeCompare(a.createdAt??''));
  return {schemaVersion:1,mode:'read-only',semantics:'historical-projection-not-a2a',generatedAt:overview.generatedAt,agents,missions};
}
