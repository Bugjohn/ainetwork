#!/usr/bin/env node
import {auditResearchFile} from './scientific-auditor.mjs';
const file=process.argv[2];
if(!file){console.error('Usage: node trader/audit-cli.mjs data/trader/research/<forecast>.json');process.exit(2);}
try{
  const {audit,file:output}=await auditResearchFile(file);
  console.log(JSON.stringify({ok:true,researchId:audit.researchId,referenceDate:audit.referenceDate,
    facts:audit.facts,summary:audit.summary,findings:audit.findings,output},null,2));
}catch(e){console.error('SCIENTIFIC AUDITOR ERROR:',e.message);process.exitCode=1;}
