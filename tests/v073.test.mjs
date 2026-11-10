import test from 'node:test';
import assert from 'node:assert/strict';
import {auditBuyerAnalysis,auditBuyerDecisionFacts} from '../backend/broker-sequence.mjs';
import {validateSellerChoice,compactSellerContext,sequencedSeller} from '../backend/seller-sequence.mjs';
import http from 'node:http';
const facts={agentId:'seller-03',profile:{goal:'Gagner des missions',strategy:'junior'},skill:'validate-json',description:'Valider trois champs dans un document JSON',offer:{price:8,scope:'3 champs'},economic:{floor:5,available:14,feasible:true,feasibleRange:[5,8]},passport:{tests:{passed:10,total:10}}};
const offers=[{offerId:'a',agentId:'seller',price:9,totalCost:10,evidence:{tests:'non renseignés',certification:'non_testé'}},{offerId:'b',agentId:'seller-02',price:9,totalCost:10,evidence:{tests:'non renseignés',certification:'non_testé'}}];
test('comparaison : un avantage de prix inexistant est signalé sans inventer de gagnant',()=>{
 assert.equal(auditBuyerAnalysis('Le premier est moins cher que le second.',offers).level,'warning');
 assert.equal(auditBuyerDecisionFacts({action:'select',offerId:'a',reason:'Je choisis le meilleur tarif'},offers).level,'warning');
 assert.equal(auditBuyerDecisionFacts({action:'select',offerId:'a',reason:'Je retiens le service plus généraliste'},offers).level,'unverified');
});
test('certification non prouvée signalée, sans pénaliser l’absence de réputation',()=>{
 assert.equal(auditBuyerDecisionFacts({action:'select',offerId:'a',reason:'Je choisis le candidat certifié.'},offers).level,'warning');
 assert.equal(auditBuyerDecisionFacts({action:'select',offerId:'a',reason:'Je privilégie la preuve des missions.'},offers).level,'unverified');
});
test('le SELLER peut déclarer un code libre feasible : normalisation, jamais décision inventée',()=>{
 const d=validateSellerChoice({action:'bid',price:8,reasonCode:'feasible',reason:'Je propose 8 CR dans mon intervalle autorisé.'},facts);
 assert.equal(d.reasonCode,'strategic');assert.equal(d.reasonCodeNormalized,true);
 assert.throws(()=>validateSellerChoice({action:'bid',price:25,reasonCode:'feasible',reason:'Je vends'},facts),/hors limites/);
 assert.ok(!JSON.stringify(compactSellerContext(facts)).includes('previousExperiences'));
});
test('vendeur : intention puis tarification, deux appels et tokens tracés',async()=>{
 const seen=[];const server=http.createServer(async(req,res)=>{let data='';for await(const chunk of req)data+=chunk;seen.push(JSON.parse(data));const answer=seen.length===1?{intent:'interested',reasonCode:'strategic',reason:'Je veux gagner cette mission.'}:{price:8,reasonCode:'strategic',reason:'Je propose 8 CR.'};res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({done:true,done_reason:'stop',prompt_eval_count:130,eval_count:45,message:{content:JSON.stringify(answer)}}));});
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 try{const d=await sequencedSeller({context:facts,url:`http://127.0.0.1:${server.address().port}`,model:'fake'});assert.equal(d.action,'bid');assert.equal(d.tech.usageCalls.length,2);assert.equal(d.tech.inputTokens,130);assert.equal(seen[0].format.type,'object');assert.equal(seen[1].format.type,'object');}finally{await new Promise(ok=>server.close(ok));}
});
