import test from 'node:test';
import assert from 'node:assert/strict';
import {negotiateSellerAlternative} from '../backend/market-facilitator.mjs';
import {sequencedSeller} from '../backend/seller-sequence.mjs';

const context={agentId:'seller-03',profile:{goal:'Débuter et obtenir des références',strategy:'junior'},offer:{id:'offer-json-junior',price:8,scope:'Valide client facture montant'},skill:'validate-json',description:'Contrôler les champs client, facture et montant',economic:{floor:5,catalogue:8,available:14,feasible:true,feasibleRange:[5,8]},passport:{tests:{passed:10,total:10}},priorDecline:'Périmètre non adapté'};
function response(value){return {ok:true,json:async()=>({done:true,done_reason:'stop',prompt_eval_count:120,eval_count:42,message:{content:JSON.stringify(value)}})};}

test('Le second tour corrige un prix invalide en transmettant des informations réellement nouvelles',async()=>{
 const requests=[],phases=[];
 const fetchImpl=async(_url,opt)=>{
  const req=JSON.parse(opt.body);requests.push(req);
  return response(requests.length===1?{action:'pilot',price:14,reason:'Essai',question:null}:{action:'pilot',price:6,reason:'Essai sous les bornes autorisées',question:null});
 };
 const result=await negotiateSellerAlternative({context,url:'http://localhost:11434',model:'test',fetchImpl,onPhase:p=>phases.push(p)});
 assert.equal(result.action,'pilot');assert.equal(result.price,6);
 assert.equal(requests.length,2);assert.notEqual(requests[0].messages[1].content,requests[1].messages[1].content);
 const repair=JSON.parse(requests[1].messages[1].content);
 assert.equal(repair.correction.problem,'Prix négocié hors bornes');assert.equal(repair.correction.previousRaw,JSON.stringify({action:'pilot',price:14,reason:'Essai',question:null}));
 assert.deepEqual(repair.correction.allowedPriceRange,[5,8]);
 const calls=phases.filter(p=>p.action==='facilitator_inference');assert.equal(calls.length,2);assert.notEqual(calls[0].requestHash,calls[1].requestHash);assert.notEqual(calls[0].responseHash,calls[1].responseHash);
 assert.equal(result.tech.usageCalls.length,2);
});

test('Le second tour s’arrête si une proposition incorrecte est reproduite à l’identique',async()=>{
 let calls=0;const phases=[];
 await assert.rejects(negotiateSellerAlternative({context,url:'http://localhost:11434',model:'test',onPhase:p=>phases.push(p),fetchImpl:async()=>{calls++;return response({action:'pilot',price:14,reason:'Hors plafond',question:null});}}),/Négociation alternative indisponible/);
 assert.equal(calls,2);assert.ok(phases.some(p=>p.action==='facilitator_retry'&&p.repeated));
});

test('L’intention vendeur ne boucle plus trois fois sur une réponse invalide inchangée',async()=>{
 let calls=0;const phases=[];
 await assert.rejects(sequencedSeller({context,url:'http://localhost:11434',model:'test',onPhase:p=>phases.push(p),fetchImpl:async()=>{calls++;return response({intent:'decline',reasonCode:'scope',reason:'Une vérification exhaustive de tous les champs est obligatoire.'});}}),/réponse invalide répétée/);
 assert.equal(calls,2);assert.ok(phases.some(p=>p.action==='seller_intent_retry'&&p.repeated));
});
