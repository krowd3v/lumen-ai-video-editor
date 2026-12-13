import { ArrowRight, ExternalLink, ImagePlus, Images, RefreshCw, Search } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import type { MotiveArchiveImage } from '@shared/motive'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import { useUI } from '@/editor/ui-store'
import { useGenerate } from '@/features/assets/generate-store'
import { useBridge } from '@/integrations/bridge'
import { api, importMotiveImage, openMotiveStudio, refreshMotive, useIntegrations } from '@/integrations/store'
import { Card, IconTile, PaneHeader, StatusDot } from './parts'

export function MotivePane({ openMcp }: { openMcp: () => void }) {
  const state = useIntegrations((s) => s.motive)
  const mcpRunning = useBridge((s) => s.status.running)
  const [busy, setBusy] = useState(false)
  const [search, setSearch] = useState('')
  const [images, setImages] = useState<MotiveArchiveImage[] | null>(null)
  const [selected, setSelected] = useState('')
  useEffect(() => { void refreshMotive() }, [])

  const act = async (action: () => Promise<void>) => {
    setBusy(true)
    try { await action() }
    catch (error) { toast.error(error instanceof Error ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(error)) }
    finally { setBusy(false) }
  }

  const loadArchive = () => act(async () => {
    if (!api) return
    const results = await api.motive.history(search, 20)
    setImages(results)
    setSelected(results[0]?.id ?? '')
  })

  return (
    <div className="space-y-4">
      <PaneHeader icon={<IconTile tone="mcp"><Images /></IconTile>} title="Motive" subtitle="Generate or edit images using your Codex sign-in, and use your Motive Studio archive in this project." />
      <Card className="space-y-3">
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm text-fg">
          <span className="inline-flex items-center gap-2"><StatusDot status={state?.version ? 'ready' : 'missing'} />{state?.version ? `motive ${state.version}` : 'motive command unavailable'}</span>
          <span className="inline-flex items-center gap-2"><StatusDot status={state?.studioOnline ? 'ready' : 'disconnected'} />{state?.studioOnline ? 'Studio connected' : 'Studio offline'}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={busy || (!state?.version && !state?.studioOnline)} onClick={() => void act(openMotiveStudio)}><ExternalLink /> Open Motive Studio</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void act(refreshMotive)}><RefreshCw /> Refresh status</Button>
          {state?.version && <Button size="sm" variant="primary" onClick={() => {
            useGenerate.setState({ engine: 'media', mode: 'image', imageGenerator: 'motive' })
            useUI.getState().setLeftTab('generate')
            useIntegrations.setState({ hubOpen: false })
          }}><ImagePlus /> Generate image</Button>}
        </div>
      </Card>

      {state?.studioOnline && (
        <Card className="space-y-3">
          <div className="text-sm font-medium text-fg">Studio archive</div>
          <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void loadArchive() }}>
            <Input aria-label="Search the Motive archive" placeholder="Search or load recent images" value={search} onChange={(event) => setSearch(event.target.value)} />
            <Button size="sm" type="submit" variant="secondary" disabled={busy}><Search /> {search.trim() ? 'Search' : 'Load recent'}</Button>
          </form>
          {images?.length ? (
            <div className="flex gap-2">
              <Select aria-label="Motive Studio image" className="min-w-0 flex-1" value={selected} onChange={setSelected} options={images.map((image) => ({ value: image.id, label: `${image.name} · ${image.width} × ${image.height}` }))} />
              <Button size="sm" variant="secondary" disabled={busy || !selected} onClick={() => void act(async () => {
                await importMotiveImage(selected)
                toast.success('Motive image added to Media')
              })}>Import into Media</Button>
            </div>
          ) : images && <p className="text-xs text-fg-4">No matching images.</p>}
        </Card>
      )}

      <Card className="space-y-2">
        <div className="text-sm font-medium text-fg">Copilot and MCP</div>
        <p className="text-xs leading-relaxed text-fg-3">Use <code>generate_motive_image</code>, <code>list_motive_images</code> and <code>import_motive_image</code> through Lumen’s MCP server.</p>
        <Button size="sm" variant="secondary" onClick={openMcp}>Lumen MCP server <StatusDot status={mcpRunning ? 'ready' : 'disconnected'} /> <ArrowRight /></Button>
      </Card>
    </div>
  )
}
