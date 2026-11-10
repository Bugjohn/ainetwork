import test from 'node:test';
import assert from 'node:assert/strict';
import {summarizeExperimentTokens} from '../backend/usage.mjs';

test('total : une inférence malgré sa répétition en offre terminale',()=>{
 const exp={trace:[
  {who:'seller',action:'initial_decision',tech:{usageCalls:[{inputTokens:320,outputTokens:50}]}},
  {who:'seller',action:'bid',tech:{usageCalls:[{inputTokens:320,outputTokens:50}]}},
  {who:'buyer',action:'initial_decision',tech:{usageCalls:[{inputTokens:550,outputTokens:90}]}},
  {who:'buyer',action:'select',tech:{usageCalls:[{inputTokens:550,outputTokens:90}]}}
 ]};
 const x=summarizeExperimentTokens(exp);
 assert.deepEqual([x.inputTokens,x.outputTokens,x.totalTokens,x.calls], [870,140,1010,2]);
 assert.equal(x.byAgent.seller.calls,1);assert.equal(x.complete,true);
});
test('réparation et révision : chacune des requêtes Ollama est comptée',()=>{
 const exp={trace:[
  {who:'seller-02',action:'initial_decision',tech:{usageCalls:[{inputTokens:150,outputTokens:12},{inputTokens:220,outputTokens:20}]}},
  {who:'seller-02',action:'revision',tech:{usageCalls:[{inputTokens:300,outputTokens:25}]}},
  {who:'seller-02',action:'revision_retry',tech:{usageCalls:[{inputTokens:420,outputTokens:17}]}},
 ]};
 const x=summarizeExperimentTokens(exp);
 assert.deepEqual([x.inputTokens,x.outputTokens,x.calls],[1090,74,4]);
});
test('historique : entrée inconnue, total indiqué comme partiel',()=>{
 const x=summarizeExperimentTokens({trace:[{who:'buyer',action:'initial_decision',tech:{tokens:66}}]});
 assert.equal(x.outputTokens,66);assert.equal(x.inputTokens,0);assert.equal(x.unknownInput,1);assert.equal(x.complete,false);
});
