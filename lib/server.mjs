import { randomBytes } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { realpath, stat } from 'node:fs/promises'
import { createServer } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'
import path from 'node:path'
import { assets, check, fileHash, isolatedEnv, TOP } from './harness.mjs'

const HOST = '127.0.0.1'
export const ALIAS = 'spark-x26-q8'
const options = { context: 4096, threads: 4, seed: 42, parallel: 1, flash: 'on', cacheMiB: 256 }
const portNumber = async () => {
  const server = createServer()
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, HOST, () => {
      const port = server.address().port
      server.close(e => e ? reject(e) : resolve(port))
    })
  })
}

export async function withSpark(harness, run) {
  const start = performance.now()
  const exe = process.env.CUEGLASS_LLAMA
  check(exe && path.isAbsolute(exe), 'Set CUEGLASS_LLAMA to the absolute path of a trusted llama-server executable')
  const model = await realpath(process.env.CUEGLASS_MODEL || path.join(TOP, 'models', assets.model.file))
  const device = process.env.CUEGLASS_DEVICE || 'none'
  check(/^(none|Vulkan\d+|CUDA\d+|Metal\d+)$/.test(device), 'Unsupported llama.cpp device')
  check((await stat(model)).size === assets.model.size_bytes && await fileHash(model) === assets.model.sha256,
    'The GGUF does not match the approved Spark Q8_0 file. Nothing was downloaded.')
  const version = spawnSync(exe, ['--version'], { encoding: 'utf8', timeout: 15000,
    windowsHide: true, env: isolatedEnv() })
  const build = ((version.stdout || '') + (version.stderr || '')).match(/(?:build|version)\s*:?\s*(\d{4,})/i)?.[1] || null
  check(version.status === 0 && build, 'Cannot identify this llama-server build')
  const key = randomBytes(32).toString('hex')
  const port = await portNumber()
  const origin = 'http://' + HOST + ':' + port
  const layers = device === 'none' ? 0 : 99
  const args = ['--model', model, '--alias', ALIAS, '--host', HOST, '--port', String(port),
    '--offline', '--no-agent', '--no-ui', '--no-mmproj', '--no-slots', '--cors-origins', origin,
    '--device', device, '--gpu-layers', String(layers), '--fit', 'off', '--flash-attn', options.flash,
    '--cache-ram', String(options.cacheMiB), '--threads', String(options.threads),
    '--ctx-size', String(options.context), '--seed', String(options.seed),
    '--parallel', String(options.parallel), '--jinja', '--reasoning', 'off', '--log-colors', 'off']
  const child = spawn(exe, args, { windowsHide: true, stdio: ['ignore','ignore','pipe'],
    env: { ...isolatedEnv(), LLAMA_API_KEY: key } })
  let last = '', startup = '', ended = false, error = null
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', chunk => {
    last = (last + chunk).slice(-15000)
    if (startup.length < 128000) startup += chunk
  })
  const exit = new Promise(resolve => {
    child.once('error', e => { error = e })
    child.once('close', () => { ended = true; resolve() })
  })
  const stop = () => { if (!ended) child.kill() }
  const interrupt = () => { process.exitCode = 130; stop() }
  process.once('exit', stop)
  process.once('SIGINT', interrupt)
  process.once('SIGTERM', interrupt)
  let gateway
  try {
    const deadline = Date.now() + 180000
    let ready = false
    while (!ended && Date.now() < deadline) {
      try {
        const result = await fetch(origin + '/v1/models', { redirect: 'error',
          headers: { authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(1500) })
        if (result.ok && (await result.json()).data?.some(v => v.id === ALIAS)) { ready = true; break }
      } catch { /* wait for the newly created local service to bind */ }
      await delay(200)
    }
    if (error) throw error
    if (!ready) {
      const brief = last.split(/\r?\n/).filter(x => /error|failed|invalid/i.test(x)).slice(-2)
        .join(' ').replaceAll(key, '[redacted]').replaceAll(model, '[model]')
      throw new Error('Local llama-server did not load Spark. ' + brief.slice(-420))
    }
    gateway = await harness.createEdgeModelGateway({ profile: { baseUrl: origin + '/v1' },
      key, sampling: { temperature: 0, topK: 1, topP: 1 } })
    const offload = startup.match(/offloaded\s+(\d+\/\d+)\s+layers/i)?.[1] || null
    const runtime = { ...options, device, requestedLayers: layers, offload, build,
      temperature: 0, topK: 1, topP: 1, reasoning: 'off', offline: true,
      initializationMs: Math.round(performance.now() - start) }
    return await run(gateway, runtime)
  } finally {
    await gateway?.close()
    stop()
    if (!ended) {
      const deadline = Date.now() + 4000
      while (!ended && Date.now() < deadline) await delay(20)
      if (!ended) child.kill('SIGKILL')
    }
    await exit
    process.off('exit', stop)
    process.off('SIGINT', interrupt)
    process.off('SIGTERM', interrupt)
  }
}
