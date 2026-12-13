import { X } from 'lucide-react'
import { MOTIVE_BACKGROUNDS, MOTIVE_MAX_IMAGES, MOTIVE_MAX_REFERENCES, MOTIVE_QUALITIES, MOTIVE_REFERENCE_FILE, type MotiveImageRequest } from '@shared/motive'
import { IconButton } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select } from '@/components/ui/select'
import type { Asset } from '@/editor/types'

export type MotiveOptionsValue = Required<Pick<MotiveImageRequest, 'size' | 'quality' | 'background' | 'count'>> & { referenceIds: string[] }

export function motiveReferences(assets: Record<string, Asset>) {
  return Object.values(assets).filter((asset) => asset.kind === 'image' && asset.source.type === 'file'
    && asset.source.url.startsWith('lumen-media:') && MOTIVE_REFERENCE_FILE.test(asset.source.fileName))
}

const SIZES = [
  { value: 'auto', label: 'Auto size' },
  { value: '1024x1024', label: 'Square · 1024 × 1024' },
  { value: '1536x1024', label: 'Landscape · 1536 × 1024' },
  { value: '1024x1536', label: 'Portrait · 1024 × 1536' },
]
const label = (value: string) => value[0].toUpperCase() + value.slice(1)

export function MotiveOptions({ value, onChange, images }: { value: MotiveOptionsValue; onChange: (value: MotiveOptionsValue) => void; images: Asset[] }) {
  const { size, quality, background, count, referenceIds } = value
  const available = images.filter((asset) => !referenceIds.includes(asset.id))
  return (
    <div className="space-y-2">
      <Select aria-label="Motive image size" value={size} onChange={(size) => onChange({ ...value, size })} className="w-full" options={SIZES} />
      <div className="grid grid-cols-2 gap-2">
        <Select aria-label="Motive quality" value={quality} onChange={(quality) => onChange({ ...value, quality })} options={MOTIVE_QUALITIES.map((value) => ({ value, label: `${label(value)} quality` }))} />
        <Select aria-label="Motive background" value={background} onChange={(background) => onChange({ ...value, background })} options={MOTIVE_BACKGROUNDS.map((value) => ({ value, label: `${label(value)} bg` }))} />
      </div>
      <label className="flex items-center justify-between gap-2 text-xs text-fg-3">
        Images <Input type="number" min={1} max={MOTIVE_MAX_IMAGES} value={count} onChange={(event) => onChange({ ...value, count: event.target.valueAsNumber || 1 })} className="h-7 w-16" />
      </label>
      {(referenceIds.length > 0 || available.length > 0) && (
        <div className="space-y-1">
          {referenceIds.map((id, index) => {
            const image = images.find((asset) => asset.id === id)
            return (
              <div key={id} className="flex items-center gap-2 rounded-md bg-white/5 px-2 py-1 text-xs text-fg-3">
                <span className="min-w-0 flex-1 truncate">Reference {index + 1} · {image?.name ?? 'Missing image'}</span>
                <IconButton size="xs" label={`Remove reference ${index + 1}`} onClick={() => onChange({ ...value, referenceIds: referenceIds.filter((reference) => reference !== id) })}><X /></IconButton>
              </div>
            )
          })}
          {referenceIds.length < MOTIVE_MAX_REFERENCES && available.length > 0 && (
            <Select aria-label="Add Motive reference" value="add" onChange={(id) => onChange({ ...value, referenceIds: [...referenceIds, id] })} className="w-full"
              options={[{ value: 'add', label: 'Add a reference from Media', disabled: true }, ...available.map((asset) => ({ value: asset.id, label: asset.name }))]} />
          )}
        </div>
      )}
    </div>
  )
}
