import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,readFile } from 'node:fs/promises';
import os from 'node:os';import path from 'node:path';
import {auditResearch,auditResearchFile} from '../trader/scientific-auditor.mjs';
const example=()=>({schemaVersion:1,id:'research-1',referenceDate:'2026-11-10',source:{symbol:'NVDA',quality:{status:'PROVISIONAL'},metrics:{close:168.89,sma20:206.18,volume:424954776,avgVolume20:154346208.8,return5Sessions:-.1829}},analyst:{result:{direction:'bullish',expectedReturnPct:0.15,confidence:.75,thesis:'Le SMA20 supérieur au cours actuel soutient une tendance haussière. Les volumes sont en hausse, ce qui soutient une continuation de la hausse.',risks:'Ajustements non vérifiés.'}},skeptic:{result:{verdict:'challenge',reasoning:'Le SMA20 est supérieur au cours actuel, ce qui semble soutenir la thèse haussière.',alternativeHypothesis:'Une baisse est possible.',objections:['Le rendement historique sur 5 séances est négatif.']}}});
test('capture une mauvaise justification SMA chez ANALYST ET SKEPTIC',()=>{const a=auditResearch(example());assert.deepEqual(a.findings.filter(x=>x.code==='SMA_ABOVE_CLOSE_BULLISH_JUSTIFICATION').map(x=>x.agent),['ANALYST','SKEPTIC']);});
test('volume seul ne prouve pas la hausse',()=>{assert.ok(auditResearch(example()).findings.some(x=>x.code==='VOLUME_DIRECTION_NOT_ESTABLISHED'));});
test('les métriques sont recalculées sans LLM',()=>{const a=auditResearch(example());assert.equal(a.facts.closeVsSma20Pct,Number(((168.89/206.18-1)*100).toFixed(4)));assert.equal(a.facts.return5SessionsPct,-18.29);});
test('une prévision baissière avec rendement positif est contradictoire',()=>{const r=example();r.analyst.result.direction='bearish';assert.ok(auditResearch(r).findings.some(x=>x.code==='DIRECTION_RETURN_CONFLICT'));});
test('données provisoires ne deviennent pas validées',()=>{assert.equal(auditResearch(example()).facts.quality,'PROVISIONAL');assert.ok(auditResearch(example()).findings.some(x=>x.code==='MARKET_NOT_VALIDATED'));});
test('pas de faux diagnostic systématique quand la phrase est prudente',()=>{const r=example();r.source.quality.status='VALIDATED';r.analyst.result.thesis='Le SMA20 est supérieur au cours, ce qui est une information descriptive.';r.skeptic.result.reasoning='Le rendement récent est négatif, mais un rebond demeure possible.';assert.equal(auditResearch(r).findings.length,0);});
test('audit rejette entrée invalide',()=>assert.throws(()=>auditResearch({}),/invalide/));
test('signature de l\'enregistrement détecte des modifications',()=>{const r=example();const x=auditResearch(r).researchDigest;r.analyst.result.thesis+=' changé';assert.notEqual(auditResearch(r).researchDigest,x);});
test('journal séparé non écrasable et recherche intacte', async()=>{const {writeFile}=await import('node:fs/promises');const dir=await mkdtemp(path.join(os.tmpdir(),'ain-aud-'));const f=path.join(dir,'r.json');const contents=JSON.stringify(example());await writeFile(f,contents);const {file}=await auditResearchFile(f,{outDir:path.join(dir,'audit')});assert.ok(JSON.parse(await readFile(file,'utf8')).summary);await assert.rejects(()=>auditResearchFile(f,{outDir:path.join(dir,'audit')}),{code:'EEXIST'});assert.equal(await readFile(f,'utf8'),contents);});

test('pas de faux positif sur une phrase constatant une tendance descendante',()=>{
  const r=example();
  r.analyst.result.thesis='Données descriptives seulement.';
  r.skeptic.result.reasoning='Le SMA20 est supérieur au cours actuel, mais le rendement négatif sur 5 sessions indique une tendance descendante.';
  assert.equal(auditResearch(r).findings.filter(x=>x.agent==='SKEPTIC' && x.code==='SMA_ABOVE_CLOSE_BULLISH_JUSTIFICATION').length,0);
});
test('la formulation haussière trompeuse reste détectée',()=>{
  const r=example();
  r.skeptic.result.reasoning='L’analyse propose une tendance ascensionnelle avec SMA20 supérieur au cours actuel, ce qui semble soutenir la thèse.';
  assert.ok(auditResearch(r).findings.some(x=>x.agent==='SKEPTIC' && x.code==='SMA_ABOVE_CLOSE_BULLISH_JUSTIFICATION'));
});
test('audit versionné séparément sans écraser les audits historiques',async()=>{
  const {writeFile}=await import('node:fs/promises');
  const dir=await mkdtemp(path.join(os.tmpdir(),'ain-aud-ver-'));
  const f=path.join(dir,'r.json');
  await writeFile(f,JSON.stringify(example()));
  const {file,audit}=await auditResearchFile(f,{outDir:path.join(dir,'audit')});
  assert.ok(file.endsWith('-audit-v1_1.json'));
  assert.equal(audit.auditVersion,'1.1.0');
});
