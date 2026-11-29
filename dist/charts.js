import { summarize } from './engine.js';
const DAY=86400000;
export function aggregateMetric(runs,metric){
  const s=summarize(runs);
  return {volume:s.total,latency:s.avgDuration,cost:runs.some(r=>typeof r.cost==='number')?s.cost:null,errors:s.outcomesMeasured?s.errors:null,tokens:runs.some(r=>typeof r.tokens==='number')?s.tokens:null,successRate:s.successRate}[metric]??null;
}
/** Every selected run belongs to exactly one bucket, including both range boundaries. */
export function buildBuckets(runs,universe,state){
  const agents=[...new Set(universe.map(r=>r.agent))];
  if(state.groupBy==='agent')return agents.map(agent=>({key:agent,label:agent.replace(' agent',''),runs:runs.filter(r=>r.agent===agent)}));
  const stamps=universe.map(r=>Date.parse(r.timestamp)).filter(Number.isFinite);
  const anchor=stamps.length?Math.max(...stamps):Date.now();
  let count,span,start;
  if(state.range==='24h'){count=8;span=DAY;start=anchor-span;}
  else if(state.range==='30d'){count=10;span=30*DAY;start=anchor-span;}
  else if(state.range==='all'){start=stamps.length?Math.min(...stamps):anchor-DAY;span=Math.max(1,anchor-start);count=Math.min(10,Math.max(1,Math.ceil(span/DAY)));}
  else{count=7;span=7*DAY;start=anchor-span;}
  const interval=span/count;
  return Array.from({length:count},(_,i)=>{
    const from=start+i*interval,to=i===count-1?anchor+1:start+(i+1)*interval;
    const date=new Date(Math.min(to,anchor));
    return {key:String(from),from,to,label:state.range==='24h'?date.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',hour12:true}):date.toLocaleDateString('en-US',{month:'short',day:'numeric'}),runs:runs.filter(r=>{const at=Date.parse(r.timestamp);return at>=from&&at<to;})};
  });
}
export function chartScale(maxValue,integer=false){
  if(!Number.isFinite(maxValue)||maxValue<=0)return {max:3,step:1};
  const raw=maxValue/3,power=10**Math.floor(Math.log10(raw)),fraction=raw/power;
  let step=(fraction<=1?1:fraction<=2?2:fraction<=5?5:10)*power;
  if(integer)step=Math.max(1,Math.ceil(step));
  return {max:step*Math.max(3,Math.ceil(maxValue/step)),step};
}
