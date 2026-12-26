import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, readFile, realpath, stat } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { isDeepStrictEqual } from 'node:util'

export const ROOT = fileURLToPath(new URL('..', import.meta.url))
export const TOP = path.resolve(ROOT, '..')
export const assets = JSON.parse(await readFile(path.join(ROOT, 'lib/assets.json'), 'utf8'))
export const sha = content => createHash('sha256').update(content).digest('hex')
export const readJSON = async filename => JSON.parse(await readFile(filename, 'utf8'))
export async function fileHash(filename) {
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(filename)) hash.update(bytes)
  return hash.digest('hex')
}
export function check(ok, message) {
  if (!ok) throw new Error(message)
}

// Forward only the settings a child runtime needs. Do not forward provider keys.
export function isolatedEnv() {
  const allow = /^(SystemRoot|WINDIR|COMSPEC|PATHEXT|PATH|USERPROFILE|HOME|LANG|LC_ALL|TMP|TEMP|TMPDIR|XDG_CACHE_HOME|CUDA_CACHE_PATH|LD_LIBRARY_PATH|DYLD_LIBRARY_PATH)$/i
  return Object.fromEntries(Object.entries(process.env).filter(([key]) => allow.test(key)))
}

export async function harness() {
  const root = await realpath(process.env.CUEGLASS_HARNESS || path.join(TOP, 'vendor/spark-ace-harness'))
  const python = path.resolve(process.env.CUEGLASS_PYTHON || path.join(TOP, 'vendor/python',
    process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'))
  await access(python)
  const git = (...args) => execFileSync('git', ['-C', root, ...args],
    { encoding: 'utf8', windowsHide: true, env: isolatedEnv() }).trim()
  const revision = git('rev-parse', 'HEAD')
  check(revision === assets.harness.revision, 'SparkACEHarness revision does not match lib/assets.json')
  check(!git('status', '--porcelain', '--untracked-files=no', '--', 'packages/core', 'resources/python'),
    'Use an unmodified Harness checkout')
  const fromCore = file => import(pathToFileURL(path.join(root, 'packages/core/src', file)).href)
  const [{ loadSkillCatalog }, { routeEdgeSkills }, { StructuredSkillExecutor },
    { prepareArguments }, { deliverableProblem }, { createEdgeModelGateway }] = await Promise.all(
      ['skills/catalog.js', 'policy/skill-routing.js', 'skills/structured-executor.js',
       'policy/argument-repair.js', 'policy/delivery-check.js', 'model/edge-model-gateway.js'].map(fromCore))

  const catalog = await loadSkillCatalog(path.join(ROOT, 'skills'), 'user')
  const routed = routeEdgeSkills({ text: 'Review tutorial subtitles and create review.csv',
    files: ['source.srt', 'target.srt'], profiles: catalog.skills })
  const skill = catalog.skills.find(s => s.id === 'cueglass' && routed.includes(s.id))
  check(skill, 'Harness did not route the .srt files to cueglass')
  const executor = new StructuredSkillExecutor({ directory: path.join(root, 'resources/python') })
  const pythonVersion = execFileSync(python, ['-I', '-B', '--version'], { encoding: 'utf8',
    windowsHide: true, env: isolatedEnv() }).trim()
  const version = { revision, routed, python: pythonVersion, node: process.version }

  async function execute(operation, directory) {
    const tool = catalog.tools.find(t => {
      const meta = t._meta?.['sparkaceharness/skill']
      return meta?.id === skill.id && meta.operation === operation
    })
    check(tool, 'No matching structured operation')
    const spec = skill.contract.operations[operation]
    const params = Object.fromEntries(Object.entries(spec.parameters.properties).map(([k,v]) => [k, v.const]))
    const parameters = prepareArguments(tool.name, tool.inputSchema, params)
    const allowed = kind => spec[kind].map(k => path.resolve(directory, parameters[k]))
    const authorizations = []
    const authorize = async ({ tool, targets, confirmation }) => {
      const allowedPaths = tool === 'read' ? allowed('reads') : allowed('writes')
      check(!confirmation && ['read','write'].includes(tool), 'Unexpected operation')
      for (const f of targets) {
        check(allowedPaths.includes(f) && path.dirname(f) === directory, 'Outside the declared file set')
        if (tool === 'read') check(await realpath(f) === f && (await stat(f)).isFile(), 'Expected an ordinary input file')
      }
      authorizations.push({ tool, files: targets.map(f => path.basename(f)) })
    }
    const { result, receipt } = await executor.execute({ skill, baseDirectory: skill.directory,
      operation, parameters, directory, authorize, python, environment: isolatedEnv(),
      signal: AbortSignal.timeout(120000) })
    check(receipt.operation === operation && !receipt.mutations.length, 'Unexpected Harness receipt')
    for (const [kind, scope] of [['inputs','reads'], ['outputs','writes']]) {
      check(isDeepStrictEqual(receipt[kind].map(x=>x.path).sort(), allowed(scope).sort()), 'Receipt file set mismatch')
      for (const item of receipt[kind]) {
        check(await fileHash(item.path) === item.sha256, 'File changed after execution')
      }
    }
    const compact = entries => Object.fromEntries(entries.map(e => [path.basename(e.path), e.sha256]))
    const audit = { operation, tool: tool.name, authorizations, inputs: compact(receipt.inputs),
      outputs: compact(receipt.outputs), executor: compact(receipt.executor) }
    const { artifacts, ...summary } = result
    return { summary, audit }
  }

  function checkCSV(directory) {
    const problem = deliverableProblem(path.join(directory, 'review.csv'))
    check(!problem, 'Harness delivery check: ' + problem)
  }
  return { version, execute, prepareArguments, createEdgeModelGateway, checkCSV }
}
