import test from 'node:test';
import assert from 'node:assert/strict';
import {WORKSPACE_KEY,readWorkspace,writeWorkspace,restoreCaptures} from '../dist/workspace.js';
const storage=()=>{const map=new Map();return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value)};};
const run=id=>({id:`import-${id}`,originalId:id,agent:'Northstar Care',timestamp:'2026-11-29T20:00:00Z',title:id,status:'success',source:'imported',transcript:[{role:'user',content:'Check an order'}],spans:[]});
test('a migrated workspace is insulated from autosaves by an older application tab',()=>{
  const store=storage();store.setItem('signal-workspace-v1',JSON.stringify({imported:[run('old')]}));
  const migrated=readWorkspace(store);assert.equal(migrated.imported.length,1);
  writeWorkspace(store,{...migrated,connection:{endpoint:'browser:northstar-care'}});
  store.setItem('signal-workspace-v1',JSON.stringify({imported:[]}));
  assert.equal(readWorkspace(store).imported.length,1);assert.equal(readWorkspace(store).connection.endpoint,'browser:northstar-care');
});
test('stale tab saves preserve captures and the most recently selected connection',()=>{
  const store=storage();const node={endpoint:'http://127.0.0.1:4174/api/signal'},browser={endpoint:'browser:northstar-care'};
  writeWorkspace(store,{imported:[run('a')],connection:node});
  writeWorkspace(store,{imported:[run('a'),run('b')],connection:browser},{connectionChanged:true});
  const saved=writeWorkspace(store,{imported:[run('a'),run('c')],connection:node});
  assert.deepEqual(saved.imported.map(value=>value.originalId).sort(),['a','b','c']);assert.equal(saved.connection.endpoint,browser.endpoint);
  assert.equal(restoreCaptures(saved.imported)[0].id,'import-a');
});
test('removed captures stay removed after a stale save and can be explicitly reimported',()=>{
  const store=storage();writeWorkspace(store,{imported:[run('a')],connection:null});
  writeWorkspace(store,{imported:[],connection:null},{replaceImports:true,connectionChanged:true});
  assert.equal(writeWorkspace(store,{imported:[run('a')],connection:null}).imported.length,0);
  assert.equal(writeWorkspace(store,{imported:[run('a')],connection:null},{restoreImports:true}).imported.length,1);
  assert.equal(JSON.parse(store.getItem(WORKSPACE_KEY)).formatVersion,2);
});
