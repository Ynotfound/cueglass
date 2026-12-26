#!/usr/bin/env node
import { constants } from 'node:fs'
import { copyFile, lstat, mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { harness, assets, ROOT, check, readJSON, fileHash } from './lib/harness.mjs'
import { decide, policyDigest } from './lib/direction.mjs'
import { evidence } from './lib/evidence.mjs'

const usage = [
  'Run:    node cueglass.mjs run SOURCE.en.srt TARGET.zh.srt NEW_DIRECTORY',
  'Verify: node cueglass.mjs verify EXISTING_DIRECTORY',
  'Use a trusted pinned SparkACEHarness checkout and your approved local GGUF. See README.md.'
].join('\n')
const template = path.join(ROOT, 'ui/view.html')
const save = (file, data) => writeFile(file, JSON.stringify(data, null, 2) + '\n', { flag: 'wx' })
const print = (task, summary) => console.log(task.padEnd(12), JSON.stringify(summary))
async function checkFile(file, maxBytes) {
  const info = await lstat(file)
  check(info.isFile() && !info.isSymbolicLink() && info.size > 0 && info.size <= maxBytes,
    'Select a nonempty regular file under the size limit')
}
async function verify(h, folder) {
  for (const name of ['source.srt','target.srt','view.html','spark.json','aligned.json',
    'review.json','review.html','review.csv']) await checkFile(path.join(folder, name), 128_000_000)
  check(await fileHash(template) === await fileHash(path.join(folder,'view.html')), 'Bundled template differs')
  const spark = await readJSON(path.join(folder,'spark.json'))
  check(isDeepStrictEqual(spark.model, assets.model) && spark.policyDigest === policyDigest &&
    spark.harness === h.version.revision, 'Runtime manifest or decision policy differs')
  h.checkCSV(folder)
  return h.execute('verify', folder)
}

async function run([en, zh, dest]) {
  const started = performance.now()
  check(en && zh && dest && [en,zh].every(f=>path.extname(f).toLowerCase()==='.srt'), usage)
  for (const file of [en, zh]) await checkFile(file, 3_000_000)
  check(await realpath(en) !== await realpath(zh), 'Select two different tracks')
  const h = await harness()
  print('Harness', h.version)
  await mkdir(dest, { recursive: false })
  const folder = await realpath(dest)
  const file = name => path.join(folder, name)
  for (const [src,out] of [[en,'source.srt'],[zh,'target.srt'],[template,'view.html']]) {
    await copyFile(src, file(out), constants.COPYFILE_EXCL)
    check(await fileHash(src) === await fileHash(file(out)), 'Input changed while copying')
  }
  const aligned = await h.execute('align', folder)
  print('Align', aligned.summary)
  const index = await readJSON(file('aligned.json'))
  const spark = await decide(h, index, ({ id, relation, ms }, n) => {
    console.log('Spark'.padEnd(12), id + '/' + n, relation, ms == null ? 'skipped' : ms + ' ms')
  })
  await save(file('spark.json'), spark)
  const reviewed = await h.execute('review', folder)
  print('Review', reviewed.summary)
  const verified = await verify(h, folder)
  print('Read back', verified.summary)
  const report = await readJSON(file('review.json'))
  check(report.source.source === await fileHash(en) && report.source.target === await fileHash(zh),
    'One of the original files changed during the run')
  const proof = {
    host: 'cueglass', version: (await readJSON(path.join(ROOT,'package.json'))).version,
    harness: h.version, runtime: spark.runtime, elapsedMs: Math.round(performance.now() - started),
    operations: [aligned, reviewed, verified], checks: { delivery: 'passed', originalBytes: 'unchanged' }
  }
  await save(file('receipts.json'), proof)
  await writeFile(file('evidence.html'), await evidence(folder), { flag: 'wx' })
  console.log('Verified. Open', path.join(dest, 'review.html'), 'or', path.join(dest, 'evidence.html'))
}

async function verifyRun(dest) {
  const directory = await realpath(dest)
  const h = await harness()
  const result = await verify(h, directory)
  const receipt = await readJSON(path.join(directory,'receipts.json'))
  check(isDeepStrictEqual(receipt.operations.at(-1), result), 'Read-back differs from the run receipt')
  for (const [i, op] of ['align','review','verify'].entries()) {
    const audit = receipt.operations[i].audit
    check(audit.operation === op && isDeepStrictEqual(audit.executor, result.audit.executor),
      'Operation or executor differs')
    for (const [name, digest] of Object.entries({ ...audit.inputs, ...audit.outputs }))
      check(digest === result.audit.inputs[name], 'Recorded file differs')
  }
  check(await evidence(directory) === await readFile(path.join(directory,'evidence.html'),'utf8'),
    'Evidence page does not match the saved run')
  print('Verified', result.summary)
}

try {
  const [cmd, ...args] = process.argv.slice(2)
  if (cmd === 'run' && args.length === 3) await run(args)
  else if (cmd === 'verify' && args.length === 1) await verifyRun(args[0])
  else if (cmd === '--help' || cmd === '-h') console.log(usage)
  else throw new Error(usage)
} catch (error) {
  console.error('Cueglass stopped.', error.code === 'EEXIST' ? 'Choose a new output directory. Existing files were preserved.' : error.message)
  process.exitCode = 1
}
