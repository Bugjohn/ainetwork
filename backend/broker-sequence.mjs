// Broker v0.7.2 — independent, local-only two-phase buyer inference.
// Analysis is a non-authoritative opinion. The final decision is separate and schema-checked.
import crypto from 'node:crypto';
const hash=s=>crypto.createHash('sha256').update(JSON.stringify(s)).digest('hex').slice(0,16);
const actionCodes=['price','quality','scope','risk','evidence','strategic','other'];
export function compactBuyerContext(context){
 const offers=(context.bids||[]).filter(x=>Number.isSafeInteger(x.price)).map(x=>({
  offerId:x.offerId,agentId:x.agentId,contractKind:x.contractKind||'full',price:x.price,totalCost:x.price+(context.commission??1),
  scope:String(x.scope||'').slice(0,230),
  evidence:{tests:x.competenceEvidence?.tests?`${x.competenceEvidence.tests.passed}/${x.competenceEvidence.tests.total}`:'non renseignés',
   certification:x.competenceEvidence?.certification||'non renseignée',
   completedMissions:x.competenceEvidence?.completedMissions??null}
 }));
 return {buyerId:context.agentId,strategy:context.buyerStrategy,goal:context.buyerGoal,
  need:String(context.description||'').slice(0,450),skill:context.skill,
  budget:context.budget,commission:context.commission??1,offers};
}
// Audit of buyer's stated comparisons. Only obvious, verifiable claims trigger warnings.
// An absence of flags never certifies the reasoning.
const norm=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
export function auditBuyerAnalysis(analysis,offers){
 const text=norm(analysis),issues=[],facts={priceByAgent:Object.fromEntries(offers.map(o=>[o.agentId,o.price])),
  evidenceByAgent:Object.fromEntries(offers.map(o=>[o.agentId,{tests:o.evidence?.tests||null,completedMissions:o.evidence?.completedMissions??null}]))};
 if(offers.length>=2){
  const allEqual=offers.every(o=>o.totalCost===offers[0].totalCost);
  if(allEqual&&/(moins cher|plus cher|meilleur tarif|plus abordable|tarif inferieur|prix inferieur|cout inferieur|prix plus bas|meilleur prix)/.test(text))
   issues.push(`Comparaison tarifaire non étayée : toutes les offres coûtent ${offers[0].totalCost} CR commission incluse.`);
  // Distinguish local tests from unspecified evidence, without guessing which seller is meant by ordinal.
  if(offers.every(o=>!o.evidence?.tests||o.evidence.tests==='non renseignés')&&/(a (?:des |reussi des )?tests? locaux|tests? locaux (?:reussis?|valides?|presentes?))/u.test(text))
   issues.push('Tests locaux présentés comme disponibles, alors qu’aucune offre n’a de résultat de test enregistré.');
 }
 return {level:issues.length?'warning':'unverified',issues,facts,checkedBy:'buyer-facts-v1',note:'Heuristiques conservatrices ; ne certifient pas l’analyse et n’imposent pas le choix.'};
}
function validateChoice(d,offers){
 if(!d||typeof d!=='object'||!['select','decline','clarify'].includes(d.action))throw Error('Action acheteur invalide');
 if(typeof d.reason!=='string'||!d.reason.trim()||d.reason.trim().length>450)throw Error('Justification manquante ou trop longue');
 if(d.action==='select'&&!offers.some(x=>x.offerId===d.offerId))throw Error('Identifiant offre sélectionnée inconnu');
 const code=actionCodes.includes(d.reasonCode)?d.reasonCode:'other';
 return {action:d.action,offerId:d.action==='select'?d.offerId:null,reason:d.reason.trim(),reasonCode:code,reasonCodeNormalized:code!==d.reasonCode};
}
export async function sequencedBuyer({context,url,model,timeoutMs=90000,fetchImpl=fetch,onPhase=()=>{}}){
 const endpoint=new URL('/api/chat',url);
 if(!['127.0.0.1','localhost','::1'].includes(endpoint.hostname))throw Error('Broker : modèle distant désactivé (future connexion explicite nécessaire)');
 const compact=compactBuyerContext(context);
 const allCalls=[];
 const makeCall=async({phase,messages,format,limit})=>{
  const controller=new AbortController();const timeout=setTimeout(()=>controller.abort(),timeoutMs);
  const payload={model,stream:false,think:false,format,options:{temperature:phase==='analysis'?0.45:0.25,num_predict:limit},messages};
  try{
   const r=await fetchImpl(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:controller.signal});
   if(!r.ok)throw Error(`HTTP Ollama ${r.status}`);
   const d=await r.json();
   const usage={kind:phase,inputTokens:Number.isSafeInteger(d.prompt_eval_count)?d.prompt_eval_count:null,
    outputTokens:Number.isSafeInteger(d.eval_count)?d.eval_count:null,doneReason:d.done_reason||null,
    durationNs:Number.isFinite(d.total_duration)?d.total_duration:null};
   allCalls.push(usage);
   const raw=String(d.message?.content??'');
   if(d.done!==true||!['stop',undefined,null].includes(d.done_reason)){
    const err=Error(`Génération ${phase} interrompue : ${d.done_reason||'inconnue'}`);
    err.retryable=d.done_reason==='length';err.raw=raw;err.usage=usage;throw err;
   }
   return {raw,usage,requestId:hash(payload),responseId:hash(raw)};
  }finally{clearTimeout(timeout)}
 };
 const analysisPrompt=[{role:'system',content:'Tu es un acheteur indépendant. Compare chaque offre selon le prix total, le périmètre et les preuves disponibles. Fais 2-4 phrases courtes en français, sans JSON. Ne suppose aucune exigence non précisée. Les tests locaux ne sont pas des garanties universelles.'},
  {role:'user',content:JSON.stringify(compact)}];
 let analysis='Analyse indisponible';
 try{
  const a=await makeCall({phase:'analysis',messages:analysisPrompt,format:undefined,limit:180});
  analysis=a.raw.trim().slice(0,700)||'Analyse non fournie';
  onPhase({action:'buyer_analysis',details:analysis,context:compact,tech:{model,requestId:a.requestId,usageCalls:[a.usage]}});
  const audit=auditBuyerAnalysis(analysis,compact.offers);
  onPhase({action:'buyer_analysis_fact_check',details:audit.issues.join(' ')||'Aucune contradiction factuelle explicite détectée.',audit,tech:{model,usageCalls:[]}});
  if(audit.level==='warning'){analysis='Analyse initiale contestée : '+audit.issues.join(' ')+' Décision à partir des faits vérifiés uniquement.';} 
 }catch(error){
  onPhase({action:'buyer_analysis_error',details:error.message,context:compact,tech:error.usage?{model,usageCalls:[error.usage]}:undefined});
  // No automatic commercial failure: the next phase still has authoritative offer facts.
 }
 const schema={type:'object',additionalProperties:false,properties:{
  action:{type:'string',enum:['select','decline','clarify']},offerId:{type:['string','null']},
  reasonCode:{type:'string',enum:actionCodes},reason:{type:'string'}},required:['action','offerId','reasonCode','reason']};
 const facts={buyerId:compact.buyerId,budget:compact.budget,commission:compact.commission,need:compact.need,
  offers:compact.offers.map(({offerId,agentId,totalCost,scope,evidence,contractKind})=>({offerId,agentId,totalCost,scope,evidence,contractKind}))};
 const decisionMessages=[{role:'system',content:'Tu prends une décision ACHETEUR à partir des offres. Réponds en JSON uniquement. action=select, decline ou clarify. select exige offerId exact. decline/clarify exigent offerId=null. reasonCode=price, quality, scope, risk, evidence, strategic ou other. reason est une phrase en français (non vide). Ne fabrique pas de contrainte. IMPORTANT : contractKind=pilot signifie ESSAI DISTINCT sur un seul JSON, pas la mission complète. Tu ne peux sélectionner cet essai que si cette portée réduite répond à ce que tu veux effectivement commander. Une offre sous budget peut être refusée. Les prix sont en CR.'},
  {role:'user',content:JSON.stringify({facts,analysis:'Avis non vérifié : '+analysis.slice(0,380),instruction:'Décide librement à partir des prix et preuves factuels ci-dessus; la justification doit correspondre à ton action. Une analyse contestée n’est pas une preuve.'})}];
 let firstInvalid=null;
 try{
  for(let attempt=0;attempt<3;attempt++){
   const messages=attempt===0?decisionMessages:[
    {role:'system',content:'Réponds uniquement par un objet JSON valide avec action, offerId, reasonCode, reason. Choisis librement parmi les offres existantes; la justification doit être une phrase française.'},
    {role:'user',content:JSON.stringify({facts:{budget:facts.budget,offers:facts.offers.map(x=>({offerId:x.offerId,agentId:x.agentId,totalCost:x.totalCost}))},
     previousError:firstInvalid?.error,previousRaw:firstInvalid?.raw?.slice(0,450),instruction:'Corrige le FORMAT et conserve le sens de la décision si identifiable.'})}];
   let answer;
   try{
    answer=await makeCall({phase:attempt?'decision_repair':'decision',messages,format:schema,limit:attempt?480:320});
    const value=validateChoice(JSON.parse(answer.raw),compact.offers);
    const ownCalls=allCalls.filter(c=>c.kind!=='analysis');
    onPhase({action:'buyer_decision_validation',details:`Décision ${value.action} : structure valide${value.reasonCodeNormalized?' (motif normalisé en other)':''}`,tech:{model,requestId:answer.requestId,usageCalls:[]}});
    return {...value,tech:{model,doneReason:'stop',inputTokens:answer.usage.inputTokens,tokens:answer.usage.outputTokens,
     usageCalls:ownCalls,rawResponse:answer.raw,responseId:answer.responseId,requestId:answer.requestId,
     structuredRepair:attempt,invalidInitial:firstInvalid,phase:'decision',analysisSeparate:true}};
   }catch(error){
    firstInvalid=firstInvalid||{error:error.message,raw:error.raw||answer?.raw||null};
    onPhase({action:'buyer_decision_retry',details:`Tentative ${attempt+1} invalide : ${error.message}`,tech:{model,usageCalls:[]}});
    if(attempt===2)throw error;
   }
  }
 }catch(error){
  const err=Error(`Décision structurée indisponible après 3 tentatives : ${error.message}`);
  err.diagnostics={usageCalls:allCalls.filter(x=>x.kind!=='analysis'),firstInvalid,model};
  throw err;
 }
}

// Vérification après décision : signale les comparaisons manifestement fausses, sans changer le choix.
export function auditBuyerDecisionFacts(decision,offers){
 const r=norm(decision.reason),issues=[];
 const chosen=offers.find(o=>o.offerId===decision.offerId);
 const samePrice=offers.length>1&&offers.every(o=>o.totalCost===offers[0].totalCost);
 if(samePrice&&/(moins cher|plus cher|meilleur tarif|plus abordable|prix (?:le )?plus bas|tarif (?:le )?plus bas)/.test(r))
  issues.push(`Aucun avantage tarifaire démontré : toutes les offres coûtent ${offers[0].totalCost} CR, commission incluse.`);
 if(chosen&&/\b(?:certifie|certification obtenue|certification valide)\b/.test(r)&&!['certifié','certifie','certified'].includes(norm(chosen.evidence?.certification)))
  issues.push(`Certification revendiquée sans preuve pour ${chosen.agentId} (${chosen.evidence?.certification||'non renseignée'}).`);
 return {level:issues.length?'warning':'unverified',issues,checkedBy:'buyer-choice-facts-v1',note:'Aucune modification automatique de la décision.'};
}
