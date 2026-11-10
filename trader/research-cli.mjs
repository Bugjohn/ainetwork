#!/usr/bin/env node
import { runResearchFile } from './agent-research.mjs';
const file=process.argv[2];
if(!file){console.error('Usage: node trader/research-cli.mjs data/trader/market/<snapshot>.json [model]');process.exit(2);}
try {
 const {record,file:out}=await runResearchFile(file,{model:process.argv[3]||'qwen3:4b'});
 console.log(JSON.stringify({ok:true,id:record.id,status:record.status,symbol:record.source.symbol,referenceDate:record.referenceDate,quality:record.source.quality.status,direction:record.analyst.result.direction,verdict:record.skeptic.result.verdict,output:out},null,2));
} catch(e) { console.error('TRADER J1.3 ERROR:',e.message);process.exitCode=1;}
