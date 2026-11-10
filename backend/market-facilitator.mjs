// AINETWORK v0.7.7 — Second tour de marché facultatif, sans enchère imposée.
import crypto from 'node:crypto';
const sha=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0,16);
const allowed=['full','pilot','clarify','decline'];
export const pilotScope='Mission d’essai distincte : validation des trois champs typés client, facture et montant sur UN document JSON fourni par l’acheteur ; compte rendu des erreurs. Ne remplace pas la mission complète.';
export function facilitatorMenu({skill,description,economic,evidence}){
 const range=economic.feasibleRange;
 return {skill,initialRequest:description,financialRange:range,
  evidence:evidence?.tests?{passed:evidence.tests.passed,total:evidence.tests.total,source:'campagne locale'}:null,
  choices:[
   {kind:'full',scope:description,meaning:'Candidature sur la mission entière, sans exigences ajoutées'},
   {kind:'pilot',scope:pilotScope,meaning:'Proposition alternative d’essai limité ; l’acheteur doit accepter ce périmètre distinct'},
   {kind:'clarify',meaning:'Demande de précision à l’acheteur, pas une offre'},
   {kind:'decline',meaning:'Refus libre, non pénalisé automatiquement'}],
  note:'Aucune obligation de proposer, aucun changement automatique de la commande initiale. Le vendeur choisit.'};
}
export function validateFacilitatorReply(value,menu){
 if(!value||!allowed.includes(value.action))throw Error('Option de négociation inconnue');
 if(typeof value.reason!=='string'||!value.reason.trim()||value.reason.length>420)throw Error('Motif de négociation invalide');
 if(['full','pilot'].includes(value.action)){
  if(!Array.isArray(menu.financialRange)||!Number.isSafeInteger(value.price)||value.price<menu.financialRange[0]||value.price>menu.financialRange[1])throw Error('Prix négocié hors bornes');
 }else if(value.price!=null)throw Error('Pas de prix sur une clarification ou un refus');
 if(value.action==='clarify'&&(!value.question||typeof value.question!=='string'||value.question.trim().length<8))throw Error('Une clarification exige une question concrète');
 return {action:value.action,price:['full','pilot'].includes(value.action)?value.price:null,reason:value.reason.trim(),question:value.action==='clarify'?value.question.trim().slice(0,300):null};
}
export async function negotiateSellerAlternative({context,url,model,fetchImpl=fetch,timeoutMs=65000,onPhase=()=>{}}){
 const target=new URL('/api/chat',url);
 if(!['127.0.0.1','localhost','::1'].includes(target.hostname))throw Error('Le facilitateur utilise uniquement Ollama local');
 const menu=facilitatorMenu({skill:context.skill,description:context.description,economic:context.economic,evidence:context.passport});
 const schema={type:'object',additionalProperties:false,properties:{action:{type:'string',enum:allowed},price:{type:['integer','null']},reason:{type:'string'},question:{type:['string','null']}},required:['action','price','reason','question']};
 const usageCalls=[];
 let lastRaw=null,lastResponseHash=null;
 onPhase({action:'facilitator_menu',details:'Broker : proposition d’un second tour avec mission complète, essai limité, clarification ou refus libre.',menu});
 let lastError='';
 for(let attempt=0;attempt<2;attempt++){
  const messages=[{role:'system',content:'Tu es un vendeur indépendant. Après un premier refus, le Broker ouvre une NOUVELLE négociation. Tu peux proposer la mission complète (full), un essai sur un seul JSON (pilot), demander une précision (clarify) ou refuser (decline). Le pilot est un AUTRE contrat limité, jamais la mission complète. Une candidature peut te donner des revenus et une référence seulement après exécution vérifiée. Ne suppose aucune exigence absente. Décide librement. Choisis un prix entier dans la plage si full ou pilot ; sinon price=null. Pour clarify, question précise obligatoire ; sinon question=null. Réponds en JSON.'},{role:'user',content:JSON.stringify({sellerId:context.agentId,strategy:context.profile.strategy,skill:context.skill,menu,priorDecline:context.priorDecline,clarification:context.clarification||null,verifiedFacts:{customerDocumentProvided:false,additionalFieldsSpecified:false,negativeAmountsSpecified:false,priceRange:menu.financialRange},negotiationQuestion:attempt===0?(context.clarification?'Le Broker a répondu à ta question. À partir de cette NOUVELLE information, peux-tu proposer une mission complète, un essai, une autre question indispensable, ou refuser ?':'Quelle prestation concrète peux-tu proposer, même limitée à un essai sur un JSON, ou quelle information factuelle te manque pour décider ?'):'Ta proposition précédente est invalide. Ne répète pas la même réponse : conserve ton intention si possible et corrige UNIQUEMENT le champ signalé selon les bornes ci-dessous.',correction:attempt?{previousRaw:lastRaw,problem:lastError,allowedPriceRange:menu.financialRange,allowedActions:allowed}:null})}];
  const payload={model,stream:false,think:false,format:schema,options:{temperature:0.45,num_predict:300},messages};
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
  try{
   const res=await fetchImpl(target,{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify(payload)});
   if(!res.ok)throw Error('HTTP Ollama '+res.status);
   const data=await res.json();
   usageCalls.push({kind:'facilitator'+(attempt?'_repair':''),inputTokens:Number.isSafeInteger(data.prompt_eval_count)?data.prompt_eval_count:null,outputTokens:Number.isSafeInteger(data.eval_count)?data.eval_count:null,durationNs:Number.isFinite(data.total_duration)?data.total_duration:null});
   if(data.done!==true||(data.done_reason&&data.done_reason!=='stop'))throw Error('Génération incomplète '+data.done_reason);
   const raw=String(data.message?.content||'');
   lastRaw=raw;const responseHash=sha(raw);
   onPhase({action:'facilitator_inference',details:`Appel réel à Ollama — tentative ${attempt+1}`,requestHash:sha(payload),responseHash,attempt:attempt+1,tech:{model,usageCalls:[]}});
   const answer=validateFacilitatorReply(JSON.parse(raw),menu);
   return {...answer,tech:{model,doneReason:'stop',inputTokens:usageCalls.at(-1).inputTokens,tokens:usageCalls.at(-1).outputTokens,usageCalls,requestId:sha(payload),responseId:sha(raw),rawResponse:raw}};
  }catch(err){lastError=err.message;const repeated=lastResponseHash!==null&&lastRaw!==null&&lastResponseHash===sha(lastRaw);lastResponseHash=lastRaw===null?null:sha(lastRaw);onPhase({action:'facilitator_retry',details:'Réponse alternative invalide : '+lastError+(repeated?' ; réponse identique, boucle arrêtée':''),responseHash:lastResponseHash,repeated});if(attempt===1||repeated){const error=Error('Négociation alternative indisponible : '+lastError);error.diagnostics={usageCalls,lastError,rawResponse:lastRaw,lastResponseHash};throw error;}}
  finally{clearTimeout(timer)}
 }
}
