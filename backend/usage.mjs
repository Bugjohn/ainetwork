// Count only actual inference steps. Terminal bid/decline/select repeat the same tech metadata.
const INFERENCE_STEPS = new Set(['initial_decision', 'revision', 'revision_retry', 'technical_error', 'buyer_analysis', 'buyer_analysis_error']);
export function summarizeExperimentTokens(experiment){
 const byAgent={};let inputTokens=0,outputTokens=0,calls=0,unknownInput=0,unknownOutput=0;
 for(const step of experiment?.trace||[]){
  if(!INFERENCE_STEPS.has(step.action)||(!step.tech&&!step.diagnostics?.usageCalls))continue;
  const tech=step.tech||step.diagnostics;
  // Older experiments recorded generated tokens only, not prompt consumption.
  const requests=Array.isArray(tech.usageCalls)&&tech.usageCalls.length
   ? tech.usageCalls
   : [{kind:'legacy',inputTokens:tech.inputTokens??null,outputTokens:tech.tokens??null}];
  const agent=step.who;
  const acc=byAgent[agent]??={inputTokens:0,outputTokens:0,calls:0,unknownInput:0,unknownOutput:0};
  for(const req of requests){
   calls++;acc.calls++;
   if(Number.isSafeInteger(req.inputTokens)&&req.inputTokens>=0){inputTokens+=req.inputTokens;acc.inputTokens+=req.inputTokens}else{unknownInput++;acc.unknownInput++}
   if(Number.isSafeInteger(req.outputTokens)&&req.outputTokens>=0){outputTokens+=req.outputTokens;acc.outputTokens+=req.outputTokens}else{unknownOutput++;acc.unknownOutput++}
  }
 }
 return {inputTokens,outputTokens,totalTokens:inputTokens+outputTokens,calls,unknownInput,unknownOutput,complete:unknownInput===0&&unknownOutput===0,byAgent};
}
