import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const ts=require('typescript');
const root=path.resolve(import.meta.dirname,'../..');
export function testLoader(overrides={},globals={}) {
  const cache=new Map();
  return function load(file) {
    const full=path.resolve(root,file);if(cache.has(full))return cache.get(full).exports;
    const module={exports:{}};cache.set(full,module);
    const source=ts.transpileModule(fs.readFileSync(full,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,
      target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
    const context={module,exports:module.exports,require:name=>{
      if(name in overrides)return overrides[name];
      if(name==='server-only')return {};
      if(name.startsWith('@/')) {
        const base=name.slice(2);return load(fs.existsSync(path.join(root,base+'.ts'))?base+'.ts':base+'.tsx');
      }
      if(['node:crypto','next/server'].includes(name))return require(name);
      throw Error('Unmocked import forbidden: '+name);
    },Request,Response,Headers,URL,URLSearchParams,AbortController,AbortSignal,Buffer,
      process:{env:{}},console:{error(){},log(){}},setTimeout,clearTimeout,setInterval,clearInterval,
      fetch:()=>{throw Error('Network forbidden in tests')},...globals};
    vm.runInNewContext(source,context,{filename:full});return module.exports;
  };
}
