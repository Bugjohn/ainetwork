import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {makeMarketplace} from '../backend/market.mjs';
import {makeLaboratory,ollamaDecision} from '../backend/lab.mjs';
const oldMarket=market=>()=>({...market.publicState(),offers:market.publicState().offers.filter(o=>o.agentId!=='seller-03')});
import {makeTrust} from '../backend/trust.mjs';

function makeSandbox(decide){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-v06-'));
 const events=[];const record=e=>events.push(e);
 const market=makeMarketplace({dataDir:dir,record,updateAgent:()=>{},analyse:async()=>({status:'complete',text:'ok'})});
 const lab=makeLaboratory({dataDir:dir,record,marketState:oldMarket(market),decide});
 return {dir,market,lab,events,record};
}
test('migration additive catalogue sans altérer soldes et séquestres',()=>{
 const s=makeSandbox();const state=s.market.publicState();
 assert.equal(state.accounts.buyer,100);
 assert.equal(state.offers.filter(o=>o.skill==='validate-json').length,3);
 assert.equal(state.offers.find(o=>o.id==='offer-code-preview').operational,false);
 const job=s.market.publishJob({title:'Test JSON concurrentiel',skill:'validate-json',budget:15,payload:{client:'A',facture:3,montant:-10}});
 const contract=s.market.bidJob({jobId:job.id,offerId:'offer-json-rival'});
 assert.equal(contract.sellerId,'seller-02');
 assert.equal(s.market.publicState().accounts.buyer,90);
 assert.equal(s.market.publicState().accounts.broker,1);
 const after=makeMarketplace({dataDir:s.dir,record:s.record,updateAgent:()=>{}}).publicState();
 assert.equal(after.offers.length,state.offers.length);assert.equal(after.accounts.buyer,90);
});
test('deux offres LLM autonomes et sélection par BUYER : accord sans argent',async()=>{
 const decide=async({role,context})=>role==='buyer'?{action:'select',offerId:'offer-json-rival',reason:'Le concurrent est moins cher avec un périmètre strict'}:{action:'bid',price:context.agentId==='seller'?9:7,reason:`Je propose ce tarif selon ma stratégie ${context.profile.strategy}`};
 const s=makeSandbox(decide);
 const e=await s.lab.run({skill:'validate-json',budget:15,description:'Vérification de documents simples avec anomalies de schéma'});
 assert.equal(e.status,'signed');assert.equal(e.bids.length,2);assert.equal(e.chosen.price,7);assert.equal(e.chosen.agentId,'seller-02');
 assert.equal(s.market.publicState().accounts.buyer,100);assert.equal(s.market.publicState().ledger.length,0);
 assert.ok(e.trace.some(x=>x.action==='select'));
 const copy=makeLaboratory({dataDir:s.dir,record:s.record,marketState:oldMarket(s.market),decide});
 assert.equal(copy.view().experiments.length,1);
});
test('aucun prix hors limites accepté, refus documenté',async()=>{
 const decide=async({role,context})=>role==='buyer'?{action:'decline',reason:'Je ne sélectionne pas ces offres'}:context.agentId==='seller'?{action:'bid',price:2,reason:'Je descends trop bas'}:{action:'bid',price:7,reason:'Mon plancher est respecté'};
 const s=makeSandbox(decide);const e=await s.lab.run({skill:'validate-json',budget:10,description:'Mission simple de validation JSON'});
 assert.equal(e.status,'declined');assert.equal(e.bids.length,1);assert.ok(e.trace.some(t=>t.action==='invalid_bid'));
});
test('sélection d’offre inconnue passe en revue sans attribution',async()=>{
 const decide=async({role,context})=>role==='buyer'?{action:'select',offerId:'inconnu',reason:'Choix non autorisé'}:{action:'bid',price:context.profile.floor,reason:'Offre sous budget'};
 const s=makeSandbox(decide);const e=await s.lab.run({skill:'validate-json',budget:15,description:'Vérification de trois champs de facture'});
 assert.equal(e.status,'review');assert.equal(e.chosen,null);
});
test('certification indépendante des deux vendeurs JSON et du spécialiste',()=>{
 const s=makeSandbox();const trust=makeTrust({dataDir:s.dir,record:s.record,marketState:s.market.publicState});
 const r=trust.certify({skill:'validate-json',agentId:'seller-02'});
 assert.equal(r.total,6);assert.ok(r.results[0].input);assert.equal(r.agentId,'seller-02');
 const a=trust.certify({skill:'data-quality',agentId:'data-01'});
 assert.equal(a.total,4);assert.equal(a.passed,4);
 const i=trust.certify({skill:'validate-invoice',agentId:'invoice-01'});
 assert.equal(i.total,8);assert.equal(i.passed,8);
});
test('validateur facture du marché réellement exécuté (pas juste une offre)',async()=>{
 const s=makeSandbox();const payload={facture:{numero:'F-1',date_emission:'2026-11-08',date_echeance:'2026-12-08'},vendeur:{raison_sociale:'A'},client:{raison_sociale:'B'},lignes:[{quantite:2,prix_unitaire_ht:10,taux_tva:20,montant_ht:20,montant_tva:4}],totaux:{total_ht:20,total_tva:4,total_ttc:24}};
 const job=s.market.publishJob({title:'Facture simple exécutable',skill:'validate-invoice',budget:25,payload});
 const contract=s.market.bidJob({jobId:job.id,offerId:'offer-invoice'});
 const result=await s.market.execute({contractId:contract.id});
 assert.equal(result.status,'completed');assert.equal(result.result.ok,true);
 assert.equal(s.market.publicState().accounts['invoice-01'],18);
});

test('trois acheteurs comparés sans attribution ni mouvement de crédits',async()=>{
 const seen=[];
 const decide=async({role,context})=>{if(role==='seller')return {action:'bid',price:context.profile.floor,reason:'Offre faisable'};
   seen.push(context);return context.agentId==='buyer-02'?{action:'select',offerId:'offer-json',reasonCode:'strategic',reason:'Je privilégie la disponibilité'}:{action:'decline',reasonCode:'evidence',reason:'Je souhaite davantage de preuves'};};
 const s=makeSandbox(decide);
 const e=await s.lab.run({skill:'validate-json',budget:15,buyerMode:'comparative',description:'Contrôler les trois champs du document JSON'});
 assert.equal(e.status,'compared');assert.equal(e.buyerDecisions.length,3);assert.equal(e.buyerDecisions.filter(x=>x.action==='select').length,1);
 assert.deepEqual(seen.map(x=>x.agentId),['buyer','buyer-02','buyer-03']);
 assert.ok(seen.every(x=>x.bids.every(b=>!('reason' in b))));
 assert.equal(s.market.publicState().accounts.buyer,100);assert.equal(s.market.publicState().ledger.length,0);
 const reloaded=makeLaboratory({dataDir:s.dir,record:s.record,marketState:oldMarket(s.market),decide});
 assert.equal(reloaded.view().experiments.at(-1).buyerDecisions.length,3);
});

test('objection : prix 9 appartient à [6,9], SELLER-02 peut réviser et proposer 9',async()=>{
 const calls=[];
 const decide=async({role,context})=>{
  if(role==='buyer')return {action:'select',offerId:'offer-json-rival',reasonCode:'price',reason:'Cette offre à 9 CR respecte mon budget.'};
  if(context.agentId==='seller')return {action:'bid',price:10,reasonCode:'strategic',reason:'Prix de catalogue à 10 CR.'};
  calls.push(context);
  return context.objection
   ? {action:'bid',price:9,reasonCode:'strategic',reason:'Après vérification, 9 est une borne incluse et je propose 9 CR.'}
   : {action:'decline',reasonCode:'scope',reason:'Je refuse car 9 CR est hors de la plage de 6 à 9 CR.'};
 };
 const s=makeSandbox(decide);
 const e=await s.lab.run({skill:'validate-json',budget:15,description:'Valider client facture et montant dans JSON'});
 assert.equal(e.status,'signed');assert.equal(e.chosen.agentId,'seller-02');assert.equal(e.chosen.price,9);
 assert.equal(calls.length,2);assert.ok(calls[1].objection.facts.validPriceRange.includes(9));
 assert.ok(e.trace.some(t=>t.action==='objection'&&t.offerId==='offer-json-rival'));
 assert.ok(e.trace.some(t=>t.action==='revision'&&t.who==='seller-02'));
 assert.equal(s.market.publicState().accounts.buyer,100);
});

test('objection : BUYER peut réviser un faux dépassement de budget sans obligation d’achat',async()=>{
 let challenges=0;
 const decide=async({role,context})=>{
  if(role==='seller')return context.agentId==='seller' ? {action:'bid',price:10,reasonCode:'strategic',reason:'Prix catalogue maintenu.'}:{action:'decline',reasonCode:'strategic',reason:'Je préfère réserver ma capacité.'};
  if(context.objection){challenges++;return {action:'decline',reasonCode:'evidence',reason:'Le prix est abordable, mais je souhaite des preuves de certification.'};}
  return {action:'decline',reasonCode:'price',reason:'Le prix de 10 CR dépasse mon budget de 15 CR.'};
 };
 const s=makeSandbox(decide);
 const e=await s.lab.run({skill:'validate-json',budget:15,description:'Valider client facture et montant dans JSON'});
 assert.equal(e.status,'declined');assert.equal(challenges,1);
 assert.equal(e.buyerDecisions[0].reasonCode,'evidence');
 assert.ok(e.trace.some(t=>t.action==='objection'&&t.objection.facts.availableBudget===14));
 assert.equal(s.market.publicState().ledger.length,0);
});

test('objection : une décision libre et cohérente ne déclenche aucune révision',async()=>{
 let retry=0;
 const decide=async({role,context})=>{
  if(context.objection)retry++;
  if(role==='buyer')return {action:'decline',reasonCode:'evidence',reason:'Preuves techniques insuffisantes à ce stade.'};
  return {action:'bid',price:context.profile.floor,reasonCode:'strategic',reason:'Je propose mon tarif minimal.'};
 };
 const s=makeSandbox(decide);const e=await s.lab.run({skill:'validate-json',budget:15,description:'Valider client facture et montant dans JSON'});
 assert.equal(e.status,'declined');assert.equal(retry,0);assert.ok(!e.trace.some(t=>t.action==='objection'));
});

// Tests d'intégration du vrai assembleur de messages Ollama (serveur local simulé).
test('révision envoyée comme conversation assistant → objection Broker, avec traçabilité',async()=>{
 const http=await import('node:http');
 const seen=[];
 const service=http.createServer(async(req,res)=>{
  let data='';for await(const part of req)data+=part;
  const payload=JSON.parse(data);seen.push(payload);
  const userText=payload.messages.at(-1).content;
  const isRevision=payload.messages.length===4;
  let result;
  if(userText.includes('"agentId":"seller-02"') || (isRevision && userText.includes('"catalogue":9'))){
   result=isRevision
    ? {action:'bid',price:9,reasonCode:'strategic',reason:'Je corrige mon erreur : 9 est dans [6,9].'}
    : {action:'decline',price:null,reasonCode:'scope',reason:'9 CR est hors de la plage de 6 à 9 CR.'};
  }else if(userText.includes('"agentId":"seller"')){
   result={action:'bid',price:10,reasonCode:'strategic',reason:'Offre à 10 CR.'};
  }else if(isRevision){result={action:'decline',offerId:'offer-json',reasonCode:'evidence',reason:'Le prix est abordable, mais les preuves manquent.'};}
  else{result={action:'decline',offerId:'offer-json',reasonCode:'price',reason:'10 CR dépasse mon budget de 15 CR.'};}
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({done:true,done_reason:'stop',eval_count:27,message:{content:JSON.stringify(result)}}));
 });
 await new Promise(resolve=>service.listen(0,'127.0.0.1',resolve));
 try{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-convo-'));
  const record=()=>{};
  const market=makeMarketplace({dataDir:dir,record,updateAgent:()=>{},analyse:async()=>({})});
  const lab=makeLaboratory({dataDir:dir,record,marketState:oldMarket(market),ollamaUrl:`http://127.0.0.1:${service.address().port}`,sellerSequence:({context,url,model})=>ollamaDecision({role:'seller',context,url,model})});
  const experiment=await lab.run({skill:'validate-json',budget:15,description:'Contrôler un document JSON client facture montant'});
  const revisionCall=seen.find(x=>x.messages.length===4);
  assert.ok(revisionCall,'doit exister un appel à 4 messages');
  assert.equal(revisionCall.messages[2].role,'assistant');
  assert.equal(revisionCall.messages[3].role,'user');
  assert.ok(revisionCall.messages[3].content.includes('contradiction'));
  assert.ok(experiment.trace.some(t=>t.action==='revision'&&t.tech?.messageCount===4&&t.tech.requestId));
  assert.ok(experiment.trace.some(t=>t.action==='revision_check'&&typeof t.changed==='boolean'));
 }finally{await new Promise(resolve=>service.close(resolve));}
});

test('réponse révisée identique : arrêt sans troisième appel inutile',async()=>{
 const counter=new Map();
 const decide=async({role,context,repairAttempt=0})=>{
  if(role==='seller'&&context.agentId==='seller')return {action:'bid',price:10,reasonCode:'strategic',reason:'Prix ferme 10 CR.'};
  if(role==='seller'){
   const n=counter.get('seller-02')||0;counter.set('seller-02',n+1);
   return {action:'decline',reasonCode:'scope',reason:'9 CR est hors de [6,9].',tech:{requestId:`attempt-${n}-${repairAttempt}`}};
  }
  return {action:'decline',reasonCode:'evidence',reason:'Je veux des preuves indépendantes.'};
 };
 const s=makeSandbox(decide);
 const experiment=await s.lab.run({skill:'validate-json',budget:15,description:'Contrôler un document JSON client facture montant'});
 assert.equal(counter.get('seller-02'),2,'une décision initiale et une seule objection');
 assert.ok(experiment.trace.some(t=>t.action==='repetition_stopped'&&t.who==='broker'&&t.additionalOllamaCallsAvoided===1));
 assert.ok(!experiment.trace.some(t=>t.action==='revision_retry'&&t.who==='seller-02'));
 assert.ok(experiment.trace.some(t=>t.action==='unresolved_objection'));
 assert.equal(experiment.bids.find(b=>b.agentId==='seller-02').action,'decline');
});

test('chaque BUYER reçoit une revue indépendante de chaque offre avant de décider',async()=>{
 const contexts=[];
 const decide=async({role,context})=>{
  if(role==='seller')return {action:'bid',price:context.profile.floor,reasonCode:'strategic',reason:'Prix autorisé'};
  contexts.push(context);
  return {action:'select',offerId:'offer-json',reasonCode:'quality',reason:'Je retiens ce périmètre moins restrictif.'};
 };
 const s=makeSandbox(decide);
 const e=await s.lab.run({skill:'validate-json',budget:15,buyerMode:'comparative',description:'Contrôler les trois champs client facture montant'});
 assert.equal(e.status,'compared');
 assert.equal(e.trace.filter(x=>x.action==='offer_review').length,6);
 assert.equal(contexts.length,3);
 assert.ok(contexts.every(c=>c.offerReviews.length===2));
 assert.ok(contexts.every(c=>c.offerReviews.every(r=>r.withinBudget)));
 assert.ok(contexts.every(c=>c.offerReviews.every(r=>r.competenceEvidence.certification==='non_testé')));
 assert.equal(e.buyerDecisions.filter(x=>x.action==='select').length,3);
});

test('réparation d’un reasonCode BUYER invalide via deuxième appel réel au faux Ollama',async()=>{
 const http=await import('node:http');
 let repairSeen=false, counter=0;
 const server=http.createServer(async(req,res)=>{
  let raw='';for await(const part of req)raw+=part;
  const call=JSON.parse(raw);
  const first=call.messages[1].content;
  const repairing=first.includes('allowedReasonCodes');
  const buyer=first.includes('"role":"acheteur"')||repairing;
  if(repairing)repairSeen=true;
  const result=buyer ? (repairing
    ? {action:'select',offerId:'offer-json',reasonCode:'strategic',reason:'Je choisis le service généraliste à 10 CR.'}
    : {action:'select',offerId:'offer-json',reasonCode:'motive-inconnu',reason:'Je veux le service généraliste.'})
    : {action:'bid',price:first.includes('"agentId":"seller-02"')?9:10,reasonCode:'strategic',reason:'Je dépose une offre.'};
  counter++;
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({done:true,done_reason:'stop',prompt_eval_count:120,eval_count:33,message:{content:JSON.stringify(result)}}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-repair-'));
  const record=()=>{};
  const market=makeMarketplace({dataDir:dir,record,updateAgent:()=>{},analyse:async()=>({})});
  const lab=makeLaboratory({dataDir:dir,record,marketState:oldMarket(market),ollamaUrl:`http://127.0.0.1:${server.address().port}`,sequencedBuyerEnabled:false,sellerSequence:({context,url,model})=>ollamaDecision({role:'seller',context,url,model})});
  const e=await lab.run({skill:'validate-json',budget:15,description:'Contrôler les trois champs client facture montant'});
  assert.equal(e.status,'signed');assert.equal(e.chosen.agentId,'seller');
  assert.ok(repairSeen);assert.equal(counter,4);
  const metering=lab.view().experiments.at(-1).tokenUsage;
  assert.deepEqual([metering.calls,metering.inputTokens,metering.outputTokens,metering.totalTokens],[4,480,132,612]);
  assert.equal(metering.byAgent.buyer.calls,2);
  const fix=e.trace.find(x=>x.action==='structured_repair');
  assert.ok(fix);assert.equal(fix.invalidInitial.error,'Motif structuré invalide pour buyer : motive-inconnu');
  assert.ok(fix.invalidInitial.rawResponse.includes('motive-inconnu'));
  assert.equal(e.trace.find(x=>x.action==='initial_decision'&&x.who==='buyer').tech.structuredRepair,1);
  assert.equal(market.publicState().accounts.buyer,100);
 }finally{await new Promise(resolve=>server.close(resolve));}
});

test('BUYER peut demander une clarification sans inventer de contrainte ou attribuer un contrat',async()=>{
 const s=makeSandbox(async({role,context})=>role==='seller'
  ?{action:'bid',price:context.profile.floor,reasonCode:'strategic',reason:'Offre autorisée.'}
  :{action:'clarify',offerId:null,reasonCode:'scope',reason:'Les montants négatifs sont-ils autorisés ?'});
 const e=await s.lab.run({skill:'validate-json',budget:15,buyerMode:'comparative',description:'Contrôler les types des trois champs client facture montant'});
 assert.equal(e.status,'compared');assert.equal(e.buyerDecisions.length,3);
 assert.ok(e.buyerDecisions.every(d=>d.action==='clarify'));
 assert.equal(e.chosen,null);
 assert.equal(e.trace.filter(x=>x.action==='clarification_requested').length,3);
});
