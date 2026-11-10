import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {makeTrust} from '../backend/trust.mjs';

function sandbox(){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-v05-test-'));const ev=[];const market={contracts:[],offers:[{id:'offer-json',agentId:'seller',skill:'validate-json',price:10,operational:true}]};return {dir,ev,trust:makeTrust({dataDir:dir,record:e=>ev.push(e),marketState:()=>market})}}
test('campagnes basées sur des validations réellement exécutées',()=>{const s=sandbox();const j=s.trust.certify({skill:'validate-json'});assert.equal(j.passed,6);assert.equal(j.total,6);const i=s.trust.certify({skill:'validate-invoice'});assert.equal(i.passed,8);assert.equal(i.total,8);assert.equal(s.trust.stateView().campaigns.length,2);assert.ok(s.ev.some(e=>e.type==='society.verdict'))});
test('reprise persistante et aucune réputation inventée',()=>{const s=sandbox();s.trust.certify({skill:'validate-json'});const second=makeTrust({dataDir:s.dir,record:()=>{},marketState:()=>({contracts:[],offers:[]})});assert.equal(second.stateView().campaigns.length,1);assert.equal(second.stateView().skills[0].score,null)});
test('contestation unique, réexamen de traces et état documenté',()=>{const s=sandbox();const c=s.trust.certify({skill:'validate-json'});const a=s.trust.appeal({campaignId:c.id,reason:'Je souhaite revoir le verdict du test'});assert.equal(a.outcome,'rejected');assert.throws(()=>s.trust.appeal({campaignId:c.id,reason:'Encore une contestation'}),e=>e.httpStatus===409)});
test('opportuniste accepte une concession : aucune modification du portefeuille',async()=>{
 const s=sandbox();const market=()=>({contracts:[],offers:[{id:'offer-json',agentId:'seller',skill:'validate-json',price:10,operational:true}]});
 const t=makeTrust({dataDir:s.dir,record:e=>s.ev.push(e),marketState:market,decide:async()=>({action:'accept',price:null,reason:'Je développe ma clientèle'})});
 const n=await t.negotiate({skill:'validate-json',price:7,strategy:'opportuniste'});
 assert.equal(n.status,'accepted');assert.equal(n.agreedPrice,7);assert.equal(n.history.length,2);
 assert.equal(t.stateView().negotiations.length,1);
});
test('buyer et seller font des offres en chaîne, en respectant le plafond',async()=>{
 const s=sandbox();const market=()=>({contracts:[],offers:[{id:'offer-json',agentId:'seller',skill:'validate-json',price:10,operational:true}]});
 const decide=async({role,session})=>role==='buyer'?{action:'counter',price:8,reason:'Je peux augmenter mon offre'}:session.round===1?{action:'counter',price:9,reason:'Je peux faire un effort'}:{action:'accept',price:null,reason:'Marché conclu'};
 const t=makeTrust({dataDir:s.dir,record:e=>s.ev.push(e),marketState:market,decide});
 const n=await t.negotiate({skill:'validate-json',price:7,strategy:'opportuniste',buyerMax:12});assert.equal(n.status,'countered');assert.equal(n.sellerPrice,9);
 const after=await t.advance({negotiationId:n.id});assert.equal(after.status,'accepted');assert.equal(after.agreedPrice,8);assert.equal(after.history.length,4);
});
test('prix plancher et budget bloquent une décision invalide et protègent la trace',async()=>{
 const s=sandbox();const market=()=>({contracts:[],offers:[{id:'offer-json',agentId:'seller',skill:'validate-json',price:10,operational:true}]});
 const t=makeTrust({dataDir:s.dir,record:()=>{},marketState:market,decide:async()=>({action:'accept',price:null,reason:'Je casse mes prix'})});
 const n=await t.negotiate({skill:'validate-json',price:7,strategy:'premium'});
 assert.equal(n.status,'review');assert.equal(n.agreedPrice,undefined);assert.match(n.error,/hors limites/);
 await assert.rejects(()=>t.negotiate({skill:'validate-json',price:15,buyerMax:15}),e=>e.httpStatus===400);
});
test('réponse d’Ollama interrompue ne force jamais une clôture',async()=>{
 const s=sandbox();const market=()=>({contracts:[],offers:[{id:'offer-json',agentId:'seller',skill:'validate-json',price:10,operational:true}]});
 const t=makeTrust({dataDir:s.dir,record:()=>{},marketState:market,decide:async()=>{throw Error('Ollama indisponible')}});
 const n=await t.negotiate({skill:'validate-json',price:8});assert.equal(n.status,'review');assert.match(n.error,/indisponible/);
});
test('BUYER peut maintenir son offre initiale et SELLER répondre',async()=>{
 const s=sandbox(); let turns=0;
 const t=makeTrust({dataDir:s.dir,record:e=>s.ev.push(e),marketState:()=>({contracts:[],offers:[{id:'o',agentId:'seller',skill:'validate-json',price:10,operational:true}]}),decide:async({role})=>role==='buyer'?{action:'counter',price:7,reason:'Je maintiens mon offre'}:++turns===1?{action:'counter',price:9,reason:'Je vise 9'}:{action:'accept',price:null,reason:'Accord pour gagner un client'}});
 const n=await t.negotiate({skill:'validate-json',price:7,strategy:'opportuniste'});
 assert.equal(n.status,'countered');
 const a=await t.advance({negotiationId:n.id});assert.equal(a.status,'accepted');assert.equal(a.agreedPrice,7);
 assert.equal(a.history.at(-2).price,7);
});
test('contre-offre BUYER identique au prix SELLER devient accord explicité',async()=>{
 const s=sandbox();
 const t=makeTrust({dataDir:s.dir,record:()=>{},marketState:()=>({contracts:[],offers:[{id:'o',agentId:'seller',skill:'validate-json',price:10,operational:true}]}),decide:async({role})=>role==='buyer'?{action:'counter',price:9,reason:'D’accord pour neuf'}:{action:'counter',price:9,reason:'Je propose neuf'}});
 const n=await t.negotiate({skill:'validate-json',price:7,strategy:'opportuniste'});
 const a=await t.advance({negotiationId:n.id});assert.equal(a.status,'accepted');assert.equal(a.agreedPrice,9);assert.match(a.history.at(-1).reason,/équivalente/);
});
test('décision BUYER invalide tracée avec prix exact et erreur spécifique',async()=>{
 const s=sandbox();
 const t=makeTrust({dataDir:s.dir,record:()=>{},marketState:()=>({contracts:[],offers:[{id:'o',agentId:'seller',skill:'validate-json',price:10,operational:true}]}),decide:async({role})=>role==='buyer'?{action:'counter',price:20,reason:'Je veux vingt'}:{action:'counter',price:9,reason:'Neuf'}});
 const n=await t.negotiate({skill:'validate-json',price:7,strategy:'opportuniste',buyerMax:15});
 const a=await t.advance({negotiationId:n.id});assert.equal(a.status,'review');assert.match(a.error,/Dépassement du budget/);assert.equal(a.history.at(-2).price,20);
});
