import {createRecorder,safeError} from './recording.js';
import {findOrder,returnEligibility,refundDraft,RETURN_WINDOW_DAYS} from './support.js';

function messageText(message){return typeof message?.content==='string'?message.content:Array.isArray(message?.content)?message.content.map(part=>part.text||'').join(' '):'';}
function orderNumber(text){const match=String(text).match(/\bNS[\s-]?(\d{4})\b/i);return match?`NS-${match[1]}`:null;}
function intent(text){
  if(/\b(?:human|person|someone|representative)\b/i.test(text))return 'handoff';
  if(/\b(?:refund|money back)\b/i.test(text))return 'refund';
  if(/\b(?:return|exchange|does not fit|doesn't fit)\b/i.test(text))return /\b(?:policy|window|how long|rules)\b/i.test(text)?'policy':'return';
  if(/\b(?:where|status|delivery|shipping|shipped|arrive|late|delayed|order)\b/i.test(text))return 'delivery';
  return null;
}

/** A real bounded workflow, with no language model, API client, or network dependency. */
export async function runLocalSupport(input,{version='v2',scenario='interactive',fault=null,conversationId=null,history=[],channel='web',executionLocation='node'}={}){
  if(typeof input!=='string'||!input.trim()||input.length>2000)throw new Error('Enter a message between 1 and 2,000 characters.');
  if(!['v1','v2'].includes(version))throw new Error('Choose agent version v1 or v2.');
  const recorder=createRecorder({input,version,scenario,conversationId,model:'No language model',runtime:'local-rules',channel,executionLocation});
  let injected=false;
  const previousUsers=history.filter(message=>message.role==='user').map(messageText).reverse();
  const decision=recorder.span('Understand customer request','agent',input);
  const explicitOrder=orderNumber(input),orderId=explicitOrder||previousUsers.map(orderNumber).find(Boolean)||null;
  const request=intent(input)||(/\bNS[\s-]?\d{4}\b/i.test(input)?previousUsers.map(intent).find(Boolean):null)||'clarify';
  decision.end({intent:request,orderId,orderFromContext:!explicitOrder&&Boolean(orderId),engine:'local-rules'});
  async function invoke(name,args,execute){
    const callId=`call-${crypto.randomUUID()}`,attempts=name==='lookup_order'&&version==='v2'?2:1;
    for(let attempt=1;attempt<=attempts;attempt++){
      const step=recorder.span(name,'tool',args,callId,attempt);
      try{
        if(name==='lookup_order'&&fault==='order_timeout'&&!injected){injected=true;recorder.record.faultInjected=true;await new Promise(resolve=>setTimeout(resolve,100));throw new Error('OrderLookupTimeout: controlled test fault on this attempt.');}
        const output=await execute(args);step.end(output);
        recorder.record.transcript.push({role:'tool',content:`${name} · attempt ${attempt}\n${JSON.stringify(output)}`});return output;
      }catch(error){
        step.end(null,error);recorder.record.transcript.push({role:'tool',content:`${name} · attempt ${attempt}\n${safeError(error)}`});
        if(attempt===attempts)return {error:safeError(error)};
      }
    }
  }
  async function handoff(reason,id=orderId){
    const ticket=await invoke('create_handoff',{orderId:id,reason},()=>({ticketId:`CASE-${recorder.record.id.slice(-8).toUpperCase()}`,orderId:id,reason,status:'awaiting_human',testOnly:true}));
    return {reply:`${reason} I’ve prepared local support ticket ${ticket.ticketId} for human review. This test ticket has not been sent to an external support team.`,outcome:'escalated',ticketId:ticket.ticketId};
  }
  let output,record;
  try{
    if(request==='policy'){
      const policy=await invoke('get_return_policy',{},()=>({windowDays:RETURN_WINDOW_DAYS,condition:'Delivered items within the return window; exceptions require human review.',refunds:'Drafts require approval; no money moves automatically.'}));
      output={reply:`You can request a return within ${policy.windowDays} days of delivery. Refunds need human approval. Share your order number and I’ll check its eligibility.`,outcome:'resolved'};
    }else if(request==='handoff'&&!orderId){output=await handoff('You’d like a person to help.',null);}
    else if(!orderId||request==='clarify'){
      output={reply:orderId?'I can check delivery, return eligibility, or prepare a refund for review. Which would help with this order?':'I can help with delivery, returns, or a refund draft. What’s your order number? Try NS-1001, for example.',outcome:'needs_information'};
    }else{
      const order=await invoke('lookup_order',{orderId},()=>findOrder(orderId)||{found:false});
      if(order.error){output=await handoff('I couldn’t check the order because the lookup timed out.');}
      else if(order.found===false){output={reply:`I couldn’t find ${orderId}. Please check the order number and send it again so I can help.`,outcome:'needs_information'};}
      else if(request==='handoff'){output=await handoff(order.status==='delayed'?`${orderId} is delayed and its carrier update is pending.`:`You’d like a person to review ${orderId}.`);}
      else if(request==='return'||request==='refund'){
        const policy=await invoke('check_return_eligibility',{orderId},()=>returnEligibility(orderId));
        if(!policy.eligible){output=await handoff(`${orderId} is outside the standard ${RETURN_WINDOW_DAYS}-day return window or is not yet delivered. A person can review an exception.`);}
        else if(request==='refund'){
          const draft=await invoke('prepare_refund_draft',{orderId,reason:input},()=>refundDraft(orderId,input));
          if(!draft.created)throw new Error('RefundPolicyError: an ineligible refund draft was rejected.');
          output={reply:`I prepared ${draft.draftId} for ${draft.amount.toFixed(2)} ${draft.currency}. A human must approve this refund draft. No refund has been issued and no money has moved.`,outcome:'pending_approval'};
        }else output={reply:`${orderId} was delivered ${order.daysSinceDelivery} days ago, so it is inside the ${policy.windowDays}-day return window. I can prepare a refund draft if you’d like a human to review it.`,outcome:'resolved'};
      }else if(order.status==='delayed'){output=await handoff(`${orderId} is delayed and its carrier update is pending.`);}
      else output={reply:order.status==='in_transit'?`Your ${order.item.toLowerCase()} (${orderId}) is in transit. The current estimate is ${order.eta}.`:`Your ${order.item.toLowerCase()} (${orderId}) was delivered ${order.daysSinceDelivery} days ago. I can check return eligibility if you need it.`,outcome:'resolved'};
    }
    record=recorder.finish({output:{...output,outcomeSource:'application'}});
  }catch(error){record=recorder.finish({error});}
  return {reply:record.transcript.at(-1).content,run:record,history:[...history,{role:'user',content:input},{role:'assistant',content:record.transcript.at(-1).content}]};
}
