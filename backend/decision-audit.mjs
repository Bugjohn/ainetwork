// The observable rationale is a claim, never hidden model reasoning.
const normal=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
const saysOutOfRange=r=>/hors (?:de |du |des |l.)?(?:intervalle|plage|fourchette|bornes|limites|perimetre acceptable)|depasse (?:le |la |les )?(?:plafond|limite|intervalle|perimetre)|inferieur (?:au |a la )?(?:plancher|seuil)/.test(r);
export function buyerPublicOffers(bids){return bids.filter(b=>b.action==='bid').map(b=>({offerId:b.offerId,agentId:b.agentId,price:b.price,scope:b.scope,contractKind:b.contractKind||'full',competenceEvidence:b.competenceEvidence||{certification:'non_testé',tests:null,completedMissions:0,observedContracts:0}}));}
export function auditDecision({role,decision,economic,offer,bids=[],budget}){
 const r=normal(decision.reason),issues=[],facts={};
 if(role==='seller'){
  facts.floor=economic.floor;facts.catalogue=offer.price;facts.available=economic.available;
  if(/\b(euro|euros|dollar|dollars)\b/.test(r))issues.push('Devise étrangère mentionnée : le marché utilise des CR.');
  // Ne pas transformer 'proche du catalogue' ou 'au niveau du catalogue' en égalité mathématique.
  // Seule une égalité explicite, chiffrée et incontestable peut déclencher une objection.
  if(decision.action==='bid'&&decision.price!==offer.price&&
     /(?:exactement|strictement|egal a|identique a)\s+(?:mon |au |du )?(?:prix de )?catalogue/.test(r))
   issues.push(`L’offre ${decision.price} CR n’est pas exactement égale au catalogue ${offer.price} CR.`);
  if(decision.action==='decline'&&economic.feasible&&['budget_insufficient','floor_unreachable'].includes(decision.reasonCode))issues.push('Motif financier impossible : intervalle réalisable calculé par le Broker.');
  if(decision.action==='decline'&&decision.reasonCode==='scope')issues.push('Incompatibilité de périmètre déclarée, mais sans preuve : à vérifier sur le contrat de compétence.');
  if(decision.action==='decline'&&economic.feasible&&saysOutOfRange(r)&&/\b(?:prix|tarif|montant|floor|plancher|catalogue|cr)\b/.test(r))issues.push(`Confusion entre prix et périmètre : intervalle de prix inclusif [${economic.floor},${economic.ceiling}] CR, budget disponible ${economic.available} CR.`);
  if(decision.action==='bid'&&decision.price===offer.price&&/inferieur.{0,32}(?:catalogue|prix de catalogue)|(?:catalogue|prix de catalogue).{0,32}moins/.test(r))issues.push(`Prix annoncé comme inférieur au catalogue alors que l'offre et le catalogue sont tous deux à ${offer.price} CR.`);
 }else{
  facts.budget=budget;facts.available=budget-1;facts.offers=buyerPublicOffers(bids);
  if(/\b(?:mon|notre) (?:prix de )?catalogue\b|\b(?:mon|notre) (?:seuil de vente|prix plancher)\b|(?:mes|nos) marges|(?:preserver|proteger) (?:les |mes |nos )?marges/.test(r))issues.push('BUYER s’attribue un objectif ou une contrainte de vendeur.');
  if(/\b(euro|euros|dollar|dollars)\b/.test(r))issues.push('Devise incohérente : les offres sont libellées en CR.');
  if(decision.action==='decline'&&decision.reasonCode==='price'&&bids.some(b=>b.action==='bid'&&b.price<=budget-1))issues.push('Refus pour prix : une offre est sous budget ; autre préférence possible mais à expliciter.');
  if(decision.action==='decline'&&/(?:depasse|superieur|hors budget)/.test(r)&&bids.some(b=>b.action==='bid'&&b.price+1<=budget))issues.push(`Affirmation budgétaire contradictoire : offre recevable avec commission comprise dans ${budget} CR.`);
 }
 return {level:issues.length?'warning':'unverified',issues,facts,checkedBy:'semantic-audit-v1',note:'Contrôle de contradictions explicites : ne valide ni la vérité du motif ni le raisonnement interne.'};
}
export function experimentSummary(experiments){return experiments.slice(-60).map(e=>({id:e.id,at:e.at,skill:e.skill,budget:e.budget,status:e.status,chosenAgent:e.chosen?.agentId||null,chosenPrice:e.chosen?.price??null,validBids:e.bids?.filter(b=>b.action==='bid').length||0,declines:e.bids?.filter(b=>b.action==='decline').length||0,semanticWarnings:e.trace?.filter(t=>t.action==='semantic_check'&&t.semanticAudit?.level==='warning').length||0}));}
