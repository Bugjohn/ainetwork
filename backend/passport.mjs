import fs from 'node:fs';
import path from 'node:path';
// Read-only observed evidence; zero missions means no history, not a poor score.
export function passports({dataDir,market}){
 let campaigns=[];
 const file=path.join(dataDir,'trust.json');
 if(fs.existsSync(file)){
  try{const state=JSON.parse(fs.readFileSync(file,'utf8'));campaigns=Array.isArray(state.campaigns)?state.campaigns:[]}catch{campaigns=[]}
 }
 return (market.offers||[]).map(offer=>{
  const previous=campaigns.filter(x=>x.agentId===offer.agentId&&x.skill===offer.skill);
  const last=previous.at(-1)||null;
  const contracted=(market.contracts||[]).filter(c=>c.sellerId===offer.agentId&&c.offerId===offer.id);
  const completed=contracted.filter(c=>c.status==='completed');
  return {agentId:offer.agentId,offerId:offer.id,skill:offer.skill,scope:offer.description,
   campaign:last?{id:last.id,at:last.at,passed:last.passed,total:last.total,status:last.status,scope:last.scope,mechanism:last.mechanism}:null,
   campaignCount:previous.length,completedMissions:completed.length,observedContracts:contracted.length,
   reliability:contracted.length?{completed:completed.length,total:contracted.length}:null,
   warning:'Campagnes locales limitées à leurs jeux de tests. Aucun score global ni certificat externe revendiqué.'};
 });
}
export function publicEvidence(passport){
 if(!passport)return {tests:null,certification:'non_testé',completedMissions:0,observedContracts:0};
 return {tests:passport.campaign?{passed:passport.campaign.passed,total:passport.campaign.total,at:passport.campaign.at,campaignId:passport.campaign.id}:null,
 certification:passport.campaign?.status==='passed'?'épreuve_locale_réussie':passport.campaign?'épreuve_locale_échouée':'non_testé',
 completedMissions:passport.completedMissions,observedContracts:passport.observedContracts,
 reliability:passport.reliability,scope:passport.scope,warning:passport.warning};
}
