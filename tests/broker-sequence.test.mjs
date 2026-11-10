import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {compactBuyerContext,sequencedBuyer} from '../backend/broker-sequence.mjs';
import {makeMarketplace} from '../backend/market.mjs';
import {makeLaboratory} from '../backend/lab.mjs';
const context={agentId:'buyer-03',buyerStrategy:'économe',buyerGoal:'Acheter la meilleure offre',description:'Valider trois champs JSON',skill:'validate-json',budget:15,commission:1,
 bids:[{offerId:'offer-json',agentId:'seller',price:9,scope:'Validation JSON',reason:'motif vendeur privé',competenceEvidence:{tests:null,completedMissions:2,certification:'non_testé'}},
 {offerId:'offer-json-junior',agentId:'seller-03',price:8,scope:'Validation JSON',competenceEvidence:{tests:{passed:10,total:10},completedMissions:0,certification:'épreuve_locale_réussie'}}],
 offerReviews:[{offerId:'offer-json',note:'dupliqué'}],previousBuyerExperiences:[{status:'declined'}]};
async function mockOllama(handler){
 const calls=[];const server=http.createServer(async(req,res)=>{let raw='';for await(const x of req)raw+=x;const body=JSON.parse(raw);calls.push(body);
  const result=handler(body,calls.length);
  res.writeHead(200,{'Content-Type':'application/json'});
  res.end(JSON.stringify({done:true,done_reason:result.done_reason||'stop',prompt_eval_count:100+calls.length,eval_count:12+calls.length,message:{content:result.text}}));
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));return {server,url:`http://127.0.0.1:${server.address().port}`,calls};
}

test('Brief BUYER compact : preuves utiles sans motifs vendeurs, doublons ni historique',()=>{
 const c=compactBuyerContext(context);
 assert.equal(c.offers.length,2);assert.equal(c.offers[1].evidence.tests,'10/10');
 const raw=JSON.stringify(c);for(const forbidden of ['motif vendeur privé','offerReviews','previousBuyerExperiences'])assert.ok(!raw.includes(forbidden));
});
test('Séquençage : analyse libre suivie d’une décision structurée sans reasonCode -> other explicite',async()=>{
 const mock=await mockOllama((body,i)=>i===1?{text:'Le junior a des preuves locales et coûte moins cher.'}:
  {text:JSON.stringify({action:'select',offerId:'offer-json-junior',reason:'Je retiens le junior malgré son manque d’historique.'})});
 const steps=[];
 try{
  const d=await sequencedBuyer({context,url:mock.url,model:'test-local',onPhase:x=>steps.push(x)});
  assert.equal(d.action,'select');assert.equal(d.offerId,'offer-json-junior');assert.equal(d.reasonCode,'other');
  assert.equal(d.reasonCodeNormalized,true);assert.equal(d.tech.usageCalls.length,1);
  assert.ok(steps.some(x=>x.action==='buyer_analysis'));
  assert.equal(mock.calls.length,2);assert.equal(mock.calls[0].format,undefined);
  assert.equal(mock.calls[1].format.type,'object');
  assert.ok(!JSON.stringify(mock.calls[1]).includes('previousBuyerExperiences'));
 }finally{await new Promise(r=>mock.server.close(r))}
});
test('Broker réessaie après length avec un prompt réduit, sans fabriquer de décision',async()=>{
 const mock=await mockOllama((body,i)=>i===1?{text:'Il faut comparer les prix.'}:
 i===2?{text:'{"action":"select"',done_reason:'length'}:
 {text:JSON.stringify({action:'decline',offerId:null,reasonCode:'evidence',reason:'Je veux des preuves externes.'})});
 try{
  const d=await sequencedBuyer({context,url:mock.url,model:'test-local'});
  assert.equal(d.action,'decline');assert.equal(d.tech.usageCalls.length,2);
  assert.equal(d.tech.usageCalls[0].doneReason,'length');assert.equal(mock.calls[2].options.num_predict,480);
  assert.ok(mock.calls[2].messages[1].content.length<mock.calls[1].messages[1].content.length);
 }finally{await new Promise(r=>mock.server.close(r))}
});
test('Intégration marché : journal distinct pour analyse et décision, consommation sans double compte',async()=>{
 const mock=await mockOllama((body)=>{
  if(body.messages[0].content.includes('PREMIÈRE étape'))return {text:JSON.stringify({intent:'interested',reasonCode:'strategic',reason:'Je veux participer.'})};
  if(body.messages[0].content.includes('DEUXIÈME étape'))return {text:JSON.stringify({price:body.messages[1].content.includes('seller-03')?8:9,reasonCode:'strategic',reason:'Offre dans les bornes.'})};
  if(body.format)return {text:JSON.stringify({action:'select',offerId:'offer-json-junior',reasonCode:'evidence',reason:'Les tests du junior me paraissent suffisants.'})};
  return {text:'Le junior a réussi 10 sur 10 tests.'};
 });
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-broker-'));
 try{
  const record=()=>{};
  const market=makeMarketplace({dataDir:dir,record,updateAgent:()=>{},analyse:async()=>({})});
  const lab=makeLaboratory({dataDir:dir,record,marketState:market.publicState,ollamaUrl:mock.url});
  const e=await lab.run({skill:'validate-json',budget:15,description:'Contrôler client facture et montant dans document JSON'});
  assert.equal(e.status,'signed');assert.equal(e.chosen.agentId,'seller-03');
  assert.equal(e.trace.filter(x=>x.action==='buyer_analysis').length,1);
  assert.equal(e.trace.filter(x=>x.action==='buyer_decision_validation').length,1);
  const usage=lab.view().experiments.at(-1).tokenUsage;
  assert.equal(usage.calls,mock.calls.length);
  assert.equal(usage.byAgent.buyer.calls,2);
  assert.ok(!e.trace.find(x=>x.action==='buyer_brief').inputs.previousBuyerExperiences);
 }finally{await new Promise(r=>mock.server.close(r));fs.rmSync(dir,{recursive:true,force:true})}
});
