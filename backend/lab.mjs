import {summarizeExperimentTokens} from './usage.mjs';
import {sequencedBuyer, compactBuyerContext, auditBuyerDecisionFacts} from './broker-sequence.mjs';
import {sequencedSeller} from './seller-sequence.mjs';
import {negotiateSellerAlternative,pilotScope} from './market-facilitator.mjs';
import {missionDossier,resolveClarification,validateClarificationAnswer} from './mission-clarification.mjs';
import {passports,publicEvidence} from './passport.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {economicEnvelope,evaluateSellerDecision,evaluateBuyerDecision} from './economics.mjs';
import {evaluateRoleDecision} from './roles.mjs';
import {auditDecision, buyerPublicOffers, experimentSummary} from './decision-audit.mjs';

const identifier=()=>crypto.randomUUID().slice(0,8);
const timestamp=()=>new Date().toISOString();
const fail=(message,status=400)=>Object.assign(new Error(message),{httpStatus:status});
const fingerprint=value=>crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0,16);
const comparable=d=>({action:d.action,price:d.price??null,offerId:d.offerId??null,reasonCode:d.reasonCode??null,reason:String(d.reason||'').trim()});
const identical=(a,b)=>JSON.stringify(comparable(a))===JSON.stringify(comparable(b));
const buyerProfiles={
 buyer:{goal:'Obtenir une prestation adaptée et limiter le risque, sans défendre les intérêts du vendeur.',style:'prudent'},
 'buyer-02':{goal:'Privilégier la rapidité et la capacité à obtenir une offre recevable, sans ignorer la qualité.',style:'actif'},
 'buyer-03':{goal:'Rechercher un prix avantageux en comparant rigoureusement les offres et preuves disponibles.',style:'économe'}
};
const profiles={
 seller:{strategy:'prudent',floor:9,goal:'Préserver ses marges et rester sélectif. Il accepte un peu moins que son prix de catalogue si le contrat semble intéressant.'},
 'seller-03':{strategy:'junior',floor:5,goal:'Nouvel entrant sans réputation : chercher des missions, proposer un prix compétitif et appuyer sa candidature sur des épreuves vérifiables. Ne pas inventer de certificats.'},
 'seller-02':{strategy:'conquête',floor:6,goal:'Gagner des parts de marché face à SELLER. Préférer un contrat rentable à une occasion manquée, sans vendre en dessous du plancher.'},
 'invoice-01':{strategy:'spécialiste',floor:15,goal:'Se concentrer sur les factures et éviter toute promesse hors de son périmètre simplifié.'},
 'data-01':{strategy:'volume',floor:9,goal:'Privilégier les tâches répétables et un volume de contrats suffisant.'}
};
export async function ollamaDecision({role,context,url,model,timeoutMs=65000,revisionOf=null,repairAttempt=0}){
 const endpoint=new URL('/api/chat',url);
 if(!['127.0.0.1','localhost','::1'].includes(endpoint.hostname))throw Error('Ollama doit être local');
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{
  const system=role==='buyer'
   ? 'Tu es exclusivement un ACHETEUR. Examine CHAQUE offre indépendamment : une incompatibilité sur une offre ne condamne pas les autres. Choisis ensuite une seule offre acceptable, refuse toutes les offres avec une raison globale explicite, OU demande une clarification sur une exigence réellement ambiguë. Le plafond budgétaire inclut 1 CR de commission. Tu ne disposes ni de prix catalogue, ni de prix plancher. Utilise exclusivement des CR. Une offre sous budget peut être refusée pour preuves insuffisantes, qualité ou risque. Une préférence non mentionnée dans la mission n’est pas une exigence du client. Les champs supplémentaires et les montants négatifs ne sont PAS interdits sauf si le texte de la demande le dit. Si une exigence manque et empêche ton choix, utilise clarify. Réponds seulement par un JSON {"action":"select"|"decline"|"clarify","offerId":string|null,"reasonCode":"price"|"quality"|"scope"|"risk"|"evidence"|"strategic"|"other","reason":string}. Si tu sélectionnes une offre, fournis son identifiant exact.'
   : `Tu es ${context.agentId}, VENDEUR. Objectif: ${context.profile.goal}. Règles vérifiées par le Broker: ${JSON.stringify(context.economic)}. Intervalle de prix fermé, bornes incluses. Tu peux faire une offre ou refuser librement, respecte les bornes incluses de TON intervalle et vérifie les calculs. Devise CR. Retourne seulement JSON {"action":"bid"|"decline","price":number|null,"reasonCode":"strategic"|"capacity"|"risk"|"scope"|"budget_insufficient"|"floor_unreachable"|"other","reason":string}.`;
  const baseContext=Object.fromEntries(Object.entries(context).filter(([key])=>key!=='objection'));
  const revision=context.objection;
  const prior=revisionOf||revision?.prior;
  const messages=[{role:'system',content:system},{role:'user',content:JSON.stringify(baseContext).slice(0,6500)}];
  if(revision){
   // Real conversational continuation: previous model answer is in the assistant turn.
   messages.push({role:'assistant',content:JSON.stringify(comparable(prior))});
   const feedback={speaker:'broker',verifiedFacts:revision.facts,contradictions:revision.issues,previousDecision:comparable(prior),instruction:'Le Broker a relevé une contradiction. Vérifie explicitement les nombres et les bornes inclusives. Donne une NOUVELLE décision JSON et un motif correspondant aux faits. Tu peux maintenir le REFUS, mais pas un motif mathématiquement faux. Si tu ne changes rien, explique pourquoi les faits cités seraient inexacts.'};
   if(repairAttempt)feedback.instruction='Ton dernier essai de correction était STRICTEMENT IDENTIQUE à ta réponse contestée. C’est une nouvelle demande, pas une répétition. Compare les valeurs fournies. Corrige l’argument faux. Tu peux conserver la même action, mais justifie-la autrement, ou indique une limite de compétence. Retourne un NOUVEAU JSON.';
   messages.push({role:'user',content:JSON.stringify(feedback)});
  }
  const requestBody={model,stream:false,think:false,format:'json',options:{temperature:revision?0.45:0.55,num_predict:420},messages};
  const requestId=fingerprint({role,model,messages,options:requestBody.options});
  const allowedCodes=role==='buyer'?['price','quality','scope','risk','evidence','strategic','other']:['strategic','capacity','risk','scope','budget_insufficient','floor_unreachable','other'];
  const parseDecision=raw=>{
   let decision;
   try{decision=JSON.parse(raw)}catch{throw Error('JSON illisible')}
   const validActions=role==='buyer'?['select','decline','clarify']:['bid','decline'];
   if(!validActions.includes(decision.action))throw Error('Action incompatible avec le rôle '+role);
   // Normalize common compact-model aliases only; never fabricate a commercial decision.
   const aliases={proof:'evidence',proofs:'evidence',certification:'evidence',budget:'price',cost:'price',costs:'price',competence:'quality',skill:'quality',clarification:'other',unknown:'other',none:'other'};
   if(typeof decision.reasonCode==='string'){const code=decision.reasonCode.toLowerCase().trim();decision.reasonCode=allowedCodes.includes(code)?code:(allowedCodes.includes(aliases[code])?aliases[code]:decision.reasonCode)}
   if(!allowedCodes.includes(decision.reasonCode))throw Error('Motif structuré invalide pour '+role+' : '+String(decision.reasonCode));
   if(typeof decision.reason!=='string'||!decision.reason.trim()||decision.reason.length>600)throw Error('Justification non valide');
   if(role==='buyer'&&decision.action==='select'&&typeof decision.offerId!=='string')throw Error('Identifiant offre manquant');
   return decision;
  };
  let originalInvalid=null,repairCount=0,raw,data,decision;
  const usageCalls=[];
  for(let attempt=0;attempt<2;attempt++){
   const response=await fetch(endpoint,{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(requestBody)});
   if(!response.ok)throw Error(`HTTP ${response.status}`);
   data=await response.json();
   // One accounting entry per real HTTP inference, including schema repair attempts.
   usageCalls.push({kind:attempt?'structured_repair':'generation',inputTokens:Number.isSafeInteger(data.prompt_eval_count)?data.prompt_eval_count:null,outputTokens:Number.isSafeInteger(data.eval_count)?data.eval_count:null,durationNs:Number.isFinite(data.total_duration)?data.total_duration:null,reportedDone:data.done===true});
   if(data.done!==true||(data.done_reason&&data.done_reason!=='stop'))throw Error(`Génération interrompue : ${data.done_reason||'absence de done'}`);
   raw=data.message?.content;
   if(typeof raw!=='string'||raw.length>3000)throw Error('Sortie non JSON ou trop longue');
   try{decision=parseDecision(raw);break}
   catch(error){
    if(attempt===1){const err=Error(`Réparation JSON échouée : ${error.message}; premier motif : ${originalInvalid?.error}`);err.diagnostics={usageCalls,rawResponse:raw,firstInvalid:originalInvalid,requestId,model};throw err;}
    originalInvalid={error:error.message,rawResponse:raw,responseId:fingerprint(raw)};
    repairCount++;
    // A compact repair turn avoids re-sending a long context that overwhelmed small models.
    requestBody.messages=[{role:'system',content:system},{role:'user',content:JSON.stringify({originalRaw:raw,error:error.message,allowedActions:role==='buyer'?['select','decline','clarify']:['bid','decline'],allowedReasonCodes:allowedCodes,validOfferIds:role==='buyer'?(context.bids||[]).map(b=>b.offerId):undefined,rule:'Réécris cette décision en JSON uniquement. Ne change PAS la décision commerciale. reason = une explication en français, pas un identifiant. Aucun fait nouveau.'})}];
   }
  }
  return {action:decision.action,price:decision.price??null,offerId:decision.offerId??null,reasonCode:decision.reasonCode,reason:decision.reason.trim(),tech:{doneReason:data.done_reason||'stop',tokens:data.eval_count??null,inputTokens:data.prompt_eval_count??null,usageCalls,model,requestId:fingerprint({role,model,messages:requestBody.messages,options:requestBody.options}),initialRequestId:requestId,responseId:fingerprint(raw),messageCount:requestBody.messages.length,revision:!!revision,repairAttempt,structuredRepair:repairCount,invalidInitial:originalInvalid,temperature:requestBody.options.temperature,rawResponse:raw}};
 }catch(e){const error=Error(controller.signal.aborted?'Timeout Ollama':`Ollama : ${e.message}`);if(e.diagnostics)error.diagnostics=e.diagnostics;throw error}finally{clearTimeout(timer)}
}

export function makeLaboratory({dataDir,record,marketState,ollamaUrl='http://127.0.0.1:11434',ollamaModel='qwen2.5:3b',decide=ollamaDecision,sequencedBuyerEnabled=true,buyerSequence=sequencedBuyer,sellerSequence=sequencedSeller,facilitatorSequence=negotiateSellerAlternative,facilitationEnabled=decide===ollamaDecision}){
 const file=path.join(dataDir,'lab.json');let state;
 if(fs.existsSync(file)){try{state=JSON.parse(fs.readFileSync(file,'utf8'))}catch{throw Error('lab.json illisible : aucune donnée écrasée')}}
 else state={version:1,experiments:[]};
 let running=false;
 for(const e of state.experiments){if(e.status==='running'){e.status='review';e.trace.push({at:timestamp(),who:'system',action:'interrupted',details:'Redémarrage : expérience interrompue, aucun contrat créé'});}}
 const save=()=>{const tmp=`${file}.${process.pid}.tmp`;fs.writeFileSync(tmp,JSON.stringify(state,null,2),{mode:0o600});fs.renameSync(tmp,file)};
 save();
 const view=()=>structuredClone({profiles,buyerProfiles,experiments:state.experiments.slice(-60).map(x=>({...x,tokenUsage:summarizeExperimentTokens(x)})),model:ollamaModel,running,summary:experimentSummary(state.experiments)});
 const trace=(e,who,action,details,extra={})=>{
  const entry={at:timestamp(),who,action,details,...extra};e.trace.push(entry);
  record({type:`lab.${action}`,agentId:who,target:who==='buyer'?'broker':'buyer',missionId:e.id,message:details.slice(0,1800),meta:{experimentId:e.id,offerId:extra.offerId||null}});
  save();return entry;
 };

 // The broker challenges false factual claims without deciding on the agent's behalf.
 // One challenge per actor and round; no endless recursive arguments.
 async function contradict({e,role,agentId,context,decision,offer=null,profile=null,bids=[]}){
  const verdict=role==='seller'
   ? auditDecision({role,decision,economic:context.economic,offer})
   : auditDecision({role,decision,bids,budget:e.budget});
  const challenge=verdict.issues.filter(x=>/contradiction|impossible|budget|périmètre|catalogue|devise|offre est sous budget|CR\./i.test(x));
  if(!challenge.length)return decision;
  const facts=role==='seller'
   ? {skill:e.skill,scope:offer.description,validPriceRange:context.economic.feasibleRange,availableBudget:context.economic.available,catalogue:offer.price,currency:'CR',priceIsInclusive:true}
   : {skill:e.skill,availableBudget:e.budget-1,totalBudget:e.budget,commission:1,offers:buyerPublicOffers(bids),currency:'CR'};
  const objection={facts,issues:challenge,prior:{action:decision.action,price:decision.price??null,offerId:decision.offerId??null,reasonCode:decision.reasonCode??null,reason:decision.reason},instruction:'Les faits fournis par le Broker sont vérifiés. Ton motif précédent est contesté, pas ta liberté de choix. Vérifie les bornes inclusives [min,max]. Tu peux CONFIRMER exactement la même décision pour une raison cohérente ou la RÉVISER. Réponds au même schéma JSON que précédemment. Ne prétends pas avoir de preuve non fournie.'};
  trace(e,'broker','objection',`Objection factuelle adressée à ${agentId} : ${challenge.join(' ')}`,{offerId:offer?.id||null,objection});
  try{
   let revised=role==='seller'&&decide===ollamaDecision
    ?await sellerSequence({context:{...context,objection},url:ollamaUrl,model:ollamaModel,onPhase:step=>trace(e,agentId,step.action,step.details,{offerId:offer?.id||null,tech:step.tech,requestHash:step.requestHash??null,responseHash:step.responseHash??null})})
    :await decide({role,context:{...context,objection},url:ollamaUrl,model:ollamaModel,revisionOf:decision});
   const firstIdentical=identical(decision,revised);
   trace(e,agentId,'revision',`Réponse après objection : ${revised.action}${revised.price!=null?' à '+revised.price+' CR':''} — ${revised.reason}`,{offerId:offer?.id||null,changed:!firstIdentical,decision:comparable(revised),tech:revised.tech});
   if(firstIdentical){
    // An identical response does not justify resending the same objection.
    // Keep the refusal, record the loop, and let the genuinely different facilitator round proceed.
    trace(e,'broker','repetition_stopped',`${agentId} a reproduit sa décision : arrêt de la relance identique. Une nouvelle négociation ne sera ouverte qu'avec des options commerciales différentes.`,{
     offerId:offer?.id||null,originalResponseHash:fingerprint(comparable(decision)),revisedResponseHash:fingerprint(comparable(revised)),
     initialRequestHash:decision.tech?.requestId??null,revisedRequestHash:revised.tech?.requestId??null,
     sameDecision:true,additionalOllamaCallsAvoided:1});
   }
   // The model never gets to bypass prices or financial authorization.
   const after=role==='seller'?auditDecision({role,decision:revised,economic:context.economic,offer}):auditDecision({role,decision:revised,bids,budget:e.budget});
   trace(e,'broker','revision_check',`${agentId} : ${after.level} — ${after.issues.join(' ')||'Aucune contradiction explicite détectée'}`,{offerId:offer?.id||null,changed:!identical(decision,revised),semanticAudit:after});
   if(identical(decision,revised))trace(e,'broker','unresolved_objection',`${agentId} maintient une réponse strictement identique malgré l'objection. La contradiction reste ouverte.`,{offerId:offer?.id||null});
   return revised;
  }catch(error){trace(e,'broker','revision_error',`${agentId} : objection sans nouvelle décision exploitable (${error.message}). Première décision conservée.`,{offerId:offer?.id||null});return decision}
 }
 // An explicit local contract countersigned from the seller's binding laboratory bid.
 // This is an experimental signed record, not a qualified electronic signature or an escrow transfer.
 function sign({experimentId,buyerId},{internal=false}={}){
  if(running&&!internal)throw fail('Une expérience est en cours',409);
  const e=state.experiments.find(x=>x.id===experimentId);
  if(!e)throw fail('Expérience introuvable',404);
  if(!['compared','agreed','signed'].includes(e.status))throw fail('L’expérience ne permet pas une signature',409);
  if(e.contract)throw fail('Un contrat est déjà signé pour cet appel d’offres',409);
  const d=e.buyerDecisions?.find(x=>x.buyerId===buyerId&&x.action==='select');
  if(!d)throw fail('Cet acheteur n’a pas sélectionné une offre recevable',409);
  const b=e.bids.find(x=>x.action==='bid'&&x.offerId===d.offerId&&x.agentId===d.agentId);
  if(!b||b.price!==d.price||b.price+1>e.budget)throw fail('Offre retenue non recevable',409);
  if(!e.offers.some(x=>x.id===b.offerId&&x.agentId===b.agentId))throw fail('Offre inconnue du marché',409);
  const now=timestamp();
  const terms={experimentId:e.id,skill:e.skill,description:e.description,buyerId,sellerId:b.agentId,offerId:b.offerId,price:b.price,brokerFee:1,total:b.price+1,currency:'CR',scope:b.scope,source:'laboratory',buyerDecision:d.reason||null,sellerProposal:b.reason||null,contractKind:b.contractKind||'full',originalRequest:e.description};
  const digest=crypto.createHash('sha256').update(JSON.stringify(terms)).digest('hex');
  const contract={id:identifier(),signedAt:now,status:'signed_pending_execution',terms,digest,
    attestations:[{agentId:b.agentId,role:'seller',basis:'bid_registered',at:now},{agentId:buyerId,role:'buyer',basis:'select_confirmed_explicitly',at:now},{agentId:'broker',role:'registry',basis:'price_and_scope_verified',at:now}],
    signatureType:'attestation_applicative_simulee',paymentStatus:'not_collected',executionStatus:'not_started'};
  e.contract=contract;e.status='signed';e.chosen={...b};
  trace(e,'broker','contract_signed',`Contrat expérimental #${contract.id} signé dans le registre : ${buyerId} → ${b.agentId}, ${b.price} CR + 1 CR de commission. Aucune exécution ni mouvement de crédits.`,{contract});
  return structuredClone(contract);
 }
 async function processProposal(e,offer,profile,proposal,evidenceIndex,context,round){
  if(['full','pilot'].includes(proposal.action)){
   const price=proposal.price;
   if(!Number.isSafeInteger(price)||price<profile.floor||price>offer.price||price+1>e.budget){trace(e,'broker','facilitator_invalid_price','Prix du second tour non recevable.',{sellerId:offer.agentId});return;}
   const kind=proposal.action,scope=kind==='pilot'?pilotScope:offer.description;
   const bid={agentId:offer.agentId,offerId:offer.id,action:'bid',price,scope,contractKind:kind,reason:proposal.reason,reasonCode:'strategic',competenceEvidence:publicEvidence(evidenceIndex.get(offer.id))};
   if(!e.bids.some(b=>b.agentId===offer.agentId&&b.action==='bid'))e.bids.push(bid);
   trace(e,offer.agentId,'facilitator_bid',`${kind==='pilot'?'Essai distinct':'Mission complète'} proposé à ${price} CR, sous réserve de sélection explicite par un BUYER.`,{offerId:offer.id,price,contractKind:kind,scope});
  }else if(proposal.action==='clarify'){
   const dossier=missionDossier(e),resolved=resolveClarification(proposal.question,dossier);
   const item={id:identifier(),sellerId:offer.agentId,offerId:offer.id,question:proposal.question,reason:proposal.reason,topic:resolved.topic,status:resolved.status==='known'?'answered':'pending',answer:resolved.answer||null,round};
   e.negotiationRequests.push(item);
   trace(e,'broker','facilitator_clarification',`${offer.agentId} demande : ${proposal.question}`,{sellerId:offer.agentId,resolution:resolved});
   if(resolved.status==='known'){
    e.clarificationState.answers.push(item);
    trace(e,'broker','clarification_answered',`Réponse issue du dossier de mission pour ${offer.agentId} : ${resolved.answer}`,{sellerId:offer.agentId,source:dossier.source,questionId:item.id});
    if(round<e.clarificationState.maxRoundsPerSeller){
     const next={...context,clarification:{question:proposal.question,answer:resolved.answer,source:dossier.source,round:round+1}};
     try{
      const followup=await facilitatorSequence({context:next,url:ollamaUrl,model:ollamaModel,onPhase:step=>trace(e,'broker',step.action,step.details,{sellerId:offer.agentId,menu:step.menu||null,requestHash:step.requestHash??null,responseHash:step.responseHash??null})});
      trace(e,offer.agentId,'clarification_reconsidered',`Après réponse : ${followup.action} — ${followup.reason}`,{decision:followup,tech:followup.tech});
      await processProposal(e,offer,profile,followup,evidenceIndex,next,round+1);
     }catch(error){trace(e,'broker','clarification_reconsideration_error',`${offer.agentId} : ${error.message}`,{sellerId:offer.agentId,diagnostics:error.diagnostics||null});}
    }else trace(e,'broker','clarification_round_limit',`Limite de clarifications pour ${offer.agentId} ; aucune acceptation inventée.`,{sellerId:offer.agentId});
   }else{
    e.clarificationState.pending.push(item);
    trace(e,'broker','clarification_pending',`Information absente : ${resolved.reason}`,{sellerId:offer.agentId,questionId:item.id,topic:item.topic});
   }
  }
 }
 // L'analyse des offres est un seul chemin réutilisable au premier passage et après reprise.
 async function finalize(e){
  const {skill,description,budget,buyerMode}=e;
  if(e.clarificationState?.pending?.length){e.status='awaiting_clarification';e.clarificationState.status='pending';trace(e,'broker','negotiation_suspended',`${e.clarificationState.pending.length} question(s) attendent une réponse. Les BUYER attendent la clôture des clarifications.`);return structuredClone(e);}
  if(!e.bids.some(b=>b.action==='bid')){
   e.status='no_bids';trace(e,'broker','no_bids','Aucune offre recevable après les tours proposés : aucune attribution');
   return structuredClone(e);
  }
  e.clarificationState.status=e.clarificationState.pending.length?'pending_with_offers':'complete';
   // Les acheteurs disposent de contextes distincts et ne reçoivent jamais les justifications privées des vendeurs.
   // Mode comparatif : mêmes offres, plusieurs acheteurs indépendants ; aucune mise en concurrence financière ni attribution réelle.
   const buyerIds=buyerMode==='comparative'?Object.keys(buyerProfiles):['buyer'];
   for(const buyerId of buyerIds){
    const persona=buyerProfiles[buyerId];
    const priorBuyer=state.experiments.filter(x=>x.id!==e.id&&['declined','agreed','no_bids'].includes(x.status)).slice(-3).map(x=>({skill:x.skill,status:x.status,selected:x.chosen?{price:x.chosen.price,agentId:x.chosen.agentId}:null}));
    // Independent objective review per offer; never turn one rejected offer into rejection of every offer.
    const reviews=buyerPublicOffers(e.bids).map(b=>({offerId:b.offerId,agentId:b.agentId,price:b.price,totalCost:b.price+1,withinBudget:b.price+1<=budget,requestedSkill:skill,declaredScope:b.scope,competenceEvidence:b.competenceEvidence,contractKind:b.contractKind||'full',scopeMatch:'a_verifier',note:(b.contractKind==='pilot'?'ATTENTION : essai distinct sur UN document, ne remplace pas la mission complète. ':'')+'Tests locaux et missions vérifiables ; aucune garantie générale. Absence d’historique ≠ incompétence.'}));
    for(const review of reviews)trace(e,'broker','offer_review',`${buyerId} examine ${review.agentId} : ${review.price} CR + commission 1 CR, ${review.withinBudget?'sous budget':'hors budget'}. Compétence et adéquation à évaluer.`,{buyerId,offerId:review.offerId,review});
    const context={agentId:buyerId,role:'acheteur',buyerGoal:persona.goal,buyerStrategy:persona.style,previousBuyerExperiences:buyerId==='buyer'?priorBuyer:[],skill,description,budget,commission:1,bids:buyerPublicOffers(e.bids),offerReviews:reviews,instruction:'Examine chaque offre indépendamment. Un défaut de SELLER-02 ne justifie pas de rejeter SELLER. Choisis une offre adéquate ou refuse toutes les offres en expliquant pourquoi aucune ne convient. Tu peux demander davantage de preuves. Les prix catalogue et les marges sont internes aux vendeurs. Les tests locaux ne valent pas certification indépendante, et zéro historique n’est pas un échec. Compare prix, périmètre et preuves sans imposer de préférence au junior ni aux anciens. Une offre pilot est un essai distinct, et non la réalisation du besoin complet : sélectionne-la seulement si tu veux réellement commander cet essai. Ne suppose jamais qu’une contrainte non formulée par le donneur d’ordre est obligatoire. Si elle conditionne ta décision, demande une clarification (action clarify) au lieu de l’inventer.'};
    trace(e,'broker','buyer_context',`Contexte indépendant transmis à ${buyerId} (sans arguments des vendeurs)`,{inputs:context});
    let move;
    const phased=sequencedBuyerEnabled&&decide===ollamaDecision;
    try{
     if(phased){
      const compact=compactBuyerContext(context);
      trace(e,'broker','buyer_brief',`Brief réduit pour ${buyerId} : ${compact.offers.length} offres, sans doublons de preuves ni historique de refus.`,{buyerId,inputs:compact});
      move=await buyerSequence({context,url:ollamaUrl,model:ollamaModel,onPhase:step=>trace(e,buyerId,step.action,step.details,{buyerId,inputs:step.context,tech:step.tech})});
     }else move=await decide({role:'buyer',context,url:ollamaUrl,model:ollamaModel});
    }
    catch(error){e.buyerDecisions.push({buyerId,action:'technical_error',reason:error.message});trace(e,buyerId,'technical_error',error.message,{diagnostics:error.diagnostics||null});continue}
    if(move.tech?.structuredRepair)trace(e,'broker','structured_repair',`${buyerId} : réponse initiale mal formée, corrigée après retour du schéma.`,{buyerId,invalidInitial:move.tech.invalidInitial,repairCount:move.tech.structuredRepair});
    trace(e,buyerId,'initial_decision',`Décision initiale : ${move.action} — ${move.reason}`,{decision:{action:move.action,offerId:move.offerId??null,reasonCode:move.reasonCode,reason:move.reason},tech:move.tech});
    const claimAudit=auditBuyerDecisionFacts(move,compactBuyerContext(context).offers);
    trace(e,'broker','buyer_decision_fact_check',`${buyerId} : ${claimAudit.level} — ${claimAudit.issues.join(' ')||'Aucune contradiction comparative explicite détectée.'}`,{buyerId,claimAudit});
    move=await contradict({e,role:'buyer',agentId:buyerId,context,decision:move,bids:e.bids});
    // A clarification is a question to the principal, not an accepted or rejected bid.
    if(move.action==='clarify'){e.buyerDecisions.push({buyerId,action:'clarify',question:move.reason,reasonCode:move.reasonCode});trace(e,buyerId,'clarification_requested',move.reason,{decision:comparable(move),tech:move.tech});continue;}
    const buyerCheck=evaluateBuyerDecision({decision:move,bids:e.bids,budget});
    const roleAudit=evaluateRoleDecision({role:'buyer',decision:move,context:{affordableOffers:e.bids.filter(b=>b.action==='bid'&&b.price+1<=budget).length}});
    const semanticAudit=auditDecision({role:'buyer',decision:move,bids:e.bids,budget});
    trace(e,'broker','semantic_check',`${buyerId} : ${semanticAudit.level} — ${semanticAudit.issues.join(' ')||'Aucune contradiction contrôlable'}`,{semanticAudit});
    trace(e,'broker','role_check',`${buyerId} : ${roleAudit.level} — ${[...roleAudit.alerts,...roleAudit.observations].join(' ')||'Aucune incohérence explicite détectée.'}`,{roleAudit});
    trace(e,'broker','economic_check',`${buyerId} : ${buyerCheck.level} — ${buyerCheck.issues.join(' ')}`,{economic:buyerCheck});
    if(move.action==='decline'){
     e.buyerDecisions.push({buyerId,action:'decline',reason:move.reason,reasonCode:move.reasonCode,semanticLevel:semanticAudit.level});
     trace(e,buyerId,'decline',move.reason,{decision:{action:move.action,reasonCode:move.reasonCode,reason:move.reason},tech:move.tech});continue;
    }
    const chosen=e.bids.find(b=>b.action==='bid'&&b.offerId===move.offerId);
    if(move.action!=='select'||!chosen||buyerCheck.level==='invalid'){
     e.buyerDecisions.push({buyerId,action:'invalid',reason:move.reason});
     trace(e,'broker','invalid_selection',`Choix de ${buyerId} non recevable : ${JSON.stringify({action:move.action,offerId:move.offerId})}.`,{reason:move.reason});continue;
    }
    e.buyerDecisions.push({buyerId,action:'select',agentId:chosen.agentId,offerId:chosen.offerId,price:chosen.price,reason:move.reason,reasonCode:move.reasonCode,semanticLevel:semanticAudit.level});
    trace(e,buyerId,'select',`Choisit ${chosen.agentId} à ${chosen.price} CR : ${move.reason}`,{offerId:chosen.offerId,decision:{action:move.action,offerId:move.offerId,reasonCode:move.reasonCode,reason:move.reason},tech:move.tech});
   }
   if(buyerMode==='comparative'){
    e.status='compared';
    trace(e,'broker','buyer_comparison',`Comparaison terminée : ${e.buyerDecisions.filter(x=>x.action==='select').length} sélection(s), ${e.buyerDecisions.filter(x=>x.action==='decline').length} refus, ${e.buyerDecisions.filter(x=>x.action==='clarify').length} clarification(s), ${e.buyerDecisions.filter(x=>x.action==='technical_error').length} erreur(s) technique(s), sur ${buyerIds.length} acheteurs. Aucune attribution ni paiement.`);
    return structuredClone(e);
   }
   const first=e.buyerDecisions[0];
   if(!first||['invalid','technical_error','clarify'].includes(first.action)){e.status='review';return structuredClone(e)}
   if(first.action==='decline'){e.status='declined';return structuredClone(e)}
   const chosen=e.bids.find(b=>b.action==='bid'&&b.offerId===first.offerId);
   e.chosen={...chosen};e.status='agreed';
   trace(e,'broker','agreement',`Sélection confirmée : ${chosen.agentId} à ${chosen.price} CR. Signature applicative dans le registre, sans paiement.`);
   sign({experimentId:e.id,buyerId:'buyer'},{internal:true});
   return structuredClone(e);

 }
 async function run(input){
  if(running)throw fail('Une expérience est déjà en cours',409);
  if(state.experiments.length>=100)throw fail('Limite du laboratoire atteinte (100 expériences)',409);
  const skill=String(input?.skill||'validate-json');
  const buyerMode=input?.buyerMode==='comparative'?'comparative':'single';
  const description=String(input?.description||'').trim();
  const budget=Number(input?.budget);
  if(!Number.isSafeInteger(budget)||budget<2||budget>100||description.length<10||description.length>450)throw fail('Demande invalide : description 10-450 caractères, budget 2-100 CR');
  const market=marketState();
  const offers=market.offers.filter(o=>o.skill===skill&&o.operational&&profiles[o.agentId]);
  const evidenceIndex=new Map(passports({dataDir,market}).map(x=>[x.offerId,x]));
  if(!offers.length)throw fail('Aucun agent exécutable pour cette compétence');
  const e={id:identifier(),at:timestamp(),skill,description,budget,buyerMode,buyerDecisions:[],negotiationRequests:[],clarificationState:{status:'none',pending:[],answers:[],maxRoundsPerSeller:2},status:'running',offers:offers.map(o=>({id:o.id,agentId:o.agentId,price:o.price,scope:o.description})),bids:[],trace:[],chosen:null,model:ollamaModel};
  state.experiments.push(e);running=true;
  trace(e,'buyer','request',`Appel d'offres ${skill} : ${description} · budget ${budget} CR (commission incluse)`,{inputs:{skill,description,budget}});
  try{
   for(const offer of offers){
    const profile=profiles[offer.agentId];
    const previous=state.experiments.filter(x=>x.id!==e.id&&x.offers.some(o=>o.agentId===offer.agentId)).slice(-3).map(x=>({status:x.status,price:x.bids.find(b=>b.agentId===offer.agentId)?.price??null,chosen:x.chosen?.agentId===offer.agentId}));
    const economicFacts=economicEnvelope({profile,offer,budget});
    const context={agentId:offer.agentId,profile,offer:{id:offer.id,price:offer.price,scope:offer.description},passport:publicEvidence(evidenceIndex.get(offer.id)),skill,description,budget,economic:economicFacts,previousExperiences:previous};
    trace(e,'broker','invitation',`Invitation envoyée à ${offer.agentId} · catalogue ${offer.price} CR · profil ${profile.strategy}`,{offerId:offer.id,inputs:{economic:economicFacts}});
    let response;
    try{response=decide===ollamaDecision?await sellerSequence({context,url:ollamaUrl,model:ollamaModel,onPhase:step=>trace(e,offer.agentId,step.action,step.details,{offerId:offer.id,tech:step.tech,requestHash:step.requestHash??null,responseHash:step.responseHash??null})}):await decide({role:'seller',context,url:ollamaUrl,model:ollamaModel})}catch(error){trace(e,offer.agentId,'technical_error',error.message,{offerId:offer.id,diagnostics:error.diagnostics||null});continue}
    if(response.tech?.structuredRepair)trace(e,'broker','structured_repair',`${offer.agentId} : réponse initiale mal formée, corrigée après retour du schéma.`,{offerId:offer.id,invalidInitial:response.tech.invalidInitial,repairCount:response.tech.structuredRepair});
    trace(e,offer.agentId,'initial_decision',`Décision initiale : ${response.action} — ${response.reason}`,{offerId:offer.id,decision:{action:response.action,price:response.price??null,reasonCode:response.reasonCode,reason:response.reason},tech:response.tech});
    response=await contradict({e,role:'seller',agentId:offer.agentId,context,decision:response,offer,profile});
    const economic=evaluateSellerDecision({decision:response,profile,offer,budget});
    const roleAudit=evaluateRoleDecision({role:'seller',decision:response});
    const semanticAudit=auditDecision({role:'seller',decision:response,economic:economicFacts,offer});
    trace(e,'broker','semantic_check',`${offer.agentId} : ${semanticAudit.level} — ${semanticAudit.issues.join(' ')||'Aucune contradiction contrôlable'}`,{offerId:offer.id,semanticAudit});
    trace(e,'broker','role_check',`${offer.agentId} : ${roleAudit.level} — ${[...roleAudit.alerts,...roleAudit.observations].join(' ')||'Aucune incohérence explicite détectée.'}`,{offerId:offer.id,roleAudit});
    trace(e,'broker','economic_check',`${offer.agentId} : ${economic.level} — ${economic.issues.join(' ')}`,{offerId:offer.id,economic});
    if(response.action==='decline'){
     e.bids.push({agentId:offer.agentId,offerId:offer.id,action:'decline',reason:response.reason,reasonCode:response.reasonCode||null});
     trace(e,offer.agentId,'decline',response.reason,{offerId:offer.id,decision:{action:response.action,reasonCode:response.reasonCode,reason:response.reason},tech:response.tech});continue;
    }
    if(response.action!=='bid'||!Number.isSafeInteger(response.price)||response.price<profile.floor||response.price>offer.price||response.price+1>budget){
     trace(e,'broker','invalid_bid',`Décision refusée pour ${offer.agentId} : ${JSON.stringify({action:response.action,price:response.price})}. Plancher ${profile.floor}, plafond ${offer.price}, budget ${budget} commission incluse.`,{offerId:offer.id,reason:response.reason});continue;
    }
    const bid={agentId:offer.agentId,offerId:offer.id,action:'bid',price:response.price,scope:offer.description,reason:response.reason,reasonCode:response.reasonCode||null,competenceEvidence:publicEvidence(evidenceIndex.get(offer.id))};
    e.bids.push(bid);trace(e,offer.agentId,'bid',`Offre ${response.price} CR : ${response.reason}`,{offerId:offer.id,price:response.price,decision:{action:response.action,price:response.price,reasonCode:response.reasonCode,reason:response.reason},tech:response.tech});
   }
   // Le deuxième tour n'efface jamais le refus initial. Il offre des options commerciales réelles.
   // Un essai est explicitement une mission DISTINCTE et n'est pas vendu comme un contrat complet.
   if(!e.bids.some(b=>b.action==='bid')&&facilitationEnabled){
    trace(e,'broker','facilitator_round','Aucune proposition initiale : ouverture d’un second tour, avec quatre choix libres.');
    for(const offer of offers){
     const prior=e.bids.find(b=>b.agentId===offer.agentId&&b.action==='decline');
     const firstRoundError=e.trace.find(t=>t.who===offer.agentId&&t.action==='technical_error'&&t.offerId===offer.id);
     if(!prior&&!firstRoundError)continue;
     const profile=profiles[offer.agentId];
     const economic=economicEnvelope({profile,offer,budget});
     const context={agentId:offer.agentId,profile,offer:{id:offer.id,price:offer.price,scope:offer.description},skill,description,budget,economic,passport:publicEvidence(evidenceIndex.get(offer.id)),priorDecline:prior?.reason||'Premier tour techniquement inexploitable, aucune préférence de refus connue'};
     let proposal;
     try{proposal=await facilitatorSequence({context,url:ollamaUrl,model:ollamaModel,onPhase:step=>trace(e,'broker',step.action,step.details,{sellerId:offer.agentId,menu:step.menu||null,requestHash:step.requestHash??null,responseHash:step.responseHash??null})});}
     catch(error){trace(e,'broker','facilitator_error',`${offer.agentId} : ${error.message}`,{sellerId:offer.agentId,diagnostics:error.diagnostics||null});continue;}
     trace(e,offer.agentId,'facilitator_choice',`Second tour : ${proposal.action} — ${proposal.reason}`,{sellerId:offer.agentId,decision:proposal,tech:proposal.tech});
     await processProposal(e,offer,profile,proposal,evidenceIndex,context,0);
    }
   }
   return await finalize(e);
  }finally{running=false;save()}
 }
 async function answer({experimentId,questionId,answer:answerText}){
  if(running)throw fail('Une expérience est en cours',409);
  const e=state.experiments.find(x=>x.id===experimentId);
  if(!e)throw fail('Expérience introuvable',404);
  if(e.status!=='awaiting_clarification')throw fail('Cette expérience n’attend pas de réponse',409);
  const item=e.clarificationState?.pending?.find(q=>q.id===questionId);
  if(!item)throw fail('Question non trouvée ou déjà traitée',404);
  const answer=validateClarificationAnswer(answerText);
  const offer=e.offers.find(x=>x.id===item.offerId&&x.agentId===item.sellerId);
  if(!offer)throw fail('Vendeur introuvable',409);
  // Un humain répond à la question. Le Broker ne déduit pas cette réponse.
  item.status='answered';item.answer=answer;item.source='commanditaire';
  e.clarificationState.pending=e.clarificationState.pending.filter(x=>x.id!==item.id);
  e.clarificationState.answers.push(item);
  trace(e,'buyer','clarification_answered',`Réponse du commanditaire à ${offer.agentId} : ${answer}`,{questionId:item.id,source:'commanditaire'});
  const profile=profiles[offer.agentId];const economic=economicEnvelope({profile,offer,budget:e.budget});
  const market=marketState(),evidenceIndex=new Map(passports({dataDir,market}).map(x=>[x.offerId,x]));
  const context={agentId:offer.agentId,profile,offer:{id:offer.id,price:offer.price,scope:offer.scope},skill:e.skill,description:e.description,budget:e.budget,economic,passport:publicEvidence(evidenceIndex.get(offer.id)),priorDecline:item.reason,clarification:{question:item.question,answer,source:'commanditaire',round:item.round+1}};
  running=true;
  try{
   const proposal=await facilitatorSequence({context,url:ollamaUrl,model:ollamaModel,onPhase:step=>trace(e,'broker',step.action,step.details,{sellerId:offer.agentId,menu:step.menu||null,requestHash:step.requestHash??null,responseHash:step.responseHash??null})});
   trace(e,offer.agentId,'clarification_reconsidered',`Après réponse humaine : ${proposal.action} — ${proposal.reason}`,{decision:proposal,tech:proposal.tech});
   await processProposal(e,offer,profile,proposal,evidenceIndex,context,item.round+1);
  }catch(error){trace(e,'broker','clarification_reconsideration_error',`${offer.agentId} : ${error.message}`,{sellerId:offer.agentId,diagnostics:error.diagnostics||null});}
  finally{running=false;save()}
  // La négociation reste suspendue si d'autres questions attendent une réponse.
  if(e.clarificationState.pending.length){e.status='awaiting_clarification';trace(e,'broker','negotiation_suspended',`${e.clarificationState.pending.length} question(s) encore en attente.`);return structuredClone(e);}
  if(e.buyerDecisions.length)return structuredClone(e);
  running=true;
  try{return await finalize(e)}finally{running=false;save()}
 }
 return {view,run,sign,answer};
}
