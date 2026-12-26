import { copyFile, mkdtemp, readFile, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { harness, check, ROOT } from '../lib/harness.mjs'

const source = process.argv[2]
check(source, 'Usage: node tests/challenge.mjs EXISTING_RUN')
const h=await harness()
const root=await realpath(source)
check((await h.execute('verify',root)).summary.valid, 'Start with a complete file')
const csv=await readFile(path.join(root,'review.csv'),'utf8')
const firstLine=csv.indexOf('\r\n')+2
check(firstLine > 1, 'Expected a header row')
const variants = {
  empty: '',
  header_only: csv.slice(0,firstLine),
  last_interval_missing: csv.slice(0,csv.lastIndexOf('\r\n',csv.length-3)+2),
  intact: csv
}
const results = []
for(const [variant,content] of Object.entries(variants)) {
  const demo = await realpath(await mkdtemp(path.join(ROOT,'out-negative-')))
  const files=['source.srt','target.srt','view.html','spark.json','aligned.json','review.json','review.html']
  for (const name of files) await copyFile(path.join(root,name),path.join(demo,name))
  await writeFile(path.join(demo,'review.csv'),content,{flag:'wx'})
  let builtin='accepted', readback='accepted'
  try { h.checkCSV(demo) } catch(e) {
    if(!/review.csv is empty/.test(e.message)) throw e
    builtin='rejected empty file'
  }
  try { await h.execute('verify',demo) } catch(e) {
    if(!/Missing CSV columns|CSV row count or values do not match/.test(e.message)) throw e
    readback='rejected incomplete table'
  }
  results.push({variant, builtin, readback})
  check((readback==='accepted')===(variant==='intact'), 'Read-back test failed')
  check((builtin==='accepted')===(variant!=='empty'), 'Unexpected built-in result')
}
console.log(JSON.stringify(results,null,2))
