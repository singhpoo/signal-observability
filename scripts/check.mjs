import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
for(const file of [...readdirSync(new URL('../dist/',import.meta.url)).filter(name=>name.endsWith('.js')).map(name=>`dist/${name}`),'server.mjs']){
  const result=spawnSync(process.execPath,['--check',file],{stdio:'inherit'});
  if(result.status!==0)process.exit(result.status||1);
}
console.log('All application modules passed syntax checks.');
