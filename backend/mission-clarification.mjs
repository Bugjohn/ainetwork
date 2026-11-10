// Faits contractualisables, jamais extrapolés depuis une question du vendeur.
export function missionDossier({skill,description}){
 const known=skill==='validate-json'?{
  requiredFields:[{name:'client',type:'texte non vide'},{name:'facture',type:'entier'},{name:'montant',type:'nombre fini'}],
  check:'Présence et type de ces trois champs, signalement des erreurs',
  additionalFields:'La demande ne précise aucune interdiction ; ne pas supposer qu’ils sont requis ou interdits',
  negativeAmounts:'La demande ne précise aucune interdiction ; ne pas supposer qu’ils sont requis ou interdits',
  exhaustiveInspection:'Non demandée : seuls les trois champs désignés doivent être contrôlés',
  pilotScope:'Essai limité sur UN document JSON ; les trois champs désignés sont à contrôler',
  sampleDocument:'inconnu : aucune pièce de test client n’a été fournie au laboratoire',
  deadline:'inconnue : aucun délai communiqué'
 }:{};
 return {skill,request:description,known,source:'Demande du BUYER et périmètre explicite du skill; absence de mention ≠ autorisation contractuelle supplémentaire'};
}
export function resolveClarification(question,dossier){
 const q=String(question||'').toLowerCase();
 // Répondre à une seule catégorie à la fois, ne jamais fabriquer un échantillon ou un délai.
 if(/document.*(disponible|fourni|existe|déjà)|(?:exemple|échantillon|fichier).*(?:disponible|fourni|existe)|(?:besoin|fournir).*document/.test(q))
  return {status:'unknown',topic:'sampleDocument',reason:'Aucun document JSON de test n’a été communiqué ; le commanditaire doit indiquer s’il en fournit un.'};
 if(/délai|deadline|quand|date limite/.test(q))return {status:'unknown',topic:'deadline',reason:'Aucun délai explicite dans la demande.'};
 if(dossier.skill==='validate-json'){
  if(/additionnel|supplémentaire|négatif/.test(q))
   return {status:'known',topic:'constraints',answer:'La demande initiale ne précise ni obligation ni interdiction des champs supplémentaires ou des montants négatifs ; ne pas inventer cette contrainte. Une exigence contractuelle supplémentaire nécessite confirmation du BUYER.'};
  if(/champ|client|facture|montant|partie|périmètre|contr[oô]l|vérifi/.test(q))
   return {status:'known',topic:'requiredFields',answer:'Contrôler la présence et le type de client (texte non vide), facture (entier), montant (nombre fini). Signaler les champs invalides. Pour l’essai : un seul document JSON, mêmes trois contrôles. Aucun autre champ n’est requis.'};
 }
 return {status:'unknown',topic:'other',reason:'La demande et le dossier de mission ne permettent pas de répondre sans supposition.'};
}
export function validateClarificationAnswer(answer){
 if(typeof answer!=='string'||answer.trim().length<3||answer.length>650)throw Error('Réponse de clarification requise (3 à 650 caractères)');
 return answer.trim();
}
