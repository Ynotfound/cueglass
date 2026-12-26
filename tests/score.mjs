import path from 'node:path'
import { check, readJSON } from '../lib/harness.mjs'

const [dest, key] = process.argv.slice(2)
check(dest && key, 'Usage: node tests/score.mjs RUN_DIRECTORY KEY.json')
const report = await readJSON(path.join(dest, 'review.json'))
const receipt = await readJSON(path.join(dest, 'receipts.json'))
const truth = await readJSON(key)
const rows = report.rows
check(rows.length === truth.length && rows.every((r,i)=>r.id===truth[i].id), 'Key must match every interval')
const has = (i, flag) => truth[i].flags.includes(flag)
const pick = fn => rows.filter((r,i)=>fn(r,i)).map(r=>r.id)
const fraction=(n,d)=>d?+(n/d).toFixed(3):null
const stats = fn => {
  const tp = pick((r,i)=>fn(r)&&has(i,'opposite'))
  const fp = pick((r,i)=>fn(r)&&!has(i,'opposite'))
  const fnIds = pick((r,i)=>!fn(r)&&has(i,'opposite'))
  return { tp, fp, fn:fnIds, precision:fraction(tp.length,tp.length+fp.length), recall:fraction(tp.length,tp.length+fnIds.length) }
}
const risk = i => truth[i].flags.some(x=>['quantity','unpaired','opposite'].includes(x))
const evaluate = test => ({
  total: pick((r,i)=>test(i)).length,
  queued: pick((r,i)=>test(i)&&r.flags.length),
  unflagged: pick((r,i)=>test(i)&&!r.flags.length)
})
const model = stats(r=>r.relation==='opposite')
const baseline = stats(r=>r.baseline===true)
const byType = flag => {
  const expected=pick((r,i)=>has(i,flag)), seen=pick(r=>r.flags.includes(flag))
  return { expected, seen, exact:JSON.stringify(expected)===JSON.stringify(seen) }
}
const controls = evaluate(i=>!truth[i].flags.length)
const urgent = evaluate(risk)
const unclear = evaluate(i=>has(i,'unclear'))
const quantity = byType('quantity'), unpaired = byType('unpaired')
const times = rows.map(r=>r.ms).filter(Number.isFinite).sort((a,b)=>a-b)
const median = a => a.length ? (a[Math.floor((a.length-1)/2)] + a[Math.floor(a.length/2)])/2 : null
const setup = path.basename(key)
const checks = setup === 'cut.key.json' ? {
  coverage: receipt.operations.at(-1).summary.valid && rows.length===20 &&
    rows[13].source.length===2 && rows[13].target.length===1 &&
    rows[14].source.length===1 && rows[14].target.length===2,
  orphanAndValue: quantity.exact && unpaired.exact,
  spark: model.tp.length>=3 && model.tp.includes(2) && model.tp.some(i=>[5,12].includes(i)),
  actionReview: urgent.queued.length>=9 && unclear.queued.includes(19),
  controls: controls.queued.length<=2
} : setup === 'camera.key.json' ? {
  coverage: receipt.operations.at(-1).summary.valid && rows.length===24,
  spark:model.tp.length>=6, controls:controls.queued.length<=3
} : {}
const result = {
  setup, policyDigest:report.policyDigest, rows:rows.length, baseline, model, quantity, unpaired,
  urgent, unclear, controls, stateCheck:pick(r=>r.flags.includes('state')),
  runtime:{calls:times.length, sumMs:times.reduce((sum,x)=>sum+x,0), medianMs:median(times),
    maxMs:times.at(-1)??null, elapsedMsToVerification:receipt.elapsedMs},
  checks, met:Object.keys(checks).length>0?Object.values(checks).every(Boolean):null
}
console.log(JSON.stringify(result,null,2))
