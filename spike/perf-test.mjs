import fs from 'node:fs';
import './shim/wasm_exec.js';
import { normalize } from './bridge.mjs';

const bytes = fs.readFileSync('./shim/eslint-sh.wasm');
const mod = new WebAssembly.Module(bytes);
const go = new Go();
const inst = new WebAssembly.Instance(mod, go.importObject);
void go.run(inst);

const big = Array.from({length: 100}, (_, i) =>
  `f${i}() {\n  local x="v${i} 🎉"\n  if [ -n "$x" ]; then\n    echo "$x" | tr a-z A-Z\n  fi\n}\ncase "$1" in a) f${i};; esac\n`).join('');

for (let i=0;i<3;i++) globalThis.__eslint_sh_parse(big, 'bash', 'x.sh');

const N = 10;
let raw;
let t = performance.now();
for (let i=0;i<N;i++) raw = globalThis.__eslint_sh_parse(big, 'bash', 'x.sh');
console.log('wasm call (parse+typedjson+marshal):', ((performance.now()-t)/N).toFixed(1), 'ms; json size:', (raw.length/1024).toFixed(0), 'KB');

let parsed;
t = performance.now();
for (let i=0;i<N;i++) parsed = JSON.parse(raw);
console.log('JSON.parse:', ((performance.now()-t)/N).toFixed(1), 'ms');

t = performance.now();
for (let i=0;i<N;i++) normalize(parsed.file, big);
console.log('normalize:', ((performance.now()-t)/N).toFixed(1), 'ms');
