// Contrôles interprétables et conservateurs des justifications par rôle.
// Ne remplace pas un audit sémantique : signale seulement les indices explicites.
const clean=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const buyerCodes=new Set(['price','quality','scope','risk','evidence','strategic','other']);
const sellerCodes=new Set(['strategic','capacity','risk','scope','budget_insufficient','floor_unreachable','other']);
export function evaluateRoleDecision({role,decision,context={}}){
 const reason=clean(decision.reason),code=decision.reasonCode||null,alerts=[],observations=[];
 if(role==='buyer'){
  if(code&&!buyerCodes.has(code))alerts.push(`Motif de décision BUYER inconnu : ${code}.`);
  if(/(?:strategie|marge|rentabilite|plancher|interets?)\s+(?:prudente?\s+)?(?:du|de la|des)\s+vendeur|(?:proteger|preserver|maintenir)\s+(?:les?\s+)?marges?\s+(?:du|des)\s+vendeur/.test(reason)){
   alerts.push('La justification de BUYER invoque principalement les objectifs économiques du vendeur : vérifier le point de vue de l’acheteur.');
  }
  if(decision.action==='decline'&&/^(?:je )?(?:choisis|selectionne|accepte)\s+(?:l.offre|le prix)/.test(reason))alerts.push('Refus BUYER accompagné d’une justification indiquant une acceptation.');
  if(decision.action==='select'&&/^(?:je )?(?:refuse|rejette|decline)\s+(?:l.offre|le prix)/.test(reason))alerts.push('Sélection BUYER accompagnée d’une justification indiquant un refus.');
  if(decision.action==='decline'&&context.affordableOffers>0)observations.push('Refus autorisé : des offres financièrement recevables existent.');
  if(decision.action==='select')observations.push('Une sélection doit correspondre à une offre recevable : contrôle financier séparé.');
 }else if(role==='seller'){
  if(code&&!sellerCodes.has(code))alerts.push(`Motif de décision SELLER inconnu : ${code}.`);
  if(decision.action==='decline'&&code==='scope')observations.push('Incompatibilité de périmètre déclarée, non vérifiée automatiquement : comparer la demande au contrat de compétence.');
  if(decision.action==='decline')observations.push('Le refus stratégique demeure libre, même lorsqu’une offre est économiquement possible.');
 }
 return {role,level:alerts.length?'warning':'unverified',alerts,observations,reasonCode:code,checkedBy:'role-audit-v1',note:'Détection de signaux lexicaux explicites ; une alerte ne prouve pas une mauvaise intention, et aucune alerte ne prouve la cohérence.'};
}
