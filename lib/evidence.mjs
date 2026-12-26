import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { check, readJSON } from './harness.mjs'

// The proof is derived after the HTML was checked, so it can include that file's digest.
export async function evidence(folder) {
  const file = name => path.join(folder, name)
  const html = await readFile(file('review.html'), 'utf8')
  const receipts = await readJSON(file('receipts.json'))
  const spark = await readJSON(file('spark.json'))
  const mark = '<script id="proof" type="application/json">null</script>'
  check(html.split(mark).length === 2, 'No unique evidence slot')
  const proof = JSON.stringify({ receipts, answers: spark.rows })
    .replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026')
  return html.replace(mark, () => mark.replace('>null<', () => '>' + proof + '<'))
}
