export function formatDuration(value,{missing='—'}={}){
  if(typeof value!=='number'||!Number.isFinite(value)||value<0)return missing;
  return value===0?'0ms':value<.001?'<1ms':value<1?`${(value*1000).toFixed(1)}ms`:`${value.toFixed(1)}s`;
}
