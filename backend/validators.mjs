// Contrôleurs exécutables : pas de compétence LLM simulée comme validateur.
export function validateDataQuality(doc){
 const errors=[];
 if(!doc||typeof doc!=='object'||Array.isArray(doc))return {ok:false,errors:['Objet JSON requis']};
 if(!Array.isArray(doc.records)||!doc.records.length||doc.records.length>1000)return {ok:false,errors:['records : tableau non vide (max. 1000) attendu']};
 const ids=new Set();
 doc.records.forEach((r,i)=>{
  if(!r||typeof r!=='object'||Array.isArray(r)){errors.push(`records[${i}] : objet attendu`);return}
  if(typeof r.id!=='string'||!r.id.trim())errors.push(`records[${i}].id : texte requis`);
  else if(ids.has(r.id.trim()))errors.push(`records[${i}].id : doublon`);
  else ids.add(r.id.trim());
  if(typeof r.value!=='number'||!Number.isFinite(r.value))errors.push(`records[${i}].value : nombre fini requis`);
 });
 return {ok:errors.length===0,errors,fieldsChecked:['records[].id','records[].value','unicité id']};
}
export function validateJsonStrict(input){
 const errors=[];
 if(!input||typeof input!=='object'||Array.isArray(input))return {ok:false,errors:['Objet JSON attendu']};
 if(typeof input.client!=='string'||!input.client.trim())errors.push('client : texte attendu');
 if(!Number.isSafeInteger(input.facture)||input.facture<1)errors.push('facture : entier positif attendu');
 if(typeof input.montant!=='number'||!Number.isFinite(input.montant)||input.montant<0)errors.push('montant : nombre positif ou nul attendu');
 for(const k of Object.keys(input))if(!['client','facture','montant'].includes(k))errors.push(`champ additionnel non autorisé : ${k}`);
 return {ok:errors.length===0,errors,fieldsChecked:['client','facture','montant','champs supplémentaires']};
}
