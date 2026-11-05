"""Run bounded fresh-process measurements against one exact candidate receipt."""
import json,os,statistics,subprocess,time
from pathlib import Path
root=Path(__file__).resolve().parent
workspace=root.parent.parent
receipt=workspace/'scratch/release-b-preliminary/receipt.json'
env=dict(os.environ,SH_AST_CANDIDATE_RECEIPT=str(receipt))
fixtures=['representative-1','representative-50','nested-8','nested-64']
records=[]
with (root/'preliminary-timings.jsonl').open('w') as out:
 for fixture in fixtures:
  for mode in ['walk','print','fix']:
   for repeat in range(3):
    result=subprocess.run(['node','--experimental-strip-types',str(root/'benchmark.mjs'),str(workspace/'packages/eslint-plugin/dist/index.js'),str(root/'fixtures'/(fixture+'.json')),mode,'3'],env=env,capture_output=True,text=True,timeout=45)
    if result.returncode:
     (root/'failure.log').write_text(result.stdout+result.stderr)
     raise RuntimeError(f'{fixture} {mode} {repeat}: {result.stderr}')
    record=json.loads(result.stdout);record['repeat']=repeat
    records.append(record);out.write(json.dumps(record,ensure_ascii=False)+'\n');out.flush()
   print(f'{fixture} {mode} complete',flush=True)
summary=[]
for fixture in fixtures:
 for mode in ['walk','print','fix']:
  cases=[r for r in records if r['fixture']==fixture and r['mode']==mode]
  warm=[s['ms'] for r in cases for s in r['warm']]
  summary.append({'fixture':fixture,'mode':mode,'engineState':cases[0]['engineState'],'firstMedianMs':statistics.median(r['first']['ms'] for r in cases),'warmMedianMs':statistics.median(warm),'warmMinMs':min(warm),'warmMaxMs':max(warm),'entries':cases[0]['first']['observed']['entries'],'markers':cases[0]['first']['observed']['markers'],'sourceBytes':cases[0]['sourceBytes'],'firstOperations':cases[0]['first']['operations']})
(root/'preliminary-summary.json').write_text(json.dumps({'receipt':str(receipt),'tarballSha256':records[0]['tarballSha256'],'wasmSha256':records[0]['wasmSha256'],'sourceCommit':records[0]['sourceCommit'],'processes':len(records),'timedSamples':sum(1+len(r['warm']) for r in records),'summary':summary},indent=2)+'\n')
print(json.dumps(summary,indent=2),flush=True)
