import test from 'node:test';
import assert from 'node:assert/strict';
import {buyerPublicOffers,auditDecision,experimentSummary} from '../backend/decision-audit.mjs';
test('BUYER ne reçoit jamais les arguments privés des vendeurs',()=>{
 const bids=[{action:'bid',offerId:'a',agentId:'seller',price:9,scope:'JSON',reason:'Ma marge doit être préservée',reasonCode:'strategic'},{action:'decline',agentId:'seller-02',reason:'Je suis indisponible'}];
 const publicBids=buyerPublicOffers(bids);
 assert.equal(publicBids.length,1);assert.equal(publicBids[0].price,9);
 assert.ok(!JSON.stringify(publicBids).includes('marge'));
});
test('identité BUYER contaminée signalée',()=>{
 const result=auditDecision({role:'buyer',decision:{action:'decline',reason:'Je refuse car mon prix de catalogue est 10 CR',reasonCode:'price'},budget:15,bids:[{action:'bid',offerId:'a',price:9}]});
 assert.equal(result.level,'warning');assert.ok(result.issues.some(x=>x.includes('vendeur')));
});
test('devise vendeur et mensonge de catalogue sont signalés',()=>{
 const result=auditDecision({role:'seller',decision:{action:'bid',price:9,reason:'Je maintiens mon prix de catalogue à 9 euros'},economic:{floor:9,available:14},offer:{price:10}});
 assert.equal(result.level,'warning');assert.equal(result.issues.length,1); // 'maintenir' seul ne prouve pas une égalité
});
test('refus stratégique légitime sans pénalité automatique',()=>{
 const result=auditDecision({role:'seller',decision:{action:'decline',reasonCode:'strategic',reason:'Je préfère consacrer mon temps à une autre mission'},economic:{floor:6,available:14,feasible:true},offer:{price:9}});
 assert.equal(result.level,'unverified');
});
test('comparaison conserve les anciens résultats sans les recalculer',()=>{
 const exps=[{id:'old',budget:15,status:'declined',bids:[{action:'bid'}],trace:[{action:'role_check'}]},{id:'new',budget:20,status:'agreed',chosen:{agentId:'seller',price:9},bids:[],trace:[{action:'semantic_check',semanticAudit:{level:'warning'}}]}];
 const x=experimentSummary(exps);assert.equal(x[0].semanticWarnings,0);assert.equal(x[1].semanticWarnings,1);
});

test('une offre proche du catalogue ne provoque pas une objection mensongère',()=>{
 const result=auditDecision({role:'seller',decision:{action:'bid',price:9,reasonCode:'strategic',reason:'Je reste proche de mon catalogue de 10 CR'},economic:{floor:9,available:14},offer:{price:10}});
 assert.equal(result.level,'unverified');assert.deepEqual(result.issues,[]);
});
