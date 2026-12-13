export const QWEN_TTS_MODELS = {
  'custom-0.6b': 'CustomVoice · 0.6B',
  'custom-1.7b': 'CustomVoice · 1.7B',
  'design-1.7b': 'VoiceDesign · 1.7B',
} as const

export const QWEN_TTS_VOICES = ['Ryan', 'Aiden', 'Vivian', 'Serena', 'Uncle_Fu', 'Dylan', 'Eric', 'Ono_Anna', 'Sohee'] as const
export const QWEN_TTS_LANGUAGES = ['Auto', 'English', 'German', 'Chinese', 'Japanese', 'Korean', 'French', 'Italian', 'Portuguese', 'Russian', 'Spanish'] as const
export const QWEN_TTS_TEXT_LIMIT = 2000
export const QWEN_TTS_INSTRUCTION_LIMIT = 1000
export const QWEN_TTS_DEFAULT_MODEL = 'custom-1.7b'

export type QwenTtsModel = keyof typeof QWEN_TTS_MODELS
export type QwenTtsVoice = (typeof QWEN_TTS_VOICES)[number]
export type QwenTtsLanguage = (typeof QWEN_TTS_LANGUAGES)[number]

export function defaultQwenTtsModel(models: QwenTtsModel[]) {
  return models.includes(QWEN_TTS_DEFAULT_MODEL) ? QWEN_TTS_DEFAULT_MODEL : models[0]
}

export interface QwenTtsState {
  supported: boolean
  folder: string | null
  models: QwenTtsModel[]
}

export interface QwenTtsRequest {
  model: QwenTtsModel
  text: string
  language: QwenTtsLanguage
  voice: QwenTtsVoice
  instruction: string
}
