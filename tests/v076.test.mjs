import test from 'node:test';
import assert from 'node:assert/strict';
import {sellerOpportunity, sequencedSeller, validateSellerIntent} from '../backend/seller-sequence.mjs';
const context={agentId:'seller-03',profile:{goal:'Gagner des références avec preuves techniques',strategy:'junior'},skill:'validate-json',description:'Contrôler un document JSON client/facture/montant et identifier les champs invalides.',offer:{price:8,scope:'Trois champs typés obligatoires, champs additionnels et montants négatifs autorisés'},economic:{floor:5,available:14,feasible:true,feasibleRange:[5,8]},passport:{tests:{passed:10,total:10}}};
function mock(answers){const calls=[];return {calls,fetchImpl:async(_u,args)=>{const r=JSON.parse(args.body);calls.push(r);return {ok:true,json:async()=>({done:true,done_reason:'stop',prompt_eval_count:99,eval_count:23,message:{content:JSON.stringify(answers[calls.length-1])}})}}}};
test('Le dossier expose compétences, bornes et absence de contraintes sans garantir la vente',()=>{
 const o=sellerOpportunity({sellerId:'seller-03',strategy:'junior',goal:'Gagner des références',skill:context.skill,demand:context.description,scope:context.offer.scope,economic:{...context.economic,range:[5,8]},evidence:{tests:{passed:10,total:10}}});
 assert.deepEqual(o.permittedPriceRange,[5,8]);assert.equal(o.testEvidence.passed,10);
 assert.equal(o.customerConstraints.deadline,'non précisé');assert.match(o.opportunity,/ni vente ni réputation/);
});
test('Junior invité à réexaminer une mission faussement exhaustive peut ensuite proposer librement 7 CR',async()=>{
 const responses=[{intent:'decline',reasonCode:'scope',reason:'Je refuse la vérification exhaustive de tous les champs, c’est trop large.'},{intent:'interested',reasonCode:'strategic',reason:'Mes 10 tests réussis et le périmètre de trois champs justifient ma candidature.'},{price:7,reasonCode:'strategic',reason:'Je souhaite construire une réputation.'}];
 const m=mock(responses),phases=[];
 const d=await sequencedSeller({context,url:'http://127.0.0.1:11434',model:'mock',fetchImpl:m.fetchImpl,onPhase:x=>phases.push(x)});
 assert.equal(d.action,'bid');assert.equal(d.price,7);
 assert.equal(m.calls.length,3);assert.equal(d.tech.usageCalls.length,3);
 assert.ok(phases.some(x=>x.action==='seller_opportunity_brief'));
 assert.ok(phases.some(x=>x.action==='seller_intent_retry'));
 assert.match(JSON.stringify(m.calls[1]),/previousInvalid/);
});
test('Refus de capacité réellement motivé reste autorisé malgré une plage de prix et des tests',async()=>{
 const m=mock([{intent:'decline',reasonCode:'capacity',reason:'Je réalise déjà deux commandes simultanées et je ne suis pas disponible.'}]);
 const d=await sequencedSeller({context,url:'http://127.0.0.1:11434',model:'mock',fetchImpl:m.fetchImpl});
 assert.equal(d.action,'decline');assert.equal(m.calls.length,1);
});
test('Un simple refus par prudence générique nécessite une reformulation',()=>{
 assert.throws(()=>validateSellerIntent({intent:'decline',reasonCode:'strategic',reason:'Je suis prudent et souhaite rester sélectif.'},{...context,economic:{feasible:true}}),/trop générique/);
});
