import {validateJsonStrict,validateDataQuality} from './validators.mjs';
import {validateJuniorJson} from './junior.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {validateJson} from './market.mjs';
import {chooseMove,STRATEGIES} from './negotiator.mjs';

const id=()=>crypto.randomUUID().slice(0,8);
const money=n=>Number.isFinite(n)&&Math.abs(n-Math.round(n*100)/100)<0.0000001;
const amount=n=>Math.round(n*100);
const stamp=()=>new Date().toISOString();
const referenceInvoice=()=>({facture:{numero:'FAC-2026-00142',date_emission:'2026-11-08',date_echeance:'2026-12-08',devise:'EUR'},vendeur:{raison_sociale:'TECH INDUSTRIE SAS'},client:{raison_sociale:'DISTRIBUTION EUROPE SARL'},lignes:[{reference:'ART-1001',quantite:10,prix_unitaire_ht:85.5,taux_tva:20,montant_ht:855,montant_tva:171},{reference:'ART-2005',quantite:1,prix_unitaire_ht:45,taux_tva:20,montant_ht:45,montant_tva:9}],totaux:{total_ht:900,total_tva:180,total_ttc:1080}});
export function validateInvoice(doc){
 const issues=[];
 if(!doc||typeof doc!=='object'||Array.isArray(doc))return {ok:false,issues:['DOCUMENT_INVALIDE']};
 for(const key of ['facture','vendeur','client','totaux'])if(!doc[key]||typeof doc[key]!=='object'||Array.isArray(doc[key]))issues.push(`OBJET_MANQUANT:${key}`);
 if(!Array.isArray(doc.lignes)||!doc.lignes.length)issues.push('LIGNES_ABSENTES');
 if(issues.length)return {ok:false,issues};
 if(!String(doc.facture.numero||'').trim())issues.push('NUMERO_ABSENT');
 if(!String(doc.vendeur.raison_sociale||'').trim()||!String(doc.client.raison_sociale||'').trim())issues.push('IDENTITE_ABSENTE');
 const a=doc.facture.date_emission,b=doc.facture.date_echeance;
 const dateOk=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(x)&&!Number.isNaN(Date.parse(x))&&new Date(x).toISOString().slice(0,10)===x;
 if(!dateOk(a)||!dateOk(b)||a>b)issues.push('DATE_INCOHERENTE');
 let ht=0,tva=0;
 for(const [i,line] of doc.lignes.entries()){
  if(!line||!Number.isSafeInteger(line.quantite)||line.quantite<=0||!money(line.prix_unitaire_ht)||line.prix_unitaire_ht<0||!money(line.montant_ht)||!money(line.montant_tva)||![0,5.5,10,20].includes(line.taux_tva)){issues.push(`LIGNE_INVALIDE:${i}`);continue}
  const lineHt=amount(line.prix_unitaire_ht)*line.quantite;
  if(amount(line.montant_ht)!==lineHt)issues.push(`MONTANT_LIGNE:${i}`);
  const lineVat=Math.round(lineHt*line.taux_tva/100);
  if(amount(line.montant_tva)!==lineVat)issues.push(`TVA_LIGNE:${i}`);
  ht+=lineHt;tva+=lineVat;
 }
 for(const key of ['total_ht','total_tva','total_ttc'])if(!money(doc.totaux[key]))issues.push(`TOTAL_INVALIDE:${key}`);
 if(!issues.some(x=>x.startsWith('TOTAL_INVALIDE'))){
  if(amount(doc.totaux.total_ht)!==ht)issues.push('TOTAL_HT');
  if(amount(doc.totaux.total_tva)!==tva)issues.push('TOTAL_TVA');
  if(amount(doc.totaux.total_ttc)!==ht+tva)issues.push('TOTAL_TTC');
 }
 return {ok:issues.length===0,issues};
}
function validateBasic(doc){const result=validateJson(doc);return {ok:result.ok,issues:result.errors}}
const clone=x=>structuredClone(x);
const tests={
 'validate-json':[
  ['Schéma correct',{client:'ACME',facture:101,montant:54.2},true],
  ['Client vide',{client:' ',facture:101,montant:54.2},false],
  ['Numéro facture texte',{client:'ACME',facture:'101',montant:54.2},false],
  ['Montant absent',{client:'ACME',facture:101},false],
  ['Objet au lieu de texte',{client:{nom:'ACME'},facture:101,montant:54.2},false],
  ['Montant nul autorisé',{client:'ACME',facture:101,montant:0},true],
 ],
 'data-quality':[['Lot correct',{records:[{id:'A',value:12},{id:'B',value:0}]},true],['Doublon',{records:[{id:'A',value:1},{id:'A',value:2}]},false],['Valeur incorrecte',{records:[{id:'A',value:'x'}]},false],['Identifiant absent',{records:[{value:1}]},false]],
 'validate-invoice':[
  ['Facture de référence conforme',referenceInvoice(),true],
  ['TVA ligne incorrecte',(()=>{let d=referenceInvoice();d.lignes[0].montant_tva=172;return d})(),false],
  ['Total TTC incorrect',(()=>{let d=referenceInvoice();d.totaux.total_ttc=1070;return d})(),false],
  ['Date antérieure',(()=>{let d=referenceInvoice();d.facture.date_echeance='2026-01-01';return d})(),false],
  ['Client sans identité',(()=>{let d=referenceInvoice();d.client.raison_sociale='';return d})(),false],
  ['Montant ligne erroné',(()=>{let d=referenceInvoice();d.lignes[0].montant_ht=850;return d})(),false],
  ['Ligne de taxe 10 %',(()=>{let d=referenceInvoice();d.lignes[0].taux_tva=10;d.lignes[0].montant_tva=85.5;d.totaux.total_tva=94.5;d.totaux.total_ttc=994.5;return d})(),true],
  ['Absence de lignes',(()=>{let d=referenceInvoice();d.lignes=[];return d})(),false]
 ]
};
export function makeTrust({dataDir,record,marketState,ollamaUrl='http://127.0.0.1:11434',ollamaModel='qwen2.5:3b',decide=chooseMove}){
 const file=path.join(dataDir,'trust.json');let state;
 if(fs.existsSync(file)){try{state=JSON.parse(fs.readFileSync(file,'utf8'))}catch{throw new Error('trust.json illisible : aucune donnée écrasée')}}
 else state={version:1,campaigns:[],appeals:[],discussions:[],negotiations:[]};
 state.negotiations??=[];
 const save=()=>{const tmp=`${file}.${process.pid}.tmp`;fs.writeFileSync(tmp,JSON.stringify(state,null,2),{mode:0o600});fs.renameSync(tmp,file)};
 const push=(agentId,target,message,type,ref)=>{const m={id:id(),at:stamp(),agentId,target,type,message,ref};state.discussions.push(m);record({type:`society.${type}`,agentId,target,message,missionId:ref});return m};
 const skills=[{agentId:'seller',skill:'validate-json',name:'Validation JSON simple',scope:'3 champs typés : client, facture, montant',kind:'deterministic'}, {agentId:'seller',skill:'validate-invoice',name:'Validation de facture structurée',scope:'Facture FR simplifiée, 2 décimales, TVA par ligne, dates et totaux ; hors Factur-X et conformité fiscale complète',kind:'deterministic'}, {agentId:'seller-03',skill:'validate-json',name:'Validation JSON junior',scope:'Champs client/facture/montant typés ; accepte des champs additionnels et les montants négatifs',kind:'deterministic'}, {agentId:'seller-02',skill:'validate-json',name:'JSON strict concurrent',scope:'3 champs typés, facture positive, montant non négatif, pas de champs additionnels',kind:'deterministic'}, {agentId:'invoice-01',skill:'validate-invoice',name:'Facture FR simplifiée',scope:'Lignes, TVA, dates, totaux ; hors conformité fiscale complète',kind:'deterministic'}, {agentId:'data-01',skill:'data-quality',name:'Lots de données',scope:'Records, identifiants uniques, valeurs finies',kind:'deterministic'}, {agentId:'analyste-01',skill:'assess-claims',name:'Évaluation de compétences',scope:'Analyse structurée via Ollama ; exactitude non certifiée',kind:'llm'}];
 function reputation(){const market=marketState();return skills.map(s=>{
  const all=state.campaigns.filter(c=>c.agentId===s.agentId&&c.skill===s.skill);
  const recent=all.at(-1),verified=all.filter(c=>c.status==='passed');
  const contracts=market.contracts.filter(c=>c.sellerId===s.agentId&&market.offers.find(o=>o.id===c.offerId)?.skill===s.skill);
  const completed=contracts.filter(c=>c.status==='completed');
  const disputes=state.appeals.filter(a=>a.agentId===s.agentId&&a.skill===s.skill);
  return {...s,certification:recent?recent.status:'declared',tests:recent?{passed:recent.passed,total:recent.total,campaignId:recent.id}:null,executed:completed.length,contractCount:contracts.length,interruptions:contracts.filter(c=>c.status==='review').length,appeals:disputes.length,upheldAppeals:disputes.filter(a=>a.outcome==='upheld').length,score:null,scoreReason:'Pas de score global : les observations hétérogènes ne sont pas comparables. Présentation des preuves brutes.'};
 })}
 function stateView(){return {skills:reputation(),campaigns:clone(state.campaigns),appeals:clone(state.appeals),discussions:clone(state.discussions.slice(-150)),negotiations:clone(state.negotiations)}}
 function certify(input){const skill=String(input?.skill||'');const agentId=String(input?.agentId||'seller');const def=skills.find(s=>s.skill===skill&&s.agentId===agentId&&s.kind==='deterministic');if(!def)throw Object.assign(new Error('Compétence ou agent non certifiable actuellement'),{httpStatus:400});
  if(state.campaigns.length>=100)throw Object.assign(new Error('Limite de campagnes atteinte'),{httpStatus:409});
  const checker=skill==='validate-json'?(agentId==='seller-02'?(d=>{const x=validateJsonStrict(d);return {ok:x.ok,issues:x.errors}}):agentId==='seller-03'?(d=>{const x=validateJuniorJson(d);return {ok:x.ok,issues:x.errors}}):validateBasic):skill==='data-quality'?(d=>{const x=validateDataQuality(d);return {ok:x.ok,issues:x.errors}}):validateInvoice;
  push('analyste-01',agentId,`Épreuve proposée pour ${skill} : ${tests[skill].length} cas de référence, dont des anomalies cachées au vendeur.`, 'challenge',skill);
  const results=tests[skill].map(([name,fixture,expected],index)=>{const actual=checker(clone(fixture));return {index:index+1,name,input:clone(fixture),expected,actual:actual.ok,passed:actual.ok===expected,diagnostic:actual.issues,method:'Exécution réelle du validateur local, décision booléenne et diagnostics produits par le code'}});
  if(agentId==='seller-03'&&skill==='validate-json'){
   const cases=[['Champs supplémentaires acceptés',{client:'Junior',facture:42,montant:2,extra:'ok'},true],['Montant négatif accepté',{client:'Junior',facture:42,montant:-5.25},true],['Facture fractionnaire interdite',{client:'Junior',facture:42.5,montant:1},false],['NaN refusé',{client:'Junior',facture:42,montant:NaN},false]];
   for(const [name,fixture,expected] of cases){const actual=validateJuniorJson(clone(fixture));results.push({index:results.length+1,name,input:clone(fixture),expected,actual:actual.ok,passed:actual.ok===expected,diagnostic:actual.errors,method:'Validateur indépendant junior exécuté sur le cas de référence'});}
  }
  const passed=results.filter(r=>r.passed).length,success=passed===results.length;
  const campaign={id:id(),agentId,skill,at:stamp(),status:success?'passed':'failed',passed,total:results.length,results,scope:def.scope,mechanism:'Exécution du validateur déterministe réel (même code que le test), fixtures de référence intégrées à la plateforme'};
  state.campaigns.push(campaign);
  push(agentId,'auditor-01',`J'ai exécuté les ${campaign.total} épreuves de ${skill}. Résultat : ${passed}/${campaign.total}. ${success?'Je demande la reconnaissance de cette preuve.':'Je demande à examiner les cas contestés.'}`,'evidence',campaign.id);
  push('auditor-01','broker',`Épreuve ${campaign.id} : ${passed}/${campaign.total}. ${success?'Périmètre démontré pour les cas testés.':'Certification refusée sur ce jeu de tests.'} Une campagne ne garantit pas la conformité universelle.`,'verdict',campaign.id);
  save();return campaign;
 }
 // Une seule négociation Ollama active : évite les doubles tours concurrents.
 let negotiating=false;
 const bad=(message,status=400)=>Object.assign(new Error(message),{httpStatus:status});
 function history(n,who,action,price,reason){
  const m={at:stamp(),who,action,price,reason};n.history??=[];n.history.push(m);
  push(who,who==='seller'?'buyer':'seller',`${action==='accept'?'Accord':action==='counter'?'Contre-offre':action==='reject'?'Refus':'Offre'}${price!==null?` à ${price} CR`:''} : ${reason}`,'negotiation',n.id);
 }
 function evidence(skill){const c=state.campaigns.filter(x=>x.agentId==='seller'&&x.skill===skill).at(-1);return c?`${c.passed}/${c.total} tests, ${c.status}`:'aucun test enregistré';}
 function applySeller(n,m){
  const floor=STRATEGIES[n.strategy].floor;
  // Des garde-fous contrôlent la valeur, pas le style de négociation.
  if(m.action==='accept'&&n.currentOffer>=floor){n.status='accepted';n.agreedPrice=n.currentOffer;n.sellerPrice=n.currentOffer;history(n,'seller','accept',n.agreedPrice,m.reason);return}
  if(m.action==='counter'&&m.price>=floor&&m.price<=n.listPrice&&m.price>n.currentOffer){n.status='countered';n.sellerPrice=m.price;history(n,'seller','counter',m.price,m.reason);return}
  if(m.action==='reject'){n.status='rejected';history(n,'seller','reject',null,m.reason);return}
  // Ne jamais inventer un prix ni conclure si le modèle enfreint les limites.
  n.status='review';n.error='Décision SELLER hors limites économiques ; aucune transaction.';
  history(n,'broker','reject',null,`Décision du modèle refusée : ${m.action}, ${m.price??'-'} CR (plancher ${floor}).`);
 }
 async function negotiate(input){
  if(negotiating)throw bad('Une négociation est déjà en cours',409);
  const skill=String(input?.skill||'');const offer=marketState().offers.find(o=>o.skill===skill&&o.agentId==='seller'&&o.operational);
  if(!offer)throw bad('Compétence non négociable actuellement');
  if(state.negotiations.length>=150)throw bad('Limite de négociations atteinte',409);
  const price=Number(input?.price);if(!Number.isSafeInteger(price)||price<1||price>100)throw bad('Offre entière entre 1 et 100 CR');
  const strategy=String(input?.strategy||'prudent');if(!STRATEGIES[strategy])throw bad('Stratégie inconnue');
  const buyerMax=Number(input?.buyerMax??15);if(!Number.isSafeInteger(buyerMax)||buyerMax<=1||buyerMax>100)throw bad('Budget BUYER invalide');
  if(price+1>buyerMax)throw bad('Offre et commission dépassent le budget BUYER');
  const n={id:id(),skill,agentId:'seller',at:stamp(),buyerPrice:price,currentOffer:price,sellerPrice:offer.price,listPrice:offer.price,fee:1,buyerMax,strategy,reputation:evidence(skill),status:'thinking',round:1,history:[],engine:'ollama'};
  state.negotiations.push(n);history(n,'buyer','offer',price,'Proposition initiale de BUYER');save();
  negotiating=true;
  try{const m=await decide({role:'seller',session:clone(n),url:ollamaUrl,model:ollamaModel});applySeller(n,m)}
  catch(e){n.status='review';n.error=e.message;history(n,'broker','reject',null,`Inférence non validée : ${e.message}`)}
  finally{negotiating=false;save()}
  return n;
 }
 async function advance(input){
  if(negotiating)throw bad('Une négociation est déjà en cours',409);
  const n=state.negotiations.find(x=>x.id===input?.negotiationId);if(!n)throw bad('Négociation introuvable',404);
  if(n.engine!=='ollama'||n.status!=='countered')throw bad('Cette négociation ne peut pas avancer',409);
  if(n.round>=4)throw bad('Limite de quatre tours atteinte',409);
  negotiating=true;
  try{
   n.status='thinking';save();
   const buyer=await decide({role:'buyer',session:clone(n),url:ollamaUrl,model:ollamaModel});
   if(buyer.action==='accept'&&n.sellerPrice+n.fee<=n.buyerMax){n.status='accepted';n.agreedPrice=n.sellerPrice;history(n,'buyer','accept',n.agreedPrice,buyer.reason)}
   else if(buyer.action==='reject'){n.status='rejected';history(n,'buyer','reject',null,buyer.reason)}
   // "counter" au tarif exact demandé par SELLER signifie que BUYER accepte ce prix.
   else if(buyer.action==='counter'&&buyer.price===n.sellerPrice&&buyer.price+n.fee<=n.buyerMax){
    n.status='accepted';n.agreedPrice=n.sellerPrice;
    history(n,'buyer','accept',n.agreedPrice,`Offre de ${buyer.price} CR équivalente au prix demandé (contre-offre interprétée comme acceptation). ${buyer.reason}`);
   }
   // BUYER peut maintenir son offre, sans être forcé à céder un crédit à chaque tour.
   else if(buyer.action==='counter'&&Number.isSafeInteger(buyer.price)&&buyer.price>=n.currentOffer&&buyer.price<n.sellerPrice&&buyer.price+n.fee<=n.buyerMax){
    n.currentOffer=buyer.price;n.round++;history(n,'buyer','counter',buyer.price,buyer.reason);
    const seller=await decide({role:'seller',session:clone(n),url:ollamaUrl,model:ollamaModel});applySeller(n,seller);
   }else{
    n.status='review';
    const reason=buyer.action==='counter'&&Number.isSafeInteger(buyer.price)&&buyer.price+n.fee>n.buyerMax
     ?`Dépassement du budget : ${buyer.price} + ${n.fee} CR de commission > ${n.buyerMax} CR`
     :`Décision BUYER non applicable : ${buyer.action}${buyer.price!==null?` à ${buyer.price} CR`:''} (offre courante ${n.currentOffer}, prix vendeur ${n.sellerPrice}, budget ${n.buyerMax} commission incluse)`;
    n.error=reason;history(n,'buyer',buyer.action,buyer.price,buyer.reason);history(n,'broker','reject',null,reason);
   }
  }catch(e){n.status='review';n.error=e.message;history(n,'broker','reject',null,`Inférence non validée : ${e.message}`)}
  finally{negotiating=false;save()}
  return n;
 }
 function respond(input){const n=state.negotiations.find(x=>x.id===input?.negotiationId);if(!n)throw bad('Négociation introuvable',404);if(n.status!=='countered')throw bad('Négociation déjà clôturée',409);
  const accept=input?.accept===true;if(n.engine==='ollama'&&accept&&n.sellerPrice+n.fee>n.buyerMax)throw bad('Prix au-dessus du budget',409);
  n.status=accept?'accepted':'rejected';n.resolvedAt=stamp();if(accept)n.agreedPrice=n.sellerPrice;
  history(n,'buyer',accept?'accept':'reject',accept?n.sellerPrice:null,accept?'Validation humaine de la contre-offre':'Refus humain de la contre-offre');
  push('broker','seller',accept?`Accord de principe à ${n.sellerPrice} CR : aucune transaction comptable.`:'Négociation close sans accord.','mediation',n.id);save();return n;
 }
 function appeal(input){const c=state.campaigns.find(x=>x.id===input?.campaignId);if(!c)throw Object.assign(new Error('Campagne introuvable'),{httpStatus:404});if(state.appeals.some(a=>a.campaignId===c.id))throw Object.assign(new Error('Contestation déjà déposée pour cette campagne'),{httpStatus:409});
  const reason=typeof input?.reason==='string'?input.reason.trim().slice(0,400):'';if(reason.length<8)throw Object.assign(new Error('Motif de contestation requis (8 caractères minimum)'),{httpStatus:400});
  const appeal={id:id(),campaignId:c.id,agentId:c.agentId,skill:c.skill,at:stamp(),reason,outcome:'pending'};state.appeals.push(appeal);
  push('seller','auditor-01',`Je conteste la campagne ${c.id} : ${reason}`, 'appeal',appeal.id);
  // Replay indépendant de l'évaluation depuis les traces, sans intervention du vendeur.
  const mismatches=c.results.filter(r=>r.expected!==r.actual).length;
  appeal.outcome=mismatches===0?'rejected':'review_required';appeal.resolvedAt=stamp();appeal.response=mismatches===0?'Les traces ne montrent aucune erreur de classement. La contestation est rejetée ; un nouveau test reste possible.':`${mismatches} désaccord(s) constaté(s). Réexamen humain requis : aucune correction automatique de réputation.`;
  push('auditor-01','seller',appeal.response,'arbitration',appeal.id);save();return appeal;
 }
 return {stateView,certify,appeal,negotiate,advance,respond};
}
