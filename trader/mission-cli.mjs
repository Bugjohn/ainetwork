#!/usr/bin/env node
import {createMission,executeMission,listMissionRuns,readMission} from './mission-engine.mjs';
const [operation,arg,model]=process.argv.slice(2);
try{
 let r;
 if(operation==='create'&&arg)r=await createMission({snapshotFile:arg,model:model||'qwen3:4b'});
 else if(operation==='run'&&arg)r=await executeMission({id:arg});
 else if(operation==='show'&&arg)r=await readMission('data/trader',arg);
 else if(operation==='list')r=await listMissionRuns();
 else throw new Error('Usage: node trader/mission-cli.mjs create <snapshot.json> [model] | run <mission-id> | show <mission-id> | list');
 console.log(JSON.stringify(r,null,2));
 if(r?.status==='REVIEW_REQUIRED')process.exitCode=1;
}catch(e){console.error('MISSION ERROR:',e.message);process.exitCode=1;}
