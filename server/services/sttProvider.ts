import { speechWorker, type AcousticSummary, type AcousticWordTiming, type SpeechAnalysisResult } from './speechWorker.js'

export type SttStatus = 'processing' | 'completed' | 'transcription_failed' | 'manual_review_required'

export interface SttResult {
  status: SttStatus
  transcript: string | null
  confidence: number | null
  provider: string
  words: AcousticWordTiming[]
  acoustic: AcousticSummary | null
  error?: string
}

export async function transcribeAudio(audioPath: string): Promise<SttResult> {
  const res: SpeechAnalysisResult = await speechWorker.analyze(audioPath)
  return {
    status: res.status,
    transcript: res.transcript,
    confidence: res.confidence,
    provider: res.provider,
    words: res.words || [],
    acoustic: res.acoustic || null,
    error: res.error,
  }
}
