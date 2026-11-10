// AINETWORK v0.7.5 — volonté de participer puis prix, deux décisions distinctes.
import crypto from 'node:crypto';
const hash=v=>crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0,16);
const strategicCodes=['strategic','capacity','risk','scope','other'];
const priceCodes=['strategic','risk','scope','other'];
const fullCodes=[...strategicCodes,'budget_insufficient','floor_unreachable'];
export function compactSellerContext(c){return {sellerId:c.agentId,goal:c.profile.goal,strategy:c.profile.strategy,skill:c.skill,
 demand:String(c.description).slice(0,350),scope:c.offer.scope,
 economic:{floor:c.economic.floor,catalogue:c.offer.price,available:c.economic.available,
  feasible:c.economic.feasible,range:c.economic.feasibleRange},
 evidence:c.passport?.tests?{tests:c.passport.tests}:null,
 objection:c.objection?{facts:c.objection.facts,issues:c.objection.issues,previousDecision:c.objection.prior,explicitCorrection:'Vérifie le budget disponible et les limites de prix. Tu peux maintenir un refus uniquement avec un autre motif cohérent. Ne confonds jamais catalogue et budget. Le test de compétence enregistré est une preuve locale, pas une certification externe.'}:undefined};}
export function validateSellerChoice(value,context){
 if(!value||!['bid','decline'].includes(value.action))throw Error('Action vendeur invalide');
 if(value.action==='bid'&&!Number.isSafeInteger(value.price))throw Error('Prix vendeur invalide');
 if(value.action==='bid'&&(value.price<context.economic.floor||value.price>context.offer.price||value.price>context.economic.available))throw Error('Prix vendeur hors limites');
 if(!fullCodes.includes(value.reasonCode)){
  const aliases={feasible:'strategic',profit:'strategic',profitability:'strategic',margin:'strategic',price:'strategic',budget:'budget_insufficient',unknown:'other',scope_conflict:'scope'};
  const mapped=aliases[String(value.reasonCode||'').toLowerCase()]||'other';
  value={...value,reasonCode:mapped,reasonCodeNormalized:true};
 }
 if(typeof value.reason!=='string'||!value.reason.trim()||value.reason.length>500)throw Error('Justification vendeur absente');
 return {action:value.action,price:value.action==='bid'?value.price:null,reasonCode:value.reasonCode,reason:value.reason.trim(),reasonCodeNormalized:!!value.reasonCodeNormalized};
}
export function validateSellerIntent(value,brief){
 if(!value||!['interested','decline'].includes(value.intent))throw Error('Intention vendeur invalide');
 if(typeof value.reason!=='string'||!value.reason.trim()||value.reason.length>400)throw Error('Motif intention absent');
 if(!strategicCodes.includes(value.reasonCode))throw Error('Motif intention invalide');
 // L'absence de prix est intentionnelle : un vendeur ne peut pas refuser une valeur qu'il n'a pas encore proposée.
 const r=value.reason.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 if(value.intent==='decline'&&brief.economic.feasible&&/(?:budget|prix|plancher|catalogue|montant|14 cr|8 cr)/.test(r)&&/(?:depasse|insuffisan|impossib|hors|trop (?:bas|haut|eleve)|ne permet pas)/.test(r))throw Error('Refus fondé sur un prix impossible alors que le Broker a confirmé une plage réalisable');
 // Refus motivés par des exigences absentes du cahier des charges : demander une réévaluation, pas forcer la vente.
 if(value.intent==='decline'&&brief.skill==='validate-json'&&value.reasonCode==='scope'&&/(?:exhaustif|tous les champs|tous champs|delai|délais)/.test(r))
  throw Error('Refus fondé sur une exigence exhaustive ou un délai non indiqué dans la mission : comparer uniquement les trois champs requis. Un refus pour une autre limite réelle demeure possible');
 if(value.intent==='decline'&&value.reasonCode==='strategic'&&/^(?:je )?(?:suis )?(?:prudent|selectif)|rester selectif|souhaite rester selectif|ne correspond pas a (?:ma|sa) strategie/.test(r)&&!/(?:charge|client|contrat en cours|priorit|risque specifique|disponib)/.test(r))
  throw Error('Motif stratégique trop générique : préciser un arbitrage commercial concret ou reconsidérer la candidature');
 return value;
}
// Dossier d'opportunité vérifiable. Ne modifie pas les exigences du donneur d'ordre.
export function sellerOpportunity(brief){
 const evidence=brief.evidence?.tests;
 const demand=String(brief.demand||'');
 const scope=String(brief.scope||'');
 const terms={skill:brief.skill,requested:demand,declaredScope:scope,
  financialFeasibility:brief.economic.feasible?'plage de prix réalisable':'aucune plage réalisable',
  permittedPriceRange:brief.economic.range,
  testEvidence:evidence?{passed:evidence.passed,total:evidence.total,limitedToLocalCampaign:true}:null,
  customerConstraints:{deadline:'non précisé',exhaustiveDocumentValidation:'non demandée explicitement',additionalFields:'non précisé',negativeAmounts:'non précisé'},
  opportunity:'Une candidature recevable donne accès à une sélection et éventuellement un contrat ; ni vente ni réputation ne sont garanties.',
  options:['participer au périmètre explicitement demandé','refuser pour une limite réelle et identifiée']};
 return terms;
}
const jsonSchema=(fields)=>({type:'object',additionalProperties:false,properties:fields,required:Object.keys(fields)});
export async function sequencedSeller({context,url,model,timeoutMs=90000,fetchImpl=fetch,onPhase=()=>{}}){
 const endpoint=new URL('/api/chat',url);
 if(!['127.0.0.1','localhost','::1'].includes(endpoint.hostname))throw Error('Vendeur : modèle distant désactivé');
 const brief=compactSellerContext(context),usageCalls=[];
 const opportunity=sellerOpportunity(brief);
 onPhase({action:'seller_opportunity_brief',details:`Dossier d’opportunité présenté à ${brief.sellerId} : mission ${brief.skill}, plage ${JSON.stringify(brief.economic.range)}, preuves locales ${opportunity.testEvidence?opportunity.testEvidence.passed+'/'+opportunity.testEvidence.total:'absentes'}. Aucun engagement imposé.`,context:opportunity});
 const intentSchema=jsonSchema({intent:{type:'string',enum:['interested','decline']},reasonCode:{type:'string',enum:strategicCodes},reason:{type:'string'}});
 const bidSchema=jsonSchema({price:{type:'integer'},reasonCode:{type:'string',enum:priceCodes},reason:{type:'string'}});
 async function ask(stage,system,input,schema,validator){
  let lastError=null,raw=null,previousInvalid=null,priorRawHash=null;
  for(let attempt=0;attempt<3;attempt++){
   const messages=[{role:'system',content:system},{role:'user',content:JSON.stringify(attempt===0?input:{...input,previousInvalid,correction:lastError,consigne:'Réexamine les faits spécifiques et reformule une NOUVELLE appréciation. Si tu refuses, identifie un motif réel, non inventé. Tu peux toujours refuser librement.'})}];
   const payload={model,stream:false,think:false,format:schema,options:{temperature:attempt?0.2:0.4,num_predict:attempt?350:240},messages};
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
   try{
    const response=await fetchImpl(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:controller.signal});
    if(!response.ok)throw Error('HTTP Ollama '+response.status);
    const data=await response.json();raw=String(data.message?.content??'');
    const usage={kind:`seller_${stage}${attempt?'_retry':''}`,inputTokens:Number.isSafeInteger(data.prompt_eval_count)?data.prompt_eval_count:null,outputTokens:Number.isSafeInteger(data.eval_count)?data.eval_count:null,doneReason:data.done_reason||null,durationNs:Number.isFinite(data.total_duration)?data.total_duration:null};
    usageCalls.push(usage);
    if(data.done!==true||(data.done_reason&&data.done_reason!=='stop'))throw Error('Génération vendeur interrompue : '+(data.done_reason||'inconnue'));
    const result=validator(JSON.parse(raw));
    onPhase({action:`seller_${stage}_validation`,details:`${stage} : réponse vérifiée${attempt?' après correction':''}`,tech:{model,usageCalls:[]},requestHash:hash(payload),responseHash:hash(raw),attempt:attempt+1});
    return {result,raw,payload,usage};
   }catch(error){
    const repeated=priorRawHash!==null&&priorRawHash===hash(raw);priorRawHash=hash(raw);previousInvalid=raw;lastError=error.name==='AbortError'?'Délai Ollama vendeur dépassé':error.message;
    onPhase({action:`seller_${stage}_retry`,details:`${stage} : tentative ${attempt+1} invalide (${lastError})${repeated?' ; réponse identique à la précédente':''}`,tech:{model,usageCalls:[]},requestHash:hash(payload),responseHash:hash(raw),attempt:attempt+1,repeated});
    if(repeated){const fatal=Error(`${stage} vendeur : réponse invalide répétée ; arrêt sans troisième appel identique (${lastError})`);fatal.diagnostics={model,usageCalls,stage,lastError,rawResponse:raw,repeatedResponseHash:hash(raw)};throw fatal;}
    if(attempt===2){const fatal=Error(`${stage} vendeur invalide après 3 essais : ${lastError}`);fatal.diagnostics={model,usageCalls,stage,lastError,rawResponse:raw};throw fatal;}
   }finally{clearTimeout(timer)}
  }
 }
 const intentSystem='Tu es un prestataire autonome dans une place de marché. PREMIÈRE étape : souhaites-tu répondre à cette opportunité ? L objectif du marché est de trouver des collaborations mutuellement utiles, pas de collectionner des refus abstraits. Évalue ton savoir-faire concret, les preuves et l intérêt de gagner de nouvelles références. Les contraintes absentes du besoin ne sont PAS des obligations : ne suppose ni délai, ni vérification exhaustive de tous les champs, ni interdiction des valeurs négatives. Un test local réussi dans le périmètre est un argument de candidature, PAS une garantie. Si feasible=true le budget client permet un prix dans range, et aucun prix n est demandé à cette étape. Tu es LIBRE de refuser pour une limite réelle, un risque précis ou une priorité commerciale concrète, mais justifie les faits sans inventer de contrainte. Ne refuse pas seulement parce que ton profil est prudent ou junior. Ne donne aucun prix. JSON strict : intent interested|decline, reasonCode strategic|capacity|risk|scope|other, reason en français.';
 const interest=await ask('intent',intentSystem,{seller:brief.sellerId,goal:brief.goal,strategy:brief.strategy,mission:brief.demand,scope:brief.scope,economic:brief.economic,opportunity,evidence:brief.evidence,objection:brief.objection},intentSchema,v=>validateSellerIntent(v,brief));
 if(interest.result.intent==='decline'){
  const d={action:'decline',price:null,reasonCode:interest.result.reasonCode,reason:interest.result.reason};
  const last=interest.usage;
  return {...d,tech:{model,doneReason:'stop',inputTokens:last.inputTokens,tokens:last.outputTokens,usageCalls,requestId:hash(interest.payload),responseId:hash(interest.raw),rawResponse:interest.raw}};
 }
 // À ce stade, une plage réalisable est un fait et non une opinion du LLM.
 if(!brief.economic.feasible||!Array.isArray(brief.economic.range)){
  return {action:'decline',price:null,reasonCode:'floor_unreachable',reason:'Aucun prix dans la plage réalisable calculée par le Broker.',tech:{model,doneReason:'stop',usageCalls,requestId:hash(interest.payload),responseId:hash(interest.raw)}};
 }
 const [min,max]=brief.economic.range;
 const priceSystem=`Tu as décidé librement de participer à cette mission. DEUXIÈME étape : propose ton prix entier en CR, inclus entre ${min} et ${max}. Ce sont les bornes de TON offre, pas une proposition de prix de l'acheteur. Choisis selon ta stratégie, sans obliger un prix minimum. Ne modifie pas le choix de participer. JSON strict : price entier, reasonCode strategic|risk|scope|other, reason en français.`;
 const pricing=await ask('price',priceSystem,{seller:brief.sellerId,strategy:brief.strategy,goal:brief.goal,skill:brief.skill,scope:brief.scope,minimum:min,maximum:max,catalogue:brief.economic.catalogue,availableBudget:brief.economic.available,participationReason:interest.result.reason},bidSchema,v=>{
  if(!v||!Number.isSafeInteger(v.price)||v.price<min||v.price>max)throw Error(`Prix hors intervalle inclusif [${min},${max}]`);
  if(!priceCodes.includes(v.reasonCode)||typeof v.reason!=='string'||!v.reason.trim())throw Error('Justification de prix invalide');
  return v;
 });
 const d=validateSellerChoice({action:'bid',...pricing.result},context),last=pricing.usage;
 return {...d,tech:{model,doneReason:'stop',inputTokens:last.inputTokens,tokens:last.outputTokens,usageCalls,requestId:hash(pricing.payload),responseId:hash(pricing.raw),rawResponse:pricing.raw,participation:{intent:'interested',reason:interest.result.reason,reasonCode:interest.result.reasonCode}}};
}
