import { ArrowRight, AudioLines, FolderOpen, Unplug } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { QWEN_TTS_MODELS } from '@shared/qwen-tts'
import { Button } from '@/components/ui/button'
import { useUI } from '@/editor/ui-store'
import { useGenerate } from '@/features/assets/generate-store'
import { useBridge } from '@/integrations/bridge'
import { chooseQwenTtsFolder, disconnectQwenTts, useIntegrations } from '@/integrations/store'
import { Card, IconTile, StatusDot } from './parts'

export function QwenTtsPane({ openMcp }: { openMcp: () => void }) {
  const state = useIntegrations((s) => s.qwenTts)
  const mcpRunning = useBridge((s) => s.status.running)
  const [busy, setBusy] = useState(false)
  const connected = Boolean(state?.models.length)

  const update = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (err) {
      toast.error(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <header className="mb-6 flex items-start gap-4">
        <IconTile tone="mcp"><AudioLines /></IconTile>
        <div>
          <h2 className="text-xl font-semibold tracking-tight text-fg">Qwen3-TTS</h2>
          <p className="mt-0.5 text-sm leading-relaxed text-fg-3">Generate voiceovers on your Mac with MLX. Choose a preset speaker or describe a new voice.</p>
        </div>
      </header>

      <Card className="space-y-3">
        <div className="flex items-center gap-2 text-sm font-medium text-fg">
          <StatusDot status={connected ? 'ready' : 'disconnected'} /> {connected ? 'Connected locally' : 'Connect a local model folder'}
        </div>
        {state?.folder && <p className="break-all font-mono text-2xs text-fg-4">{state.folder}</p>}
        {!connected && <p className="text-xs text-fg-3">Choose the folder with the MLX Audio runtime and the Qwen3-TTS model weights.</p>}
        {connected && (
          <ul className="flex flex-wrap gap-2">
            {state?.models.map((model) => <li key={model} className="rounded-md bg-white/5 px-2 py-1 text-xs text-fg-2">{QWEN_TTS_MODELS[model]}</li>)}
          </ul>
        )}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={connected ? 'secondary' : 'primary'} disabled={busy} onClick={() => void update(chooseQwenTtsFolder)}>
            <FolderOpen /> {connected ? 'Change folder' : 'Choose folder'}
          </Button>
          {state?.folder && (
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => void update(disconnectQwenTts)}>
              <Unplug /> Disconnect
            </Button>
          )}
        </div>
      </Card>

      <Card className="space-y-2">
        <div className="text-sm font-medium text-fg">Copilot and MCP</div>
        <p className="text-xs leading-relaxed text-fg-3">Copilot can list models and generate voiceovers. External clients use <code>list_qwen_tts_voices</code> and <code>generate_qwen_voiceover</code> through Lumen’s MCP server.</p>
        <Button size="sm" variant="secondary" onClick={openMcp}>
          Lumen MCP server <StatusDot status={mcpRunning ? 'ready' : 'disconnected'} /> <ArrowRight />
        </Button>
      </Card>

      {connected && (
        <Button variant="primary" onClick={() => {
          useGenerate.setState({ engine: 'media', mode: 'voice', voiceGenerator: 'qwen-tts' })
          useUI.getState().setLeftTab('generate')
          useIntegrations.setState({ hubOpen: false })
        }}>
          Make a voiceover
        </Button>
      )}
    </div>
  )
}
