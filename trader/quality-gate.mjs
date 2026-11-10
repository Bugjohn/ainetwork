import { createHash } from 'node:crypto';

export function assessSnapshot(snapshot, { asOf = new Date() } = {}) {
  if (!snapshot || snapshot.schemaVersion !== 1 || !Array.isArray(snapshot.bars) || !snapshot.bars.length) throw new Error('Snapshot MARKET invalide.');
  if (!Number.isFinite(new Date(snapshot.collectedAt).getTime())) throw new Error('Horodatage de collecte invalide.');
  const issues = [], warnings = [];
  const bars = snapshot.bars;
  let previous = '';
  for (const b of bars) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !Number.isFinite(Date.parse(b.date)) || b.date <= previous) issues.push(`Date invalide, dupliquée ou désordonnée : ${b.date}`);
    previous = b.date;
    if (![b.open,b.high,b.low,b.close,b.volume].every(Number.isFinite) || b.low <= 0 || b.low > Math.min(b.open,b.close) || b.high < Math.max(b.open,b.close) || !Number.isSafeInteger(b.volume) || b.volume < 0) issues.push(`OHLCV incohérent : ${b.date}`);
    if (snapshot.requestedRange && (b.date < snapshot.requestedRange.from || b.date > snapshot.requestedRange.to)) issues.push(`Date hors période : ${b.date}`);
  }
  const last = bars.at(-1);
  const ageMs = asOf.getTime() - Date.parse(`${last.date}T23:59:59Z`);
  if (ageMs > 5 * 86400000) warnings.push('Dernière séance ancienne (>5 jours calendaires) : fraîcheur à confirmer.');
  if (snapshot.adjustments !== 'verified') warnings.push('Ajustements splits/dividendes non vérifiés.');
  if (snapshot.completeness !== 'verified') warnings.push('Complétude des séances non garantie (calendrier officiel non comparé).');
  if (bars.length < 30) warnings.push('Échantillon inférieur à 30 séances.');
  if (new Date(snapshot.collectedAt).getTime() > asOf.getTime() + 60000) issues.push('Collecte horodatée dans le futur.');
  if (last.date > asOf.toISOString().slice(0,10)) issues.push('Snapshot contient une date future.');
  // Un volume ou un prix inhabituel est un motif de revue, pas une correction automatique.
  for (let i=1; i<bars.length; i++) {
    const r=bars[i].close/bars[i-1].close-1;
    if (Math.abs(r)>0.25) warnings.push(`Variation extrême (${(r*100).toFixed(1)} %) le ${bars[i].date} : split ou événement à investiguer.`);
  }
  return {status:issues.length?'REJECTED':warnings.length?'PROVISIONAL':'VALIDATED', issues, warnings, firstDate:bars[0].date, lastDate:last.date, count:bars.length};
}

export function marketMetrics(snapshot, { lookback=20 } = {}) {
  const b=snapshot.bars;
  if(b.length<Math.max(lookback,6)) throw new Error('Historique insuffisant pour métriques.');
  const last=b.at(-1);
  const mean=x=>x.reduce((a,c)=>a+c,0)/x.length;
  const closes=b.slice(-lookback).map(x=>x.close);
  const vols=b.slice(-lookback).map(x=>x.volume);
  const returns=b.slice(-6).map((x,i,arr)=>i?x.close/arr[i-1].close-1:null).slice(1);
  return {asOf:last.date,close:last.close, sma20:mean(closes), volume:last.volume,avgVolume20:mean(vols),return5Sessions:last.close/b.at(-6).close-1, dailyReturnsLast5:returns};
}

export const canonicalDigest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
