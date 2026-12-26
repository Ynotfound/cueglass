import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { harness, fileHash, ROOT } from '../lib/harness.mjs'
import { decide, inputText, actionText } from '../lib/direction.mjs'
import { withSpark } from '../lib/server.mjs'
import { evidence } from '../lib/evidence.mjs'

const tmp = async () => realpath(await mkdtemp(path.join(ROOT,'out-safety-')))
const h = await harness()
const python = process.env.CUEGLASS_PYTHON || path.resolve(ROOT, '..', 'vendor/python',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')

test('skill unit tests using the selected interpreter', () => {
  const p = spawnSync(python, ['-I','-B','-X','utf8',path.join(ROOT,'tests/test_skill.py')],
    { windowsHide:true, encoding:'utf8' })
  assert.equal(p.status, 0, p.stderr)
})

test('the classifier never receives a path, timestamps or a key', () => {
  const fixture = { id:13, begin:41000, key:'private', filename:'sensitive',
    en:'Move it to 25 ms.', zh:'移到 25 秒。', actionEn:'Move it to X.', actionZh:'移到 X。' }
  assert.deepEqual(JSON.parse(inputText(fixture)), { English:fixture.en, Chinese:fixture.zh })
  assert.deepEqual(JSON.parse(actionText(fixture)), { English:fixture.actionEn, Chinese:fixture.actionZh })
})

test('a skipped pair never starts a model', async () => {
  const items = [{id:1,en:'x',zh:''},{id:2,en:'x',zh:'y',checkTiming:true},
    {id:3,en:'x'.repeat(600),zh:'y'}].map(r=>({...r,actionEn:r.en,actionZh:r.zh}))
  const v=await decide(h,{rows:items})
  assert.equal(v.runtime,null)
  assert.deepEqual(v.rows.map(x=>x.relation), ['unpaired','timing','too_long'])
})

test('a different file is rejected before any service can start', async () => {
  const folder = await tmp(), fake = path.join(folder, 'wrong-local-file')
  await writeFile(fake, 'test')
  const before = {...process.env}
  try {
    process.env.CUEGLASS_MODEL=fake
    process.env.CUEGLASS_LLAMA=path.join(folder,'missing')
    await assert.rejects(withSpark(h,()=>assert.fail()), /does not match the approved Spark/)
  } finally {
    for(const key of ['CUEGLASS_MODEL','CUEGLASS_LLAMA']){
      if(before[key]===undefined)delete process.env[key]
      else process.env[key]=before[key]
    }
  }
})

test('the Harness rejects invalid decisions', ()=>{
  const spec={type:'object',properties:{relation:{type:'string',enum:['same','opposite','unclear']}},
    required:['relation'],additionalProperties:false}
  assert.throws(()=>h.prepareArguments('relation',spec,{ relation:'publish' }))
  assert.throws(()=>h.prepareArguments('relation',spec,{ relation:'same',file:'another' }))
})

test('the Harness denies replacing a file and reads only the two fixed captions',async()=>{
  const dir=await tmp(), en=path.join(dir,'source.srt'), zh=path.join(dir,'target.srt')
  const line=s=>'1\n00:00:01,000 --> 00:00:03,000\n'+s+'\n'
  await writeFile(en,line('Set 3 minutes.'))
  await writeFile(zh,line('设为 180 秒。'))
  const first=await h.execute('align',dir)
  assert.deepEqual(first.audit.authorizations,[
    {tool:'read',files:['source.srt']},{tool:'read',files:['target.srt']},
    {tool:'write',files:['aligned.json']}])
  const file=path.join(dir,'aligned.json'), before=await fileHash(file)
  await assert.rejects(h.execute('align',dir), /predates this task/)
  assert.equal(await fileHash(file),before)
  assert.deepEqual(first.audit.outputs,{'aligned.json':before})
})

test('evidence is generated from the receipt, without string substitution side effects',async()=>{
  const d=await tmp()
  await writeFile(path.join(d,'review.html'),'<script id="proof" type="application/json">null</script>')
  await writeFile(path.join(d,'receipts.json'),'{}')
  const item={test:'$& $1 </script>'}
  await writeFile(path.join(d,'spark.json'),JSON.stringify({rows:[item]}))
  const page=await evidence(d)
  assert.equal(page.match(/<\/script>/g).length,1)
  assert.deepEqual(JSON.parse(page.slice(page.indexOf('>')+1,-9)).answers,[item])
})

test('CLI refuses to run into an existing directory',async()=>{
  const d=await tmp(), f=path.join(d,'review.csv')
  await writeFile(f,'preserve')
  const run = spawnSync(process.execPath, [path.join(ROOT,'cueglass.mjs'),'run',
    path.join(ROOT,'examples/cut.en.srt'),path.join(ROOT,'examples/cut.zh.srt'),d],
    {encoding:'utf8',windowsHide:true})
  assert.notEqual(run.status,0)
  assert.match(run.stderr,/Existing files were preserved/)
  assert.equal(await readFile(f,'utf8'),'preserve')
})
