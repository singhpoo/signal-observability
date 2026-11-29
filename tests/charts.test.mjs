import test from 'node:test';
import assert from 'node:assert/strict';
import {buildBuckets,aggregateMetric,chartScale} from '../dist/charts.js';
import {getFilteredRuns,DEFAULT_STATE} from '../dist/engine.js';
test('time buckets preserve every matching run including exact boundaries',()=>{
  const anchor=Date.parse('2026-11-29T18:00:00Z');
  const runs=Array.from({length:200},(_,i)=>({id:String(i),timestamp:new Date(anchor-i*3600000).toISOString(),agent:'Test',status:'success'}));
  for(const range of ['24h','7d','30d','all']){
    const state={...DEFAULT_STATE,range},selected=getFilteredRuns(runs,state),buckets=buildBuckets(selected,runs,state);
    assert.equal(buckets.flatMap(b=>b.runs).length,selected.length,range);
    assert.equal(new Set(buckets.flatMap(b=>b.runs).map(r=>r.id)).size,selected.length,range);
  }
});
test('unmeasured buckets stay null and true zero cost stays zero',()=>{
  assert.equal(aggregateMetric([{duration:null,cost:null,tokens:null,status:'success'}],'cost'),null);
  assert.equal(aggregateMetric([{duration:null,cost:0,tokens:0,status:'success'}],'cost'),0);
  assert.equal(aggregateMetric([],'latency'),null);
  assert.equal(aggregateMetric([],'volume'),0);
  assert.equal(aggregateMetric([{status:'unknown'}],'errors'),null);
  assert.equal(aggregateMetric([{status:'success'}],'errors'),0);
});
test('chart scales keep count ticks whole and cover the maximum',()=>{
  for(const value of [0,1,28,167]){const s=chartScale(value,true);assert.ok(s.max>=value);assert.ok(Number.isInteger(s.step));}
  assert.ok(chartScale(.003).max>=.003);
});
