import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {makeMarketplace} from '../backend/market.mjs';
import {makeLaboratory} from '../backend/lab.mjs';
import {compactSellerContext} from '../backend/seller-sequence.mjs';

function fixture(decide){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-sign-'));
 const record=()=>{};
 const market=makeMarketplace({dataDir:dir,record,updateAgent:()=>{},analyse:async()=>({status:'complete',text:'OK'})});
 const lab=makeLaboratory({dataDir:dir,record,marketState:market.publicState,decide});
 return {dir,market,lab,record};
}
const policy=async({role,context})=>role==='seller'
 ? {action:'bid',price:context.agentId==='seller-03'?8:context.profile.floor,reasonCode:'strategic',reason:'Prestation disponible'}
 : {action:'select',offerId:'offer-json-junior',reasonCode:'evidence',reason:'Tests locaux réussis et prix acceptable'};
const request={skill:'validate-json',budget:15,description:'Valider client facture et montant dans un document JSON'};

test('mode comparaison: BUYER-03 signe avec le junior, persistance et unicité du contrat',async()=>{
 const f=fixture(policy);
 const e=await f.lab.run({...request,buyerMode:'comparative'});
 assert.equal(e.status,'compared');assert.equal(e.contract,undefined);
 assert.equal(f.market.publicState().ledger.length,0);
 const signed=f.lab.sign({experimentId:e.id,buyerId:'buyer-03'});
 assert.equal(signed.terms.sellerId,'seller-03');
 assert.equal(signed.terms.total,9);
 assert.equal(signed.attestations.length,3);
 assert.equal(signed.signatureType,'attestation_applicative_simulee');
 assert.match(signed.digest,/^[a-f0-9]{64}$/);
 assert.equal(f.lab.view().experiments.at(-1).status,'signed');
 assert.throws(()=>f.lab.sign({experimentId:e.id,buyerId:'buyer-02'}),/déjà signé/);
 const reopened=makeLaboratory({dataDir:f.dir,record:f.record,marketState:f.market.publicState,decide:policy});
 assert.equal(reopened.view().experiments.at(-1).contract.digest,signed.digest);
 assert.equal(f.market.publicState().ledger.length,0);
});
test('mode acheteur principal: sélection signe automatiquement sans paiement',async()=>{
 const f=fixture(policy);const e=await f.lab.run(request);
 assert.equal(e.status,'signed');assert.equal(e.contract.terms.buyerId,'buyer');
 assert.equal(e.contract.terms.sellerId,'seller-03');
 assert.equal(f.market.publicState().accounts.buyer,100);
 assert.equal(f.market.publicState().contracts.length,0);
});
test('refus ou absence de sélection ne permet aucune signature',async()=>{
 const f=fixture(async({role,context})=>role==='seller'?{action:'bid',price:context.profile.floor,reason:'Valide',reasonCode:'strategic'}:{action:'decline',reason:'Je ne commande pas',reasonCode:'strategic'});
 const e=await f.lab.run({...request,buyerMode:'comparative'});
 assert.throws(()=>f.lab.sign({experimentId:e.id,buyerId:'buyer'}),/n’a pas sélectionné/);
});
test('SELLER junior : la demande de correction conserve bornes et faits contradictoires',()=>{
 const out=compactSellerContext({agentId:'seller-03',profile:{goal:'Prouver mes compétences',strategy:'junior'},skill:'validate-json',description:request.description,offer:{price:8,scope:'JSON indépendant'},economic:{floor:5,available:14,feasible:true,feasibleRange:[5,8]},passport:{tests:{passed:10,total:10}},objection:{facts:{validPriceRange:[5,8],availableBudget:14},issues:['5 à 8 CR sont possibles'],prior:{action:'decline',reason:'Budget insuffisant'}}});
 assert.deepEqual(out.objection.facts.validPriceRange,[5,8]);
 assert.equal(out.evidence.tests.passed,10);
 assert.match(out.objection.explicitCorrection,/peux maintenir un refus/);
});
