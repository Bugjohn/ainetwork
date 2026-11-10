import { createHash } from 'node:crypto';
import { readFile, mkdir, open } from 'node:fs/promises';
import path from 'node:path';

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const round = (n, decimals=4) => Number(n.toFixed(decimals));
const pct = n => `${round(n*100, 2)} %`;
const norm = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const contains = (s, regex) => regex.test(norm(s));
const evidence = (code, severity, claim, why, facts) => ({code,severity,claim,why,facts});
// Règles lexicales volontairement étroites : ne pas confondre « SMA sous le prix »
// et « prix sous le SMA ». Une relation non reconnue est laissée en revue humaine.
function inverseClaims(text, facts){
  const t=norm(text).replace(/[’']/g,"'").replace(/\s+/g,' ');
  // Relation lue avec l'ordre sujet > opérateur > objet.
  const smaFirst = /\bsma\s*20\b(?:\s+\w+){0,5}\s+(?:en\s+dessous|au-dessous|inferieur|plus\s+bas)(?:\s+\w+){0,5}\s+(?:du\s+)?(?:prix|cours|cloture)/;
  const priceFirst = /\b(?:prix|cours|cloture)(?:\s+\w+){0,5}\s+(?:au-dessus|superieur|plus\s+haut)(?:\s+\w+){0,5}\s+(?:du\s+)?sma\s*20\b/;
  const smaAbove = /\bsma\s*20\b(?:\s+\w+){0,5}\s+(?:au-dessus|superieur|plus\s+haut)(?:\s+\w+){0,5}\s+(?:du\s+)?(?:prix|cours|cloture)/;
  const priceBelow = /\b(?:prix|cours|cloture)(?:\s+\w+){0,5}\s+(?:en\s+dessous|au-dessous|inferieur|plus\s+bas)(?:\s+\w+){0,5}\s+(?:du\s+)?sma\s*20\b/;
  const out=[];
  if(facts.sma20>facts.close && (smaFirst.test(t)||priceFirst.test(t))){
    out.push(['SMA_RELATION_INVERTED','Le SMA20 est au-dessus du cours, et non en dessous.']);
  }
  if(facts.sma20<facts.close && (smaAbove.test(t)||priceBelow.test(t))){
    out.push(['SMA_RELATION_INVERTED','Le SMA20 est en dessous du cours, et non au-dessus.']);
  }
  // Volume « faible » interprété uniquement comme comparaison à la moyenne 20 séances.
  // Les descriptions de liquidité ou de contexte sectoriel ne sont pas classées ici.
  if(facts.volumeRatio20!==null && facts.volumeRatio20>=1.2 && /\bvolumes?\s+(?:sont\s+|est\s+)?(?:tres\s+)?faibles?\b/.test(t)){
    out.push(['VOLUME_LEVEL_INVERTED','Le volume de cette séance dépasse la moyenne des 20 dernières séances.']);
  }
  if(facts.volumeRatio20!==null && facts.volumeRatio20<=0.8 && /\bvolumes?\s+(?:sont\s+|est\s+)?(?:tres\s+)?(?:eleves?|forts?|importants?)\b/.test(t)){
    out.push(['VOLUME_LEVEL_INVERTED','Le volume de cette séance est inférieur à sa moyenne sur 20 séances.']);
  }
  return out;
}

/** Examine des assertions explicites. Une absence de drapeau ne certifie PAS un raisonnement. */
export function auditResearch(record) {
  if (!record || record.schemaVersion !== 1 || !record.source?.metrics || !record.analyst?.result || !record.skeptic?.result) {
    throw new Error('Rapport de recherche J1.3 invalide.');
  }
  const m = record.source.metrics;
  for(const key of ['close','sma20','volume','avgVolume20','return5Sessions']) {
    if(!Number.isFinite(m[key])) throw new Error(`Métrique manquante : ${key}`);
  }
  if (m.close <= 0 || m.sma20 <= 0 || m.avgVolume20 < 0 || m.volume < 0) throw new Error('Métriques incohérentes.');
  const facts = {
    referenceDate: record.referenceDate,
    close: m.close,
    sma20: m.sma20,
    closeVsSma20Pct: round((m.close/m.sma20 - 1)*100),
    return5SessionsPct: round(m.return5Sessions*100),
    volume: m.volume,
    avgVolume20: m.avgVolume20,
    volumeRatio20: m.avgVolume20 > 0 ? round(m.volume/m.avgVolume20) : null,
    quality: record.source.quality?.status ?? 'UNKNOWN',
  };
  const a = record.analyst.result, s = record.skeptic.result;
  const reports = [];
  const sections = [
    {agent:'ANALYST', text:`${a.thesis ?? ''}\n${a.risks ?? ''}`},
    {agent:'SKEPTIC', text:`${s.reasoning ?? ''}\n${s.alternativeHypothesis ?? ''}\n${Array.isArray(s.objections)?s.objections.join('\n'):''}`}
  ];
  // Deliberately limited patterns: we're testing specific claims found in J1.3, not pretending to understand every sentence.
  for(const {agent,text} of sections){
    const lines = text.split(/\n|(?<=[.!?])\s+/).filter(Boolean);
    for(const line of lines){
      const t = norm(line);
      for(const [code,why] of inverseClaims(line,facts)){
        reports.push({agent,...evidence(code,'error',line,why,facts)});
      }
      const smaMention = /\bsma\s*20\b|\bmoyenne mobile\b/.test(t);
      const above = /\b(superieur|au-dessus|plus haut)\b/.test(t);
      const below = /\b(inferieur|en-dessous|plus bas)\b/.test(t);
      const closeMention = /\b(cours|prix|cloture|actuel)\b/.test(t);
      // Un terme de tendance baissière ne doit pas déclencher une alerte haussière.
      // Les formulations ambiguës restent hors du champ de cette règle ciblée.
      const explicitBullish = /\b(ascensionnelle|haussiere|hausse|continuation de la hausse)\b/.test(t);
      const bullishSupport = explicitBullish && !/\b(pas|aucun|ne|ni)\s+(?:\w+\s+){0,4}(?:soutient|confirme|prouve|indique)\b/.test(t);
      if(smaMention && closeMention && above && m.sma20 > m.close && bullishSupport){
        reports.push({agent,...evidence('SMA_ABOVE_CLOSE_BULLISH_JUSTIFICATION','warning',line,'Le SMA20 supérieur au cours montre que le cours est sous sa moyenne : ce seul fait ne justifie pas une tendance haussière.',facts)});
      }
      if(smaMention && closeMention && below && m.sma20 < m.close && /\b(baissier|baisse|descendante|faiblesse)\b/.test(t)){
        reports.push({agent,...evidence('SMA_BELOW_CLOSE_BEARISH_JUSTIFICATION','warning',line,'Un cours au-dessus de sa moyenne ne suffit pas à soutenir une thèse baissière.',facts)});
      }
      const highVolume = /\b(volumes? (sont |est )?(en hausse|eleves?|importants?|augmentent)|forts? volumes?)\b/.test(t);
      if(highVolume && /\b(soutient|confirme|prouve|garantit|continuation)\b/.test(t) && /\b(hausse|haussiere|ascensionnelle)\b/.test(t)){
        reports.push({agent,...evidence('VOLUME_DIRECTION_NOT_ESTABLISHED','warning',line,'Un volume élevé mesure une activité, pas à lui seul la direction future du cours.',facts)});
      }
    }
  }
  if(!['bullish','bearish','neutral'].includes(a.direction) || !Number.isFinite(a.expectedReturnPct) || !Number.isFinite(a.confidence)) throw new Error('Prévision analyste non conforme.');
  if(a.direction === 'bullish' && a.expectedReturnPct < 0 || a.direction === 'bearish' && a.expectedReturnPct > 0){
    reports.push({agent:'ANALYST',...evidence('DIRECTION_RETURN_CONFLICT','error',`${a.direction}, expectedReturnPct=${a.expectedReturnPct}`,'Direction et signe du rendement attendu sont incohérents.',facts)});
  }
  if(record.source.quality?.status !== 'VALIDATED'){
    reports.push({agent:'SYSTEM',...evidence('MARKET_NOT_VALIDATED','warning','source.quality.status','Les données sont provisoires : aucune conclusion certifiée ou score de performance.',facts)});
  }
  return {
    schemaVersion:1,auditVersion:'1.2.0',kind:'deterministic-research-audit',researchId:record.id,
    researchDigest:digest(record),referenceDate:record.referenceDate,symbol:record.source.symbol,
    facts,findings:reports,
    summary:{errors:reports.filter(x=>x.severity==='error').length,warnings:reports.filter(x=>x.severity==='warning').length,
      reviewRequired:reports.length>0, scope:'Contrôles ciblés : NON une validation générale du raisonnement'},
    methodology:'Règles déterministes explicites; détection prudente d\'assertions textuelles, faux négatifs possibles; ne prédit pas les marchés.'
  };
}

export async function auditResearchFile(file, {outDir='data/trader/audits'}={}){
  const record=JSON.parse(await readFile(file,'utf8'));
  const audit=auditResearch(record);
  await mkdir(outDir,{recursive:true,mode:0o700});
  const output=path.join(outDir,`${record.source.symbol}-${record.id}-${audit.researchDigest.slice(0,12)}-audit-v1_2.json`);
  const fh=await open(output,'wx',0o600);
  try{await fh.writeFile(JSON.stringify(audit,null,2)+'\n');}finally{await fh.close();}
  return {audit,file:output};
}
