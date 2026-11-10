import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {facilitatorMenu, validateFacilitatorReply,negotiateSellerAlternative,pilotScope} from '../backend/market-facilitator.mjs';
import {makeMarketplace} from '../backend/market.mjs';
import {makeLaboratory} from '../backend/lab.mjs';
const envelope={floor:5,catalogue:8,available:14,feasible:true,feasibleRange:[5,8]};
const menu=facilitatorMenu({skill:'validate-json',description:'Contrôler trois champs',economic:envelope,evidence:{tests:{passed:10,total:10}}});
const request={skill:'validate-json',budget:15,description:'Contrôler un JSON client facture montant',buyerMode:'comparative'};
function scenario(facilitatorReply, buyerChoice='select'){
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-v077-'));
 const record=()=>{};const market=makeMarketplace({dataDir,record,updateAgent:()=>{},analyse:async()=>({status:'complete'})});
 const decide=async({role})=>role==='seller'?{action:'decline',price:null,reasonCode:'capacity',reason:'Je préfère ne pas participer au premier tour'}:{action:buyerChoice,offerId:buyerChoice==='select'?'offer-json-junior':null,reasonCode:'strategic',reason:'Je choisis librement ce périmètre'};
 const lab=makeLaboratory({dataDir,record,marketState:market.publicState,decide,facilitationEnabled:true,facilitatorSequence:async({context})=>{
  if(context.agentId!=='seller-03')return {action:'decline',price:null,reason:'Je ne souhaite pas participer'};
  return facilitatorReply;
 }});
 return {lab,dataDir,market,record,decide};
}
test('Menu distingue mission complète et essai limité, avec preuves non gonflées',()=>{
 assert.equal(menu.evidence.passed,10);assert.equal(menu.choices.length,4);
 assert.match(menu.choices.find(x=>x.kind==='pilot').scope,/UN document/);
 assert.match(pilotScope,/Ne remplace pas la mission complète/);
});
test('Le vendeur peut refuser une négociation après le premier refus',()=>{
 assert.equal(validateFacilitatorReply({action:'decline',price:null,reason:'Risque commercial',question:null},menu).action,'decline');
});
test('Prix hors bornes refusé et question de clarification exigée',()=>{
 assert.throws(()=>validateFacilitatorReply({action:'pilot',price:4,reason:'Essai',question:null},menu),/hors bornes/);
 assert.throws(()=>validateFacilitatorReply({action:'clarify',price:null,reason:'Besoin imprécis',question:null},menu),/question concrète/);
});
test('Une alternative pilot exige acceptation BUYER et conserve le vrai périmètre contractuel',async()=>{
 const f=scenario({action:'pilot',price:5,reason:'Je propose un essai payé sur un JSON'});
 const e=await f.lab.run(request);
 assert.equal(e.status,'compared');
 const b=e.bids.find(x=>x.agentId==='seller-03'&&x.action==='bid');
 assert.equal(b.contractKind,'pilot');assert.match(b.scope,/UN document/);
 const signed=f.lab.sign({experimentId:e.id,buyerId:'buyer'});
 assert.equal(signed.terms.contractKind,'pilot');assert.equal(signed.terms.total,6);
 assert.equal(signed.terms.originalRequest,request.description);
 assert.match(signed.terms.scope,/Ne remplace pas la mission complète/);
 assert.equal(f.market.publicState().ledger.length,0);
});
test('Une alternative full peut recevoir une signature distincte',async()=>{
 const f=scenario({action:'full',price:7,reason:'Je peux traiter les trois champs'});
 const e=await f.lab.run(request);
 assert.equal(e.bids.find(x=>x.contractKind==='full').price,7);
 assert.equal(f.lab.sign({experimentId:e.id,buyerId:'buyer'}).terms.contractKind,'full');
});
test('Une demande de clarification n’est pas automatiquement convertie en offre ou signature',async()=>{
 const f=scenario({action:'clarify',price:null,reason:'Périmètre à confirmer',question:'Les montants négatifs sont-ils autorisés ?'});
 const e=await f.lab.run(request);
 assert.equal(e.status,'no_bids');assert.equal(e.negotiationRequests.length,3);assert.ok(e.negotiationRequests.every(x=>x.status==='answered')); 
 assert.equal(e.bids.filter(x=>x.action==='bid').length,0);
 assert.throws(()=>f.lab.sign({experimentId:e.id,buyerId:'buyer'}),/ne permet pas une signature/);
});
test('La négociation directe sauvegarde les tokens et conserve le choix libre',async()=>{
 const context={agentId:'seller-03',profile:{strategy:'junior'},description:request.description,skill:request.skill,economic:envelope,passport:{tests:{passed:10,total:10}},priorDecline:'Risque personnel'};
 let n=0;
 const result=await negotiateSellerAlternative({context,url:'http://127.0.0.1:11434',model:'test',fetchImpl:async()=>{n++;return {ok:true,json:async()=>({done:true,done_reason:'stop',prompt_eval_count:111,eval_count:32,message:{content:JSON.stringify({action:'pilot',price:6,reason:'Premier essai rémunéré',question:null})}})};}});
 assert.equal(result.action,'pilot');assert.equal(result.price,6);assert.equal(result.tech.usageCalls.length,1);assert.equal(n,1);
});
test('Même après une erreur technique initiale, le junior conserve son accès au second tour',async()=>{
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-v077-error-'));
 const record=()=>{};const market=makeMarketplace({dataDir,record,updateAgent:()=>{},analyse:async()=>({status:'complete'})});
 const decide=async({role,context})=>{
  if(role==='seller'&&context.agentId==='seller-03')throw Error('Ollama JSON défectueux');
  if(role==='seller')return {action:'decline',reasonCode:'strategic',reason:'Je décline pour cette fois'};
  return {action:'select',offerId:'offer-json-junior',reasonCode:'strategic',reason:'Je commande un essai limité'};
 };
 const lab=makeLaboratory({dataDir,record,marketState:market.publicState,decide,facilitationEnabled:true,facilitatorSequence:async({context})=>context.agentId==='seller-03'?{action:'pilot',price:6,reason:'Je préfère un essai'}:{action:'decline',price:null,reason:'Non merci'}});
 const e=await lab.run(request);
 assert.equal(e.status,'compared');
 assert.ok(e.trace.some(t=>t.who==='seller-03'&&t.action==='technical_error'));
 assert.equal(e.bids.find(b=>b.agentId==='seller-03'&&b.action==='bid').contractKind,'pilot');
});
