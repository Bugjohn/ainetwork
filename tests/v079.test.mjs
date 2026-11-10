import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {missionDossier,resolveClarification} from '../backend/mission-clarification.mjs';
import {makeLaboratory} from '../backend/lab.mjs';
import {makeMarketplace} from '../backend/market.mjs';
const req={skill:'validate-json',budget:15,description:'Contrôler un document JSON client/facture/montant et identifier les champs invalides.',buyerMode:'comparative'};
function fixture(sequence){
 const dataDir=fs.mkdtempSync(path.join(os.tmpdir(),'ainet-079-')); const record=()=>{};
 const market=makeMarketplace({dataDir,record,updateAgent:()=>{},analyse:async()=>({status:'complete'})});
 const decide=async({role})=>role==='seller'?{action:'decline',reasonCode:'capacity',reason:'Pas de candidature initiale'}:{action:'select',offerId:'offer-json-junior',reasonCode:'strategic',reason:'Essai intéressant'};
 let calls=[];
 const seq=async({context})=>{calls.push(context);return sequence(context,calls.length)};
 const create=()=>makeLaboratory({dataDir,record,marketState:market.publicState,decide,facilitationEnabled:true,facilitatorSequence:seq});
 return {create,calls,dataDir};
}
test('Réponses à partir des seuls faits connus, disponibilité non inventée',()=>{
 const dossier=missionDossier(req);
 assert.match(resolveClarification('Quels champs dois-je contrôler ?',dossier).answer,/client.*facture.*montant/);
 assert.equal(resolveClarification('Un document JSON est-il déjà disponible pour essai ?',dossier).status,'unknown');
 assert.equal(resolveClarification('Quel délai ?',dossier).status,'unknown');
});
test('Une clarification connue génère un autre appel et peut aboutir à un essai',async()=>{
 const f=fixture((ctx)=>ctx.clarification?{action:'pilot',price:5,reason:'Essai sur trois champs'}:{action:'clarify',price:null,reason:'Demande précision',question:'Quels champs vérifier ?'});
 const e=await f.create().run(req);
 assert.equal(e.status,'compared');assert.equal(e.bids.length,4);
 assert.ok(f.calls.some(x=>x.clarification?.answer.includes('client')));
 assert.equal(e.clarificationState.pending.length,0);
 assert.ok(e.trace.some(x=>x.action==='clarification_answered'));
 assert.equal(e.buyerDecisions.length,3);
});
test('Une question réellement inconnue suspend, persiste, reprend et ne signe pas sans sélection',async()=>{
 const f=fixture(ctx=>ctx.clarification?{action:'pilot',price:5,reason:'Essai accepté pour ce vendeur'}:{action:'clarify',price:null,reason:'Fichier requis',question:'Un document JSON est-il déjà disponible pour essai ?'});
 const lab=f.create();const e=await lab.run(req);
 assert.equal(e.status,'awaiting_clarification');assert.equal(e.clarificationState.pending.length,3);
 assert.equal(e.buyerDecisions.length,0);assert.equal(e.contract,undefined);
 const restored=f.create();
 let current=e;
 for(const q of e.clarificationState.pending){current=await restored.answer({experimentId:e.id,questionId:q.id,answer:'Je fournirai un JSON au moment de l’essai.'});}
 assert.equal(current.status,'compared');assert.equal(current.bids.filter(x=>x.action==='bid').length,1);
 assert.equal(current.buyerDecisions.length,3);assert.equal(current.contract,undefined);
 assert.equal(f.create().view().experiments.at(-1).status,'compared');
 assert.equal(f.create().sign({experimentId:e.id,buyerId:'buyer'}).terms.contractKind,'pilot');
});
test('Réponse humaine refusée si aucune question en attente',async()=>{
 const f=fixture(()=>({action:'decline',price:null,reason:'Refus définitif'}));const e=await f.create().run(req);
 await assert.rejects(f.create().answer({experimentId:e.id,questionId:'fake',answer:'Oui'}),/n’attend pas/);
});
