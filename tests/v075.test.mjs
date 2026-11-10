import test from 'node:test';
import assert from 'node:assert/strict';
import {sequencedSeller,validateSellerIntent} from '../backend/seller-sequence.mjs';
const context={agentId:'seller-03',profile:{goal:'Prouver sa compétence',strategy:'junior'},skill:'validate-json',description:'Contrôler trois champs JSON',offer:{price:8,scope:'Trois champs JSON'},economic:{floor:5,available:14,catalogue:8,feasible:true,feasibleRange:[5,8]},passport:{tests:{passed:10,total:10}}};
const mock=(answers)=>{const calls=[];return {calls,fetchImpl:async(_url,args)=>{const request=JSON.parse(args.body);calls.push(request);const response=answers[calls.length-1]??answers.at(-1);return {ok:true,json:async()=>({done:true,done_reason:'stop',prompt_eval_count:101,eval_count:22,message:{content:JSON.stringify(response)}})};}}};
test('Le junior participe puis fixe librement un tarif dans les bornes',async()=>{
 const m=mock([{intent:'interested',reasonCode:'strategic',reason:'Je souhaite démarrer ma carrière.'},{price:7,reasonCode:'strategic',reason:'Prix compétitif.'}]);
 const d=await sequencedSeller({context,url:'http://127.0.0.1:11434',model:'fake',fetchImpl:m.fetchImpl});
 assert.equal(d.action,'bid');assert.equal(d.price,7);assert.equal(m.calls.length,2);assert.equal(d.tech.usageCalls.length,2);
});
test('Un refus stratégique explicite reste libre, sans génération de prix',async()=>{
 const m=mock([{intent:'decline',reasonCode:'capacity',reason:'Je suis déjà engagé sur une mission.'}]);
 const d=await sequencedSeller({context,url:'http://127.0.0.1:11434',model:'fake',fetchImpl:m.fetchImpl});
 assert.equal(d.action,'decline');assert.equal(d.reasonCode,'capacity');assert.equal(m.calls.length,1);
});
test('Une erreur financière est contestée à l’étape intention sans décider à la place du vendeur',async()=>{
 assert.throws(()=>validateSellerIntent({intent:'decline',reasonCode:'other',reason:'Le budget est insuffisant pour mon prix.'},{economic:{feasible:true}}),/Refus fondé/);
 const m=mock([{intent:'decline',reasonCode:'other',reason:'Le budget est insuffisant pour mon prix.'},{intent:'interested',reasonCode:'strategic',reason:'La mission correspond à mes objectifs.'},{price:8,reasonCode:'strategic',reason:'Tarif catalogue.'}]);
 const d=await sequencedSeller({context,url:'http://127.0.0.1:11434',model:'fake',fetchImpl:m.fetchImpl});
 assert.equal(d.action,'bid');assert.equal(d.price,8);assert.equal(m.calls.length,3);
});
test('Un prix hors bornes est corrigé sans forcer le choix initial de participer',async()=>{
 const m=mock([{intent:'interested',reasonCode:'strategic',reason:'Mission adaptée.'},{price:14,reasonCode:'strategic',reason:'Au budget client.'},{price:5,reasonCode:'strategic',reason:'Prix plancher.'}]);
 const d=await sequencedSeller({context,url:'http://127.0.0.1:11434',model:'fake',fetchImpl:m.fetchImpl});
 assert.equal(d.price,5);assert.equal(d.tech.usageCalls.length,3);
});
