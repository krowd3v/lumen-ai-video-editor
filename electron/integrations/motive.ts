import { execFile, spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { app, shell } from 'electron'
import type { GeneratedAsset, Job } from '../../shared/integrations'
import { MOTIVE_BACKGROUNDS, MOTIVE_MAX_IMAGES, MOTIVE_MAX_REFERENCES, MOTIVE_MODEL, MOTIVE_QUALITIES, MOTIVE_REFERENCE_FILE, type MotiveArchiveImage, type MotiveImageRequest, type MotiveState } from '../../shared/motive'
import { createJob, failJob, finishJob, updateJob } from './jobs'
import { ensureDir, jobDir, mediaPath, mediaRoot, mediaUrl } from './paths'

const STUDIO = 'http://127.0.0.1:4781'
const SHA256 = /^[\da-f]{64}$/i
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const run = promisify(execFile)
const active = new Set<AbortController>()
let startingStudio: Promise<void> | null = null

function executable() {
  const dirs = [path.join(app.getPath('home'), '.local', 'bin'), '/opt/homebrew/bin', '/usr/local/bin', ...(process.env.PATH ?? '').split(path.delimiter)]
  return dirs.filter(path.isAbsolute).map((dir) => path.join(dir, process.platform === 'win32' ? 'motive.exe' : 'motive')).find((file) => {
    try {
      fs.accessSync(file, fs.constants.X_OK)
      return fs.statSync(file).isFile()
    } catch { return false }
  })
}

async function studioRequest(resource: string, timeout = 4000) {
  const res = await fetch(STUDIO + resource, { redirect: 'error', signal: AbortSignal.timeout(timeout) }).catch(() => {
    throw new Error('Motive Studio did not respond. Open it from Integrations › Motive.')
  })
  if (!res.ok) throw new Error(`Motive Studio returned HTTP ${res.status}.`)
  return res
}

async function isStudioOnline() {
  try {
    const res = await studioRequest('/', 2000)
    return (await res.text()).includes('<title>Motive · Image studio</title>')
  } catch { return false }
}

export async function motiveState(): Promise<MotiveState> {
  const file = executable()
  const [version, studioOnline] = await Promise.all([
    file ? run(file, ['--version'], { timeout: 3000 }).then(({ stdout }) => /^motive (\S+)/.exec(stdout.trim())?.[1] ?? null, () => null) : null,
    isStudioOnline(),
  ])
  return { version, studioOnline }
}

async function startStudio() {
  const file = executable()
  if (!file) throw new Error('Install the motive command to start Motive Studio.')
  const child = spawn(file, ['ui', '--no-open'], { detached: true, stdio: 'ignore' })
  await once(child, 'spawn')
  child.unref()
  for (let attempt = 0; attempt < 20; attempt++) {
    if (await isStudioOnline()) return
    if (child.exitCode !== null) break
    await delay(150)
  }
  throw new Error('Motive Studio could not start on port 4781.')
}

export async function openMotiveStudio() {
  if (!await isStudioOnline()) {
    startingStudio ??= startStudio().finally(() => { startingStudio = null })
    await startingStudio
  }
  await shell.openExternal(STUDIO)
  return motiveState()
}

interface StudioImage extends MotiveArchiveImage { blob: string; prompt?: string }

async function studioImages(): Promise<StudioImage[]> {
  const data = await studioRequest('/api/history').then((res) => res.json()) as { items?: StudioImage[] }
  if (!Array.isArray(data.items)) throw new Error('Invalid Motive Studio archive.')
  return data.items.filter((item) => item && SHA256.test(item.id) && SHA256.test(item.blob))
}

export async function listMotiveImages(search = '', limit = 20): Promise<MotiveArchiveImage[]> {
  const query = search.trim().toLowerCase()
  return (await studioImages())
    .filter((item) => !query || [item.name, item.prompt, item.id].some((value) => typeof value === 'string' && value.toLowerCase().includes(query)))
    .slice(0, Math.min(50, Math.max(1, Math.floor(limit))))
    .map(({ id, name, created, width, height, favorite }) => ({ id, name, created, width, height, favorite }))
}

/** A PNG can carry transparency in its color type or a tRNS chunk before its image data. */
function alphaIn(buffer: Buffer): boolean {
  if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG)) throw new Error('Motive did not return a valid PNG.')
  if (buffer[25] === 4 || buffer[25] === 6) return true
  for (let i = 8; i + 12 <= buffer.length;) {
    const type = buffer.toString('ascii', i + 4, i + 8)
    if (type === 'tRNS') return true
    if (type === 'IDAT') return false
    i += buffer.readUInt32BE(i) + 12
  }
  return false
}

export async function importMotiveImage(id: string): Promise<GeneratedAsset> {
  if (!SHA256.test(id)) throw new Error('Use an image ID from the Motive Studio archive.')
  const image = (await studioImages()).find((item) => item.id === id)
  if (!image) throw new Error('That image is missing from Motive Studio.')
  const res = await studioRequest(`/assets/image/${image.blob}`, 15_000)
  const bytes = Buffer.from(new Uint8Array(await res.arrayBuffer()))
  const alpha = alphaIn(bytes)
  if (createHash('sha256').update(bytes).digest('hex') !== image.blob) throw new Error('The archived image did not match its stored hash.')
  const file = path.join(ensureDir(path.join(mediaRoot(), 'motive-archive')), `${image.blob}.png`)
  const pending = `${file}.${randomUUID()}.tmp`
  try {
    await fs.promises.writeFile(pending, bytes, { flag: 'wx' })
    await fs.promises.rename(pending, file)
  } finally { await fs.promises.rm(pending, { force: true }) }
  return {
    name: path.basename(image.name, '.png'), kind: 'image', width: image.width, height: image.height, alpha,
    source: { type: 'file', url: mediaUrl(file), path: file, fileName: path.basename(image.name), mime: 'image/png', size: bytes.length },
    provenance: { integration: 'motive', tool: 'studio-import', prompt: image.prompt, params: { studioId: id } },
  }
}

function referencePaths(references: string[]) {
  if (!Array.isArray(references) || references.length > MOTIVE_MAX_REFERENCES) throw new Error('Choose up to five reference images.')
  return references.map((url) => {
    const file = typeof url === 'string' && url.startsWith('lumen-media:') ? mediaPath(url) : null
    if (!file || !MOTIVE_REFERENCE_FILE.test(file) || !fs.existsSync(file)) throw new Error('Each reference must be an available PNG, JPEG or WebP from project media.')
    return file
  })
}

export function stopMotiveJobs() {
  for (const controller of active) controller.abort()
}

export function generateMotiveImage(request: MotiveImageRequest): Job {
  const file = executable()
  if (!file) throw new Error('The motive command is missing. Install it to generate images.')
  const prompt = typeof request?.prompt === 'string' ? request.prompt.trim() : ''
  if (!prompt || Buffer.byteLength(prompt) > 16_000) throw new Error('Enter a prompt of up to 16,000 UTF-8 bytes.')
  const { model = MOTIVE_MODEL, size = 'auto', quality = 'high', background = 'transparent', count = 1, references = [] } = request
  if (typeof model !== 'string' || !/^[\w.:-]{1,100}$/.test(model)) throw new Error('Enter a valid Motive model name.')
  if (typeof size !== 'string' || !/^(auto|[1-9]\d{0,3}x[1-9]\d{0,3})$/.test(size)) throw new Error('Use auto or a size such as 1536x1024.')
  if (!MOTIVE_QUALITIES.includes(quality) || !MOTIVE_BACKGROUNDS.includes(background)) throw new Error('Choose a supported quality and background.')
  if (!Number.isInteger(count) || count < 1 || count > MOTIVE_MAX_IMAGES) throw new Error(`Choose 1–${MOTIVE_MAX_IMAGES} images.`)
  const refs = referencePaths(references)

  const controller = new AbortController()
  active.add(controller)
  const job = createJob('motive', `Motive — ${prompt.replace(/\s+/g, ' ').slice(0, 44)}`, () => controller.abort())
  updateJob(job.id, { message: refs.length ? 'Editing with Motive…' : 'Generating with Motive…' })
  void generate(file, job, { prompt, model, size, quality, background, count, references }, refs, controller.signal).catch((err) => {
    if (controller.signal.aborted) return
    const stderr = err instanceof Error && 'stderr' in err && typeof err.stderr === 'string' ? err.stderr.trim() : ''
    failJob(job.id, new Error((stderr || (err instanceof Error && !('cmd' in err) ? err.message : 'Motive could not generate the image.')).slice(-800)))
  }).finally(() => active.delete(controller))
  return job
}

interface ImageReport {
  job_id?: string
  background?: string
  quality?: string
  size?: string
  images: { path: string; width: number; height: number; generation_id?: string }[]
}

async function generate(file: string, job: Job, request: Required<MotiveImageRequest>, refs: string[], signal: AbortSignal) {
  const dir = jobDir('motive', job.id)
  const output = path.join(dir, 'image.png')
  const { prompt, model, quality, background, size, count, references } = request
  const command = [refs.length ? 'edit' : 'generate', '-', '--json', '--output', output, '--model', model, '--quality', quality, '--background', background, '--size', size, '--n', String(count), ...refs.flatMap((ref) => ['--image', ref])]
  try {
    const task = run(file, command, { signal, timeout: 15 * 60_000, maxBuffer: 1024 * 1024 })
    task.child.stdin?.on('error', () => {})
    task.child.stdin?.end(prompt)
    const { stdout } = await task
    signal.throwIfAborted()
    const reports = stdout.trim().split('\n').map((line) => JSON.parse(line) as ImageReport)
    const expected = new Set(Array.from({ length: count }, (_, i) => count === 1 ? output : path.join(dir, `image-${i + 1}.png`)))
    const assets: GeneratedAsset[] = []
    const warnings = new Set<string>()
    for (const report of reports) for (const image of report.images) {
      if (!expected.delete(image.path)) throw new Error('Motive reported an unexpected image path.')
      const bytes = await fs.promises.readFile(image.path)
      const alpha = alphaIn(bytes) && report.background !== 'opaque'
      const actualSize = `${image.width}x${image.height}`
      if (size !== 'auto' && actualSize !== size) warnings.add(`Returned size ${actualSize} (requested ${size}).`)
      if (quality !== 'auto' && report.quality && report.quality !== quality) warnings.add(`Reported quality ${report.quality} (requested ${quality}).`)
      if (background !== 'auto' && report.background && report.background !== background) warnings.add(`Reported background ${report.background} (requested ${background}).`)
      assets.push({
        name: count === 1 ? job.title : `${job.title} (${assets.length + 1})`, kind: 'image', width: image.width, height: image.height, alpha,
        source: { type: 'file', url: mediaUrl(image.path), path: image.path, fileName: path.basename(image.path), mime: 'image/png', size: bytes.length },
        provenance: { integration: 'motive', tool: refs.length ? 'edit' : 'generate', prompt, params: {
          model, size, quality, background, references, studioJobId: report.job_id, generationId: image.generation_id,
          reported: { size: report.size, quality: report.quality, background: report.background },
        } },
      })
    }
    if (expected.size) throw new Error(`Motive returned ${assets.length} of ${count} images.`)
    signal.throwIfAborted()
    finishJob(job.id, { assets, warnings: [...warnings], message: `${assets.length} ${assets.length === 1 ? 'image' : 'images'} saved` })
  } catch (err) {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw err
  }
}
