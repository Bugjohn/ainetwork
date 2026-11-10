import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {evaluateSellerDecision,evaluateBuyerDecision} from '../backend/economics.mjs';
import {makeMarketplace} from '../backend/market.mjs';
import {makeLaboratory} from '../backend/lab.mjs';
const oldMarket=market=>()=>({...market.publicState(),offers:market.publicState().offers.filter(o=>o.agentId!=='seller-03')});
const p={floor:9};const o={price:10};
test('Refus incohérent avec budget de 15 et plancher 9 est signalé, non bloqué',()=>{
 const x=evaluateSellerDecision({decision:{action:'decline',reason:'Budget insuffisant pour respecter mon plancher.'},profile:p,offer:o,budget:15});
 assert.equal(x.level,'warning');assert.equal(x.facts.available,14);assert.equal(x.facts.feasible,true);
});
test('Refus par stratégie reste libre et non pénalisé',()=>assert.equal(evaluateSellerDecision({decision:{action:'decline',reason:'Je suis trop occupé pour accepter la mission.'},profile:p,offer:o,budget:15}).level,'free_choice'));
test('Plancher supérieur au budget produit un refus cohérent',()=>assert.equal(evaluateSellerDecision({decision:{action:'decline',reason:'Budget insuffisant'},profile:p,offer:o,budget:9}).level,'consistent'));
test('Prix hors plancher marqué invalide',()=>assert.equal(evaluateSellerDecision({decision:{action:'bid',price:8,reason:'Je propose 8'},profile:p,offer:o,budget:15}).level,'invalid'));
test('BUYER peut refuser des offres recevables',()=>assert.equal(evaluateBuyerDecision({decision:{action:'decline',reason:'Risque trop élevé'},bids:[{action:'bid',price:8,offerId:'x'}],budget:15}).level,'free_choice'));
test('Le labo conserve le diagnostic et ne paie aucun crédit',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-economics-'));const record=()=>{};
 const market=makeMarketplace({dataDir:dir,record,updateAgent:()=>{},analyse:async()=>({status:'complete',text:'ok'})});
 const decide=async({role,context})=>({action:'decline',reason:'Le budget est insuffisant pour mon prix plancher.'});
 const lab=makeLaboratory({dataDir:dir,record,marketState:oldMarket(market),decide});
 const e=await lab.run({skill:'validate-json',description:'Vérification des documents JSON fournisseurs',budget:15});
 assert.equal(e.status,'no_bids');assert.equal(e.trace.filter(t=>t.action==='economic_check').length,2);
 assert.ok(e.trace.some(t=>t.economic?.level==='warning'));
 assert.equal(market.publicState().accounts.buyer,100);
});

test('seller-02: budget 15 CR / plancher 6 CR : contradiction explicite détectée',()=>{
 const x=evaluateSellerDecision({decision:{action:'decline',reason:'Le budget disponible (15 CR) est inférieur au plancher fixé (6 CR) sans possibilité de faire une offre rentable.'},profile:{floor:6},offer:{price:9},budget:15});
 assert.equal(x.facts.available,14);assert.deepEqual(x.facts.feasibleRange,[6,9]);assert.equal(x.level,'warning');
});
test('Motif financier codé signale contradiction même sans mots-clés',()=>{
 const x=evaluateSellerDecision({decision:{action:'decline',reasonCode:'budget_insufficient',reason:'Pas assez.'},profile:{floor:6},offer:{price:9},budget:15});
 assert.equal(x.level,'warning');
});
test('Refus libre et cohérent lorsque possible, y compris motif de charge',()=>{
 const x=evaluateSellerDecision({decision:{action:'decline',reasonCode:'capacity',reason:'Planning complet.'},profile:{floor:6},offer:{price:9},budget:15});
 assert.equal(x.level,'free_choice');
});
test('Contexte Ollama inclut calculs fiables et décision libre',async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-v062-'));
 const m=makeMarketplace({dataDir:dir,record:()=>{},updateAgent:()=>{},analyse:async()=>({status:'complete',text:'ok'})});
 const snapshots=[];
 const decide=async({role,context})=>{snapshots.push({role,context});return {action:'decline',reasonCode:'strategic',reason:'Je souhaite privilégier un autre marché.'}};
 const lab=makeLaboratory({dataDir:dir,record:()=>{},marketState:oldMarket(m),decide});
 const e=await lab.run({skill:'validate-json',description:'Contrôle complet des documents JSON',budget:15});
 assert.equal(e.status,'no_bids');
 const sellers=snapshots.filter(x=>x.role==='seller');assert.equal(sellers.length,2);
 assert.deepEqual(sellers[0].context.economic.feasibleRange,[9,10]);
 assert.deepEqual(sellers[1].context.economic.feasibleRange,[6,9]);
 assert.ok(e.trace.some(t=>t.action==='invitation'&&t.inputs?.economic?.feasible));
});
