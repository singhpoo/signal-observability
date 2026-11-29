const text = value => typeof value === 'string' ? value : JSON.stringify(value);
export const safeError = error => String(error?.message || 'Agent execution failed').replace(/sk-[a-zA-Z0-9_-]+/g,'[REDACTED]').slice(0,500);

/** An application-owned recorder: measured spans, provider usage, explicit business outcome. */
export function createRecorder({input,version,scenario,model,conversationId,runtime='openai-sdk',channel='web',executionLocation='node'}) {
  const start=performance.now(), id=`run-${crypto.randomUUID()}`, rootId=`span-${crypto.randomUUID()}`;
  const record={id,traceId:`trace-${crypto.randomUUID()}`,agent:'Northstar Care',title:input.slice(0,120),timestamp:new Date().toISOString(),
    model,runtime,usageApplicable:runtime!=='local-rules',executionLocation,source:'instrumented',synthetic:false,environment:'test',testData:true,agentVersion:version,scenario:scenario||'interactive',
    conversationId:conversationId||`conversation-${crypto.randomUUID()}`,channel,outcome:'unknown',outcomeSource:'application',
    status:'unknown',duration:null,tokens:null,cost:null,usage:null,
    transcript:[{role:'user',content:input}],spans:[]};
  record.spans.push({id:rootId,name:'Northstar Care',type:'agent',status:'unknown',start:0,duration:null,input,output:''});
  function span(name,type,input,callId,attempt=1) {
    const began=performance.now();
    const item={id:`span-${crypto.randomUUID()}`,parentId:rootId,callId,name,type,status:'unknown',start:(began-start)/1000,duration:null,input:text(input),output:'',attempt};
    record.spans.push(item);
    return {item,end(output,error){item.duration=(performance.now()-began)/1000;item.output=error?safeError(error):text(output);item.status=error?'error':'success';if(error)item.error=safeError(error);}};
  }
  return {record,span,finish({output,error,usage}) {
    record.duration=(performance.now()-start)/1000;
    record.status=error?'error':'success';
    record.error=error?safeError(error):null;
    record.outcome=error?'unknown':output.outcome;
    record.outcomeSource=error?'not recorded':output.outcomeSource||'application';
    record.ticketId=output?.ticketId||null;
    record.usage=usage?{inputTokens:usage.inputTokens,outputTokens:usage.outputTokens,totalTokens:usage.totalTokens,requests:usage.requests}:null;
    record.tokens=usage?.totalTokens??null;
    const reply=error?'I couldn’t complete this request. Please try again or contact the support team.':output.reply;
    record.transcript.push({role:'assistant',content:reply});
    Object.assign(record.spans[0],{duration:record.duration,status:record.status,output:reply});
    return record;
  }};
}
