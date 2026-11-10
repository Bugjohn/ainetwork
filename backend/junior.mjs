// Junior validator: independent local implementation; no LLM or fake test output.
export function validateJuniorJson(doc){
 const errors=[];
 if(!doc||typeof doc!== 'object'||Array.isArray(doc))return {ok:false,errors:['objet JSON requis'],fieldsChecked:[]};
 if(typeof doc.client!=='string'||doc.client.trim().length===0)errors.push('client : texte non vide requis');
 if(!Number.isSafeInteger(doc.facture))errors.push('facture : entier sûr requis');
 if(typeof doc.montant!=='number'||!Number.isFinite(doc.montant))errors.push('montant : nombre fini requis');
 return {ok:errors.length===0,errors,fieldsChecked:['client','facture','montant'],scope:'Trois champs requis, autres champs permis, montant négatif permis'};
}
