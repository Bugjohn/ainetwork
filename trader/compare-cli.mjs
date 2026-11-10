#!/usr/bin/env node
import {compareResearchFiles} from './research-comparison.mjs';
const [a,b]=process.argv.slice(2);
if(!a||!b){console.error('Usage: node trader/compare-cli.mjs recherche-1.json recherche-2.json');process.exit(2);}
try{const {result,file}=await compareResearchFiles(a,b);console.log(JSON.stringify({ok:true,...result,output:file},null,2));}
catch(e){console.error('RESEARCH COMPARISON ERROR:',e.message);process.exitCode=1;}
