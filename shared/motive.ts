export const MOTIVE_MODEL = 'gpt-image-2'
export const MOTIVE_QUALITIES = ['low', 'medium', 'high', 'auto'] as const
export const MOTIVE_BACKGROUNDS = ['transparent', 'opaque', 'auto'] as const
export const MOTIVE_MAX_REFERENCES = 5
export const MOTIVE_MAX_IMAGES = 16
export const MOTIVE_REFERENCE_FILE = /\.(png|jpe?g|webp)$/i

export interface MotiveState {
  version: string | null
  studioOnline: boolean
}

export interface MotiveImageRequest {
  prompt: string
  model?: string
  size?: string
  quality?: (typeof MOTIVE_QUALITIES)[number]
  background?: (typeof MOTIVE_BACKGROUNDS)[number]
  count?: number
  /** Ordered URLs for still images already registered in this project. */
  references?: string[]
}

export interface MotiveArchiveImage {
  id: string
  name: string
  width: number
  height: number
  created: number
  favorite: boolean
}
