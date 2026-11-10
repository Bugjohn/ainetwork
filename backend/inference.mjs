// Contrôles techniques et contractuels indépendants du modèle.
export const REQUIRED_ASSESS=['comparison','gaps_and_risks','budget','decision','tests'];
export function inspectAssessment(text){
  let parsed;
  try{parsed=JSON.parse(text)}catch{return {complete:false,missing:[...REQUIRED_ASSESS],reason:'Réponse non JSON',decision:null}}
  if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return {complete:false,missing:[...REQUIRED_ASSESS],reason:'Structure incorrecte',decision:null};
  const nonempty=(v)=>typeof v==='string'&&v.trim().length>=12;
  const missing=[];
  if(!nonempty(parsed.comparison))missing.push('comparison');
  if(!nonempty(parsed.gaps_and_risks))missing.push('gaps_and_risks');
  if(!nonempty(parsed.budget))missing.push('budget');
  if(!['ATTRIBUER','DEMANDER DES PREUVES','REFUSER'].includes(parsed.decision))missing.push('decision');
  if(!Array.isArray(parsed.tests)||parsed.tests.length!==2||parsed.tests.some(t=>!nonempty(t)))missing.push('tests');
  return {complete:missing.length===0,missing,reason:missing.length?'Exigences manquantes':'Structure complète (exactitude non certifiée)',decision:parsed.decision||null,parsed};
}
export function inspectFreeText(text){
  return {complete:null,missing:[],reason:'Complétude non vérifiable automatiquement sur une réponse libre',decision:null};
}
export async function callOllama({url,model,prompt,structured=false,onProgress=()=>{},timeoutMs=90000,maxChars=14000}){
 const controller=new AbortController();const started=Date.now();const timeout=setTimeout(()=>controller.abort(),timeoutMs);
 let result='',doneSeen=false,doneReason=null,stats={},chunks=0;
 try{
  const endpoint=new URL('/api/chat',url);
  if(!['127.0.0.1','localhost','::1'].includes(endpoint.hostname))throw new Error('OLLAMA_URL doit être local');
  const system=structured
   ? 'Tu es Analyste-01, évaluateur indépendant. Retourne UNIQUEMENT un objet JSON valide avec EXACTEMENT les champs comparison (texte), gaps_and_risks (texte), budget (texte), decision (ATTRIBUER, DEMANDER DES PREUVES ou REFUSER), tests (tableau de exactement deux chaînes). Évalue selon les preuves disponibles, n’invente pas de tests réalisés. Si les données sont insuffisantes, indique-le explicitement. Réponds en français. Ne confonds pas compétence non démontrée et compétence absente.'
   : 'Tu es Analyste-01 dans AINETWORK. Réponds uniquement à la mission actuelle, en français, de façon concise et factuelle. Ne prétends pas avoir exécuté de tests non réalisés. Tu ne disposes pas d’outils. Énonce les limites des preuves disponibles.';
  const response=await fetch(endpoint,{method:'POST',signal:controller.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify({model,stream:true,think:false,keep_alive:'5m',...(structured?{format:'json'}:{}),options:{num_predict:structured?850:700,temperature:0.2},messages:[{role:'system',content:system},{role:'user',content:prompt}]})});
  if(!response.ok)throw new Error(`Ollama HTTP ${response.status} : ${(await response.text()).slice(0,250)}`);
  if(!response.body)throw new Error('Flux Ollama vide');
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='';
  const consume=(line)=>{if(!line.trim())return;const item=JSON.parse(line);if(item.error)throw new Error(String(item.error));
   if(doneSeen)throw new Error('Données reçues après la fin de génération');
   const fragment=item.message?.content||'';if(typeof fragment!=='string')throw new Error('Fragment invalide');
   result+=fragment;chunks++;if(result.length>maxChars)throw new Error('Réponse trop longue');
   if(item.done){doneSeen=true;doneReason=item.done_reason||null;stats={prompt_eval_count:item.prompt_eval_count??null,eval_count:item.eval_count??null,total_duration:item.total_duration??null};}
   onProgress(result);
  };
  while(true){const {done,value}=await reader.read();if(done)break;buffer+=decoder.decode(value,{stream:true});let pos;while((pos=buffer.indexOf('\n'))>=0){consume(buffer.slice(0,pos));buffer=buffer.slice(pos+1)}}
  buffer+=decoder.decode();if(buffer.trim())consume(buffer);
  const tech={doneSeen,doneReason,stats,durationMs:Date.now()-started,chunks,chars:result.length};
  if(!doneSeen)return {status:'interrupted',reason:'Fin du flux sans message done:true',text:result,tech};
  if(doneReason&&doneReason!=='stop')return {status:'interrupted',reason:`Arrêt de génération : ${doneReason}`,text:result,tech};
  if(!result.trim())return {status:'interrupted',reason:'Réponse vide',text:result,tech};
  const validation=structured?inspectAssessment(result):inspectFreeText(result);
  return {status:validation.complete===false?'partial':validation.complete===true?'complete':'unverified',reason:validation.reason,text:result,tech,validation};
 }catch(e){return {status:'interrupted',reason:controller.signal.aborted?`Délai dépassé (${Math.round(timeoutMs/1000)} s)`:(e?.message||String(e)),text:result,tech:{doneSeen,doneReason,stats,durationMs:Date.now()-started,chunks,chars:result.length}};
 }finally{clearTimeout(timeout)}
}
