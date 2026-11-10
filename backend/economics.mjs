// AINETWORK: arithmetic is authoritative, motives are agent claims, never proofs.
export function economicEnvelope({profile,offer,budget,commission=1}){
 const floor=profile.floor,catalogue=offer.price,available=budget-commission;
 const ceiling=Math.min(catalogue,available);
 const feasible=[floor,catalogue,available,budget,commission].every(Number.isSafeInteger)&&floor>=0&&catalogue>=floor&&commission>=0&&available>=floor;
 return {floor,catalogue,budget,commission,available,ceiling,feasible,feasibleRange:feasible?[floor,ceiling]:null};
}
const financialCategories=new Set(['budget_insufficient','floor_unreachable','financial_constraint']);
function textClaimsFinancialImpossibility(reason){
 const r=String(reason||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 // Deliberately conservative: explicit claims of insufficient budget/price, not vague business language.
 return /(?:budget|fonds|financ(?:ement|es)?|moyens|plancher|prix minimum|seuil de rentabilite)/.test(r)&&
 /(?:inferieur|insuffisan|ne permet pas|ne couvre pas|impossib|trop faible|trop bas|hors budget|depasse (?:le |mon )?budget|sans possibilite)/.test(r);
}
export function evaluateSellerDecision({decision,profile,offer,budget,commission=1}){
 const facts=economicEnvelope({profile,offer,budget,commission});const issues=[];let level='consistent';
 const reasonCode=decision.reasonCode||null;const claim=financialCategories.has(reasonCode)||textClaimsFinancialImpossibility(decision.reason);
 if(decision.action==='decline'){
  if(facts.feasible){
   if(claim){level='warning';issues.push(`Contradiction financière : prix autorisé de ${facts.floor} à ${facts.ceiling} CR, budget disponible ${facts.available} CR. Le refus est conservé.`)}
   else{level='free_choice';issues.push('Refus libre alors qu’une offre est possible. Justification déclarative non certifiée.');}
  }else{issues.push('Aucune proposition économiquement faisable avec les contraintes indiquées.');}
 }else if(decision.action==='bid'){
  if(!Number.isSafeInteger(decision.price)||!facts.feasible||decision.price<facts.floor||decision.price>facts.ceiling){level='invalid';issues.push(`Offre hors limites : intervalle ${facts.feasible?facts.floor+'–'+facts.ceiling:'vide'} CR.`)}
  else if(claim){level='warning';issues.push('Offre recevable mais justification financière contradictoire avec les contraintes.');}
  else issues.push('Offre recevable. Le motif reste une déclaration de l’agent.');
 }else{level='invalid';issues.push('Action non reconnue.');}
 return {level,facts,issues,reasonCode,financialClaimDetected:claim,checkedBy:'broker-rules-v2',note:'Calculs déterministes ; détection de contradictions explicites. Une absence d’alerte ne prouve pas la justesse de la motivation.'};
}
export function evaluateBuyerDecision({decision,bids,budget,commission=1}){
 const available=budget-commission;let level='consistent',issues=[];
 if(decision.action==='select'){
  const chosen=bids.find(b=>b.action==='bid'&&b.offerId===decision.offerId);
  if(!chosen||chosen.price>available){level='invalid';issues.push('Sélection inconnue ou supérieure au budget disponible.')}else issues.push('Sélection recevable au regard du prix et du budget.');
 }else if(decision.action==='decline'){
  if(bids.some(b=>b.action==='bid'&&b.price<=available)){level='free_choice';issues.push('Refus autorisé malgré des offres recevables.')}else issues.push('Aucune offre recevable.');
 }else{level='invalid';issues.push('Action non reconnue.');}
 return {level,facts:{budget,commission,available,offers:bids.filter(b=>b.action==='bid').map(b=>({agentId:b.agentId,price:b.price,offerId:b.offerId}))},issues,checkedBy:'broker-rules-v2',note:'Les justifications verbales sont des déclarations, pas une preuve de raisonnement.'};
}
