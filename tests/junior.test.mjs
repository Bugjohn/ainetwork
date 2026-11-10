import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {makeMarketplace} from '../backend/market.mjs';
import {makeTrust} from '../backend/trust.mjs';
import {makeLaboratory} from '../backend/lab.mjs';
import {passports,publicEvidence} from '../backend/passport.mjs';
import {validateJuniorJson} from '../backend/junior.mjs';
function sandbox(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-junior-'));
 const record=()=>{},market=makeMarketplace({dataDir:dir,record,updateAgent:()=>{},analyse:async()=>({})});
 const trust=makeTrust({dataDir:dir,record,marketState:market.publicState});return {dir,market,trust,record};
}
test('junior genuinely executes its distinct contract',()=>{
 assert.equal(validateJuniorJson({client:'X',facture:3,montant:-12,extra:4}).ok,true);
 assert.equal(validateJuniorJson({client:'',facture:3.5,montant:Infinity}).ok,false);
 const s=sandbox();const offer=s.market.publicState().offers.find(o=>o.agentId==='seller-03');
 assert.equal(offer.price,8);assert.equal(offer.operational,true);
 assert.equal(s.market.publicState().accounts['seller-03'],0);
});
test('junior has no reputation initially but can earn local evidence',()=>{
 const s=sandbox();let junior=passports({dataDir:s.dir,market:s.market.publicState()}).find(x=>x.agentId==='seller-03');
 assert.equal(junior.completedMissions,0);assert.equal(junior.campaign,null);
 const result=s.trust.certify({skill:'validate-json',agentId:'seller-03'});
 assert.equal(result.passed,10);assert.equal(result.total,10);assert.equal(result.status,'passed');
 junior=passports({dataDir:s.dir,market:s.market.publicState()}).find(x=>x.agentId==='seller-03');
 assert.equal(junior.completedMissions,0);assert.equal(publicEvidence(junior).certification,'épreuve_locale_réussie');
 assert.equal(publicEvidence(junior).tests.total,10);
});
test('all three sellers compete; buyer sees real evidence without past missions',async()=>{
 const s=sandbox();s.trust.certify({skill:'validate-json',agentId:'seller-03'});
 const seen=[];
 const decide=async({role,context})=>{
  if(role==='seller')return {action:'bid',price:context.profile.floor,reasonCode:'strategic',reason:'Je propose une offre rentable en CR.'};
  seen.push(context);return {action:'select',offerId:'offer-json-junior',reasonCode:'evidence',reason:'Je choisis les tests locaux du junior et son prix.'};
 };
 const lab=makeLaboratory({dataDir:s.dir,record:s.record,marketState:s.market.publicState,decide});
 const ex=await lab.run({skill:'validate-json',description:'Valider client facture montant dans un JSON',budget:15,buyerMode:'comparative'});
 assert.equal(ex.bids.filter(b=>b.action==='bid').length,3);
 assert.equal(ex.buyerDecisions.filter(d=>d.agentId==='seller-03').length,3);
 assert.ok(seen.every(context=>context.bids.find(b=>b.agentId==='seller-03').competenceEvidence.tests.total===10));
 assert.ok(seen.every(context=>context.bids.find(b=>b.agentId==='seller-03').competenceEvidence.completedMissions===0));
 assert.ok(seen.every(context=>context.bids.every(b=>!('reason' in b))));
 assert.equal(s.market.publicState().ledger.length,0);
});
test('junior can complete an actual paid marketplace job',async()=>{
 const s=sandbox();const job=s.market.publishJob({title:'Cas JSON junior',skill:'validate-json',budget:20,payload:{client:'OK',facture:10,montant:-3,extra:true}});
 const contract=s.market.bidJob({jobId:job.id,offerId:'offer-json-junior'});
 const result=await s.market.execute({contractId:contract.id});
 assert.equal(result.status,'completed');assert.equal(result.result.ok,true);
 const passport=passports({dataDir:s.dir,market:s.market.publicState()}).find(x=>x.agentId==='seller-03');
 assert.equal(passport.completedMissions,1);
});
