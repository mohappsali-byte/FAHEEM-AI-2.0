import { Router, type Request, type Response } from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { isGeminiConfigured, transcribeAudioWithGemini, type GeminiTranscriptionResult } from '../services/gemini.js'
import { evaluateReadingLocally } from '../services/arabicEvaluator.js'
import { tokenizeDiacritizedReference } from '../services/arabicPhonetics.js'
import { transcribeAudio, type SttResult } from '../services/sttProvider.js'
import { speechWorker, type AcousticSummary, type AcousticWordTiming } from '../services/speechWorker.js'
import {
  analyzeAudioSignalWithFfmpeg,
  isFfmpegAvailable,
  transcodeAudioToWav,
} from '../services/audioSignal.js'
import { getDb, getAudioStorageDir } from '../db.js'
import { cleanText, isValidId } from '../validation.js'
import { resolveActor } from '../auth.js'

export interface EvaluateRouteDeps {
  isGeminiConfigured?: () => boolean
  transcribeWithGemini?: (buf: Buffer, mime: string) => Promise<GeminiTranscriptionResult>
  analyzeAudioSignal?: (audioPath: string) => Promise<AcousticSummary>
  transcodeToWav?: (audioPath: string) => Promise<Buffer>
  isFfmpegAvailable?: () => boolean
  isWhisperInstalled?: () => boolean
  transcribeWithWhisper?: (audioPath: string) => Promise<SttResult>
}

function hasReadableArabicWords(text: string): boolean {
  return tokenizeDiacritizedReference(String(text || '')).length > 0
}

function arabicMessageForAsrFailure(errorCode: string): string {
  switch (errorCode) {
    case 'SILENT_AUDIO':
      return 'التسجيل الصوتي صامت أو شديد الانخفاض. اقترب من الميكروفون واقرأ بصوت واضح ثم أعد المحاولة.'
    case 'EMPTY_SPEECH_DETECTED':
      return 'لم يتم التقاط كلمات عربية واضحة من التسجيل. تأكد من الوضوح والبعد المناسب عن الميكروفون ثم أعد المحاولة.'
    case 'AUDIO_DECODE_FAILED':
      return 'تعذر فك ترميز الملف الصوتي المسجل. أعد التسجيل أو جرّب متصفحاً آخر.'
    case 'GEMINI_RATE_LIMITED':
      return 'محرك التحليل الصوتي مزدحم مؤقتاً. تسجيلك محفوظ بأمان — اضغط «إعادة التحليل» بعد لحظات.'
    case 'GEMINI_AUTH_ERROR':
      return 'تعذر الاتصال بخدمة التحليل الصوتي بسبب إعدادات الخادم. تسجيلك محفوظ بأمان ويمكنك إعادة المحاولة لاحقاً.'
    case 'GEMINI_API_KEY_NOT_CONFIGURED':
    case 'ASR_ENGINE_UNAVAILABLE':
      return 'محرك التفريغ الصوتي غير متاح حالياً على الخادم. تسجيلك محفوظ بأمان — اضغط «إعادة التحليل» دون الحاجة لإعادة التسجيل.'
    default:
      return 'تعذر إكمال التحليل الصوتي الآن. تسجيلك محفوظ بأمان — اضغط «إعادة التحليل» للمحاولة مجدداً.'
  }
}

export function createEvaluateRouter(deps: EvaluateRouteDeps = {}): Router {
  const router = Router()

  const checkGemini = deps.isGeminiConfigured ?? isGeminiConfigured
  const runGeminiAsr = deps.transcribeWithGemini ?? transcribeAudioWithGemini
  const runFfmpegSignal = deps.analyzeAudioSignal ?? analyzeAudioSignalWithFfmpeg
  const runWavTranscode = deps.transcodeToWav ?? transcodeAudioToWav
  const checkFfmpeg = deps.isFfmpegAvailable ?? isFfmpegAvailable
  const checkWhisper = deps.isWhisperInstalled ?? (() => speechWorker.isPreinstalledSync())
  const runWhisper = deps.transcribeWithWhisper ?? transcribeAudio

  router.get('/evaluation-status', (_req: Request, res: Response) => {
    const geminiConfigured = checkGemini()
    const ffmpegAvailable = checkFfmpeg()
    const whisperAvailable = checkWhisper()
    res.json({
      geminiAvailable: geminiConfigured,
      geminiEnabledForStudents: geminiConfigured,
      geminiKeyConfigured: geminiConfigured,
      ffmpegAvailable,
      whisperAvailable,
      privacyMode: geminiConfigured ? 'hybrid-gemini-acoustic' : 'minors-local-only',
      activeProvider: geminiConfigured
        ? 'gemini-asr-plus-ffmpeg-dsp'
        : whisperAvailable
          ? 'local-faster-whisper-plus-ffmpeg-dsp'
          : 'ffmpeg-dsp-only',
      model: geminiConfigured ? 'gemini-3.5-transcribe' : whisperAvailable ? 'whisper' : 'none',
      hybridEnabled: geminiConfigured,
      audioRecordingEnabled: true,
    })
  })

  router.post('/evaluate-reading', async (req: Request, res: Response) => {
    const actor = await resolveActor(req)
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>

    const target = cleanText(body.target, 5000)
    const browserTranscript = cleanText(body.transcript, 5000)
    const audioId = typeof body.audioId === 'string' && isValidId(body.audioId) ? cleanText(body.audioId, 128) : null
    const durationSec = typeof body.durationSec === 'number' && Number.isFinite(body.durationSec)
      ? body.durationSec
      : null

    if (!target) {
      res.status(400).json({ error: 'Target text is required', code: 'BAD_REQUEST' })
      return
    }

    let effectiveTranscript = ''
    let acoustic: AcousticSummary | null = null
    let wordTimings: AcousticWordTiming[] = []
    let asrProvider = 'browser-stt'
    let asrConfidence: number | null = null
    let sttInfo: { provider: string; confidence: number | null; status: string; error?: string; errorCode?: string } = {
      provider: 'browser-stt',
      confidence: null,
      status: hasReadableArabicWords(browserTranscript) ? 'completed' : 'failed',
    }

    if (audioId) {
      if (!actor) {
        res.status(401).json({ error: 'Authentication required to analyze stored audio', code: 'AUTH_REQUIRED' })
        return
      }
      const db = getDb()
      const audioRow = db
        .prepare('SELECT id, student_id, filename, mime_type, duration_sec FROM audio_recordings WHERE id = ?')
        .get(audioId) as
        | { id: string; student_id: string; filename: string; mime_type: string; duration_sec: number | null }
        | undefined

      if (!audioRow) {
        res.status(404).json({
          ok: false,
          analysisStatus: 'failed',
          errorCode: 'AUDIO_NOT_FOUND',
          error: 'التسجيل الصوتي غير موجود على الخادم.',
        })
        return
      }
      if (actor.kind !== 'teacher' && audioRow.student_id !== actor.id) {
        res.status(403).json({
          ok: false,
          analysisStatus: 'failed',
          errorCode: 'FORBIDDEN',
          error: 'Access denied to this recording',
        })
        return
      }

      const baseDir = getAudioStorageDir()
      const audioPath = path.resolve(baseDir, audioRow.filename)
      if (!audioPath.startsWith(baseDir + path.sep) || !fs.existsSync(audioPath)) {
        res.status(404).json({
          ok: false,
          analysisStatus: 'failed',
          errorCode: 'AUDIO_FILE_MISSING',
          error: 'ملف التسجيل الصوتي غير موجود على الخادم.',
          audioId,
        })
        return
      }

      // 1) تحليل الإشارة الصوتية السريع عبر ffmpeg + Node DSP (<100ms)
      if (checkFfmpeg()) {
        try {
          acoustic = await runFfmpegSignal(audioPath)
        } catch (decodeErr) {
          const msg = decodeErr instanceof Error ? decodeErr.message : String(decodeErr)
          console.warn('[evaluate] Audio DSP decode failed:', msg)
          res.status(422).json({
            ok: false,
            analysisStatus: 'failed',
            errorCode: 'AUDIO_DECODE_FAILED',
            error: arabicMessageForAsrFailure('AUDIO_DECODE_FAILED'),
            audioId,
          })
          return
        }

        if (acoustic.isSilentOrInaudible) {
          res.status(422).json({
            ok: false,
            analysisStatus: 'silent_audio',
            errorCode: 'SILENT_AUDIO',
            error: arabicMessageForAsrFailure('SILENT_AUDIO'),
            audioId,
            durationSec: acoustic.durationSec ?? durationSec,
            acousticMetrics: acoustic,
          })
          return
        }
      }

      let asrErrorCode = ''
      let asrErrorMsg = ''

      // 2) التفريغ الصوتي الأولي عبر Gemini API (يدعم صيغ الهواتف Android / iOS كافة)
      if (checkGemini()) {
        try {
          let audioBuffer: Buffer = fs.readFileSync(audioPath)
          let uploadMime = audioRow.mime_type || 'audio/webm'
          if (uploadMime === 'audio/3gpp' || uploadMime === 'audio/aac') {
            audioBuffer = await runWavTranscode(audioPath)
            uploadMime = 'audio/wav'
          }
          const gRes = await runGeminiAsr(audioBuffer, uploadMime)
          if (gRes.ok && gRes.transcript && hasReadableArabicWords(gRes.transcript)) {
            effectiveTranscript = gRes.transcript
            asrProvider = gRes.provider
            asrConfidence = 0.92
            sttInfo = {
              provider: gRes.provider,
              confidence: 0.92,
              status: 'completed',
            }
          } else if (gRes.ok && gRes.emptySpeech) {
            asrErrorCode = 'EMPTY_SPEECH_DETECTED'
            asrErrorMsg = 'Model detected no clear spoken words'
          } else {
            asrErrorCode = gRes.errorCode || 'GEMINI_TRANSCRIPTION_FAILED'
            asrErrorMsg = gRes.error || 'Gemini transcription failed'
          }
        } catch (gemErr) {
          asrErrorCode = 'GEMINI_TRANSCRIPTION_FAILED'
          asrErrorMsg = gemErr instanceof Error ? gemErr.message : String(gemErr)
        }
      } else {
        asrErrorCode = 'GEMINI_API_KEY_NOT_CONFIGURED'
      }

      // 3) محاولة احتياطية عبر faster-whisper المحلي فقط إذا كان مثبّتاً مسبقاً (دون حظر الخادم بتحميل PyPI)
      if (!effectiveTranscript && checkWhisper()) {
        const wRes = await runWhisper(audioPath)
        if (!acoustic && wRes.acoustic) {
          acoustic = wRes.acoustic
          if (acoustic.isSilentOrInaudible) {
            res.status(422).json({
              ok: false,
              analysisStatus: 'silent_audio',
              errorCode: 'SILENT_AUDIO',
              error: arabicMessageForAsrFailure('SILENT_AUDIO'),
              audioId,
              durationSec: acoustic.durationSec ?? durationSec,
              acousticMetrics: acoustic,
            })
            return
          }
        }

        const whisperText = String(wRes.transcript || '').trim()
        const conf = typeof wRes.confidence === 'number' ? wRes.confidence : null
        const activeSpeech = acoustic?.activeSpeechSec ?? 0
        const suspiciousLowConf = conf !== null && conf < 0.2 && activeSpeech >= 2.0
        if (whisperText && hasReadableArabicWords(whisperText) && !suspiciousLowConf) {
          effectiveTranscript = whisperText
          wordTimings = wRes.words || []
          asrProvider = wRes.provider
          asrConfidence = conf
          sttInfo = {
            provider: wRes.provider,
            confidence: conf,
            status: 'completed',
          }
        } else if (!asrErrorCode || asrErrorCode === 'GEMINI_API_KEY_NOT_CONFIGURED') {
          asrErrorCode = suspiciousLowConf ? 'LOW_CONFIDENCE_ASR' : 'ASR_ENGINE_UNAVAILABLE'
          asrErrorMsg = wRes.error || 'Local Whisper returned insufficient transcription'
        }
      } else if (!effectiveTranscript && !asrErrorCode) {
        asrErrorCode = 'ASR_ENGINE_UNAVAILABLE'
      }

      // 4) استخدام تفريغ المتصفح فقط إذا احتوى كلمات عربية فعلية مقروءة (مثل سطح المكتب)
      if (!effectiveTranscript && hasReadableArabicWords(browserTranscript)) {
        effectiveTranscript = browserTranscript
        asrProvider = 'browser-stt'
        asrConfidence = null
        sttInfo = {
          provider: 'browser-stt',
          confidence: null,
          status: 'completed',
          errorCode: asrErrorCode || undefined,
        }
      }

      // 5) إذا تعذّر التفريغ الصوتي نهائياً — لا نُعيد نجاحاً مزيفاً ولا درجات null كإجراء مكتمل!
      if (!effectiveTranscript) {
        const finalCode = asrErrorCode || 'ASR_ENGINE_UNAVAILABLE'
        const httpStatus = finalCode === 'EMPTY_SPEECH_DETECTED' ? 422 : 503
        res.status(httpStatus).json({
          ok: false,
          analysisStatus: 'failed',
          errorCode: finalCode,
          error: arabicMessageForAsrFailure(finalCode),
          audioId,
          durationSec: acoustic?.durationSec ?? durationSec ?? audioRow.duration_sec ?? null,
          acousticMetrics: acoustic,
          sttInfo: {
            provider: 'none',
            confidence: null,
            status: 'failed',
            errorCode: finalCode,
            error: asrErrorMsg || undefined,
          },
        })
        return
      }
    } else {
      // لم يُرفق تسجيل صوتي — نقبل فقط في حال وجود تفريغ نصي عربي فعلي
      if (!hasReadableArabicWords(browserTranscript)) {
        res.status(422).json({
          ok: false,
          analysisStatus: 'failed',
          errorCode: 'NO_SPEECH_DETECTED',
          error: 'لم يصل صوت أو كلام عربي واضح. تأكد من الميكروفون واقرأ النص بصوت مسموع ثم أعد المحاولة.',
        })
        return
      }
      effectiveTranscript = browserTranscript
    }

    const audioAnalyzed = Boolean(acoustic)
    const localEval = evaluateReadingLocally({
      target,
      transcript: effectiveTranscript,
      browserTranscript,
      durationSec: acoustic?.durationSec ?? durationSec,
      wordTimings,
      acoustic,
      asrProvider,
      asrConfidence,
      audioAnalyzed,
    })

    if (localEval.score === null || !localEval.hasTranscript) {
      res.status(422).json({
        ok: false,
        analysisStatus: 'failed',
        errorCode: 'EMPTY_SPEECH_DETECTED',
        error: arabicMessageForAsrFailure('EMPTY_SPEECH_DETECTED'),
        audioId,
        durationSec: localEval.durationSec,
        acousticMetrics: localEval.acousticMetrics,
      })
      return
    }

    const usedGemini = localEval.transcriptSource === 'server-gemini-asr'
    res.json({
      ok: true,
      analysisStatus: 'completed',
      score: localEval.score,
      wordAccuracy: localEval.wordAccuracy,
      wcpm: localEval.wcpm,
      durationSec: localEval.durationSec,
      verdict: localEval.verdict,
      hasTranscript: localEval.hasTranscript,
      transcript: effectiveTranscript,
      browserTranscript,
      transcriptSource: localEval.transcriptSource,
      audioAnalyzed: localEval.audioAnalyzed,
      subScores: localEval.subScores,
      tashkeelVerification: localEval.tashkeelVerification,
      scoreBreakdown: localEval.scoreBreakdown,
      acousticMetrics: localEval.acousticMetrics,
      timelineErrors: localEval.timelineErrors,
      phoneticConfusions: localEval.phoneticConfusions,
      maddIssues: localEval.maddIssues,
      source: localEval.source,
      aiStatus: usedGemini ? 'gemini_asr_active' : 'local_acoustic_only',
      privacyMode: usedGemini ? 'hybrid-gemini-acoustic' : 'minors-local-only',
      sttInfo,
      localMetrics: {
        rawScore: localEval.score,
        wordAccuracy: localEval.wordAccuracy,
        matchedWords: localEval.counts.correct,
        totalWords: localEval.totalWords,
        counts: localEval.counts,
        wcpm: localEval.wcpm,
        formula: localEval.formula,
      },
      ops: localEval.ops,
      letters: localEval.letters,
      tip: localEval.tip,
      notes: localEval.notes,
      remedialExercises: localEval.remedialExercises,
      limitations: localEval.limitations,
      gemini: null,
      evaluatedBy: actor?.displayName || 'محرك فهيم الصوتي اللغوي',
      timestamp: new Date().toISOString(),
    })
  })

  return router
}
