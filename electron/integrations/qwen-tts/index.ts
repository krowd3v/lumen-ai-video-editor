import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { promisify } from 'node:util'
import { BrowserWindow, dialog } from 'electron'
import type { Job } from '../../../shared/integrations'
import {
  QWEN_TTS_INSTRUCTION_LIMIT, QWEN_TTS_LANGUAGES, QWEN_TTS_MODELS, QWEN_TTS_TEXT_LIMIT, QWEN_TTS_VOICES,
  type QwenTtsModel, type QwenTtsRequest, type QwenTtsState,
} from '../../../shared/qwen-tts'
import { createJob, failJob, finishJob, updateJob } from '../jobs'
import { jobDir, mediaUrl, readJson, writeJson } from '../paths'
import runnerSource from './runner.py?raw'

const SETTINGS = 'qwen-tts.json'
const MODEL_FOLDERS: Record<QwenTtsModel, string> = {
  'custom-0.6b': 'Qwen0.6',
  'custom-1.7b': 'Qwen1.7',
  'design-1.7b': 'QwenDesign',
}
const MODELS = Object.keys(MODEL_FOLDERS) as QwenTtsModel[]
const supported = process.platform === 'darwin' && process.arch === 'arm64'
const pythonPath = (folder: string) => path.join(folder, '.qwen', 'bin', 'python')
const modelPath = (folder: string, model: QwenTtsModel) => path.join(folder, 'assets', MODEL_FOLDERS[model])
const runFile = promisify(execFile)
let running: AbortController | null = null

function modelsIn(folder: string): QwenTtsModel[] {
  try {
    fs.accessSync(pythonPath(folder), fs.constants.X_OK)
  } catch {
    return []
  }
  return MODELS.filter((model) => {
    const root = modelPath(folder, model)
    return ['config.json', 'model.safetensors', 'speech_tokenizer/config.json'].every((name) => fs.existsSync(path.join(root, name)))
  })
}

export function qwenTtsState(): QwenTtsState {
  const saved = readJson<{ folder?: string } | null>(SETTINGS, null)?.folder
  const folder = supported && typeof saved === 'string' && path.isAbsolute(saved) ? saved : null
  return { supported, folder, models: folder ? modelsIn(folder) : [] }
}

export async function chooseQwenTtsFolder(): Promise<QwenTtsState> {
  const state = qwenTtsState()
  if (!state.supported) return state
  const win = BrowserWindow.getFocusedWindow()
  const options = { title: 'Choose the local Qwen3-TTS folder', defaultPath: state.folder ?? undefined, properties: ['openDirectory' as const] }
  const { canceled, filePaths } = await (win ? dialog.showOpenDialog(win, options) : dialog.showOpenDialog(options))
  const folder = filePaths[0]
  if (canceled || !folder) return state
  const models = modelsIn(folder)
  if (!models.length) throw new Error('Choose a folder containing .qwen/bin/python and the Qwen model folders in assets.')
  writeJson(SETTINGS, { folder })
  return { supported, folder, models }
}

export function disconnectQwenTts(): QwenTtsState {
  if (supported) writeJson(SETTINGS, { folder: null })
  return qwenTtsState()
}

export function stopQwenTts() {
  running?.abort()
}

export function generateQwenTts(request: QwenTtsRequest): Job {
  const state = qwenTtsState()
  if (!state.folder || !state.models.includes(request?.model)) throw new Error('Choose an installed Qwen3-TTS model.')
  if (running) throw new Error('A Qwen3-TTS voiceover is already generating.')
  const text = typeof request.text === 'string' ? request.text.trim() : ''
  const instruction = typeof request.instruction === 'string' ? request.instruction.trim() : ''
  if (!text || text.length > QWEN_TTS_TEXT_LIMIT) throw new Error(`Enter up to ${QWEN_TTS_TEXT_LIMIT} characters of narration.`)
  if (instruction.length > QWEN_TTS_INSTRUCTION_LIMIT) throw new Error(`Use up to ${QWEN_TTS_INSTRUCTION_LIMIT} characters for the voice instructions.`)
  if (!QWEN_TTS_LANGUAGES.includes(request.language) || !QWEN_TTS_VOICES.includes(request.voice)) throw new Error('Choose a Qwen3-TTS language and speaker.')
  if (request.model === 'design-1.7b' && !instruction) throw new Error('Describe the voice you want to design.')
  if (request.model === 'custom-0.6b' && instruction) throw new Error('Choose CustomVoice 1.7B to use delivery instructions.')

  const controller = new AbortController()
  running = controller
  const title = `Qwen3-TTS — ${text.replace(/\s+/g, ' ').slice(0, 40)}`
  const job = createJob('qwen-tts', title, () => controller.abort())
  const req = { ...request, text, instruction }
  updateJob(job.id, { message: `Synthesizing locally with ${QWEN_TTS_MODELS[req.model]}…` })
  void synthesize(state.folder, req, job, controller.signal).catch((err) => {
    if (controller.signal.aborted) return
    const stderr = err instanceof Error && 'stderr' in err && typeof err.stderr === 'string' ? err.stderr.trim().split('\n').at(-1) : undefined
    const detail = stderr || (err instanceof Error && !('cmd' in err) ? err.message : 'Check the local MLX Audio runtime and model files.')
    failJob(job.id, new Error(detail.slice(0, 300)))
  }).finally(() => { running = null })
  return job
}

async function synthesize(folder: string, req: QwenTtsRequest, job: Job, signal: AbortSignal) {
  const dir = jobDir('qwen-tts', job.id)
  const output = path.join(dir, 'voiceover.wav')
  try {
    const run = runFile(pythonPath(folder), ['-I', '-B', '-c', runnerSource], {
      signal,
      timeout: 10 * 60_000,
      env: { ...process.env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', HF_HUB_DISABLE_TELEMETRY: '1' },
    })
    run.child.stdin?.on('error', () => {})
    run.child.stdin?.end(JSON.stringify({ ...req, model_path: modelPath(folder, req.model), output }))
    const { stdout } = await run
    signal.throwIfAborted()
    const { duration } = JSON.parse(stdout.trim().split('\n').at(-1) ?? '{}') as { duration?: number }
    const size = fs.statSync(output).size
    if (typeof duration !== 'number' || !Number.isFinite(duration) || duration <= 0 || size <= 44) throw new Error('Qwen3-TTS returned no playable audio.')
    finishJob(job.id, {
      assets: [{
        name: job.title,
        kind: 'audio',
        duration,
        source: { type: 'file', url: mediaUrl(output), path: output, mime: 'audio/wav', fileName: path.basename(output), size },
        provenance: {
          integration: 'qwen-tts', tool: 'text-to-speech', prompt: req.text,
          params: { model: req.model, language: req.language, ...(req.model !== 'design-1.7b' && { voice: req.voice }), ...(req.instruction && { instruction: req.instruction }) },
        },
      }],
    })
  } catch (err) {
    await fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {})
    throw err
  }
}
