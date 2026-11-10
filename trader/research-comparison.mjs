import {createHash} from 'node:crypto';
import {readFile,open,mkdir} from 'node:fs/promises';
import path from 'node:path';

const sha = v => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const tokens = s => new Set(String(s??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().match(/[a-z0-9]{3,}/g)??[]);
function overlap(a,b){
  const x=tokens(a),y=tokens(b);
  const union=new Set([...x,...y]);
  return union.size ? Number(([...x].filter(k=>y.has(k)).length/union.size).toFixed(4)) : null;
}
function check(r){
  if(r?.schemaVersion!==1 || !r.id || !r.snapshotDigest || !r.referenceDate || !r.source?.symbol || !r.analyst?.result || !r.skeptic?.result)throw new Error('Recherche invalide.');
  if(!Number.isFinite(r.analyst.result.expectedReturnPct)||!Number.isFinite(r.analyst.result.confidence))throw new Error('Prévision numérique invalide.');
}
export function compareResearch(a,b){
  check(a);check(b);
  if(a.id===b.id)throw new Error('Deux expériences distinctes sont nécessaires.');
  if(a.source.symbol!==b.source.symbol||a.referenceDate!==b.referenceDate||a.snapshotDigest!==b.snapshotDigest)throw new Error('Comparaison refusée : snapshot, symbole ou date différents.');
  const A=a.analyst.result,B=b.analyst.result;
  const same={direction:A.direction===B.direction,expectedReturnPct:A.expectedReturnPct===B.expectedReturnPct,confidence:A.confidence===B.confidence};
  const hypothesisSimilarity=overlap(A.thesis,B.thesis);
  const findings=[];
  if(Object.values(same).every(Boolean))findings.push({code:'IDENTICAL_NUMERIC_FORECAST',severity:'observation',description:'Direction, rendement et confiance identiques sur le même snapshot; ce constat ne démontre pas une copie.'});
  if(hypothesisSimilarity!==null&&hypothesisSimilarity>=0.75)findings.push({code:'HIGH_THESIS_WORD_OVERLAP',severity:'observation',description:'Recouvrement lexical élevé des thèses; ce score ne mesure ni qualité ni indépendance.'});
  return {schemaVersion:1,comparisonVersion:'1.0.0',kind:'research-repeat-comparison',symbol:a.source.symbol,referenceDate:a.referenceDate,snapshotDigest:a.snapshotDigest,inputs:[{researchId:a.id,researchDigest:sha(a)},{researchId:b.id,researchDigest:sha(b)}],metrics:{same,thesisWordJaccard:hypothesisSimilarity},findings,conclusion:'Comparaison descriptive, aucune conclusion automatique de copie, de biais ou de qualité scientifique.'};
}
export async function compareResearchFiles(fileA,fileB,{outDir='data/trader/comparisons'}={}){
  const a=JSON.parse(await readFile(fileA,'utf8'));
  const b=JSON.parse(await readFile(fileB,'utf8'));
  const result=compareResearch(a,b);
  await mkdir(outDir,{recursive:true,mode:0o700});
  const ids=result.inputs.map(x=>x.researchId).sort();
  const suffix=sha({ids,version:result.comparisonVersion}).slice(0,12);
  const file=path.join(outDir,`${result.symbol}-${result.referenceDate}-${suffix}-compare-v1.json`);
  const handle=await open(file,'wx',0o600);
  try{await handle.writeFile(JSON.stringify(result,null,2)+'\n');}finally{await handle.close();}
  return {result,file};
}
