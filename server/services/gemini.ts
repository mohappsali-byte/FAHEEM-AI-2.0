import { GoogleGenAI } from '@google/genai'

export interface GeminiEvaluationRequest {
  target: string
  transcript: string
  level?: string
  focusTip?: string
  audioBase64?: string
  audioMime?: string
}

export interface ArticulationNote {
  letter: string
  mukhraj: string
  observation: string
}

export interface GeminiEvaluationResult {
  aiScore: number
  pronunciationAccuracy: number
  tashkeelAccuracy: number
  articulationNotes: ArticulationNote[]
  strengths: string[]
  improvements: string[]
  pedagogicalTip: string
  teacherFeedback: string
}

function resolveGeminiApiKey(): string {
  return String(
    process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY ||
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      '',
  ).trim()
}

export function isGeminiConfigured(): boolean {
  return Boolean(resolveGeminiApiKey())
}

let _aiClient: GoogleGenAI | null = null
let _aiClientKey = ''

function getGenAI(): GoogleGenAI | null {
  const apiKey = resolveGeminiApiKey()
  if (!apiKey) return null
  if (!_aiClient || _aiClientKey !== apiKey) {
    _aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    })
    _aiClientKey = apiKey
  }
  return _aiClient
}

function sanitizeGeminiAudioMime(rawMime: string): string {
  const base = String(rawMime || 'audio/webm').split(';')[0].trim().toLowerCase()
  if (base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'audio/mp4a-latm') return 'audio/mp4'
  if (base === 'audio/x-wav') return 'audio/wav'
  if (base === 'audio/x-aac') return 'audio/aac'
  if (base === 'audio/mp3') return 'audio/mpeg'
  return base || 'audio/webm'
}

export interface GeminiTranscriptionResult {
  ok: boolean
  transcript: string
  emptySpeech: boolean
  provider: string
  errorCode?: string
  error?: string
}

/**
 * تفريغ قراءة الطالب العربية حرفياً من الصوت باستخدام Gemini (بدون تصحيح تلقائي للأخطاء).
 */
export async function transcribeAudioWithGemini(
  audioBuffer: Buffer,
  rawMimeType: string,
): Promise<GeminiTranscriptionResult> {
  const ai = getGenAI()
  if (!ai) {
    return {
      ok: false,
      transcript: '',
      emptySpeech: false,
      provider: 'gemini-unconfigured',
      errorCode: 'GEMINI_API_KEY_NOT_CONFIGURED',
      error: 'GEMINI_API_KEY not configured on server',
    }
  }

  const mimeType = sanitizeGeminiAudioMime(rawMimeType)
  const audioBase64 = audioBuffer.toString('base64')
  const prompt = [
    'استمع إلى التسجيل الصوتي العربي بدقة، واكتب الكلام العربي المنطوق حرفياً كما نُطق فعلاً.',
    'قواعد صارمة:',
    '1. لا تصحّح أخطاء القارئ أو تبديلات الحروف أو الكلمات الناقصة أو المكررة.',
    '2. أخرج النص العربي المنطوق فقط دون أي مقدمات أو شروحات أو علامات تنصيص.',
    '3. إذا كان التسجيل صامتاً تماماً أو خالياً من كلام واضح، أعد الكلمة الإنجليزية التالية فقط: EMPTY',
  ].join('\n')

  const models = ['gemini-3.5-transcribe', 'gemini-4-hydrogen']
  let lastErrMsg = ''
  let lastErrCode = 'GEMINI_TRANSCRIPTION_FAILED'

  for (const model of models) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [
          { inlineData: { mimeType, data: audioBase64 } },
          prompt,
        ],
      })

      const raw = String(response.text || '')
        .trim()
        .replace(/^```[\s\S]*?\n/, '')
        .replace(/```$/g, '')
        .replace(/^["«]+|["»]+$/g, '')
        .trim()

      if (!raw || /^EMPTY$/i.test(raw)) {
        return {
          ok: true,
          transcript: '',
          emptySpeech: true,
          provider: `gemini:${model}`,
        }
      }

      return {
        ok: true,
        transcript: raw,
        emptySpeech: false,
        provider: `gemini:${model}`,
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      lastErrMsg = msg
      if (/401|403|API_KEY_INVALID|permission/i.test(msg)) {
        lastErrCode = 'GEMINI_AUTH_ERROR'
        break
      }
      if (/429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
        lastErrCode = 'GEMINI_RATE_LIMITED'
        break
      }
      if (/404|not found|unsupported/i.test(msg)) {
        lastErrCode = 'GEMINI_MODEL_UNAVAILABLE'
        continue
      }
      lastErrCode = 'GEMINI_TRANSCRIPTION_FAILED'
      console.warn(`[gemini] Transcription with ${model} failed:`, msg)
    }
  }

  return {
    ok: false,
    transcript: '',
    emptySpeech: false,
    provider: 'gemini',
    errorCode: lastErrCode,
    error: lastErrMsg || 'Gemini audio transcription failed',
  }
}

/**
 * تقييم القراءة الجهرية باللغة العربية ومخارج الحروف باستخدام Gemini API
 * يُستدعى حصراً من الخادم، ولا يُنشئ أي بيانات وهمية عند غياب المفتاح.
 */
export async function evaluateWithGemini(
  req: GeminiEvaluationRequest,
): Promise<{ ok: true; data: GeminiEvaluationResult } | { ok: false; error: string }> {
  const ai = getGenAI()
  if (!ai) {
    return { ok: false, error: 'GEMINI_API_KEY_NOT_CONFIGURED' }
  }

  const promptText = `أنت خبير تربوي ومعلم متخصص في تعليم القراءة الجهرية باللغة العربية والتجويد ومخارج الحروف للأطفال والناشئة.
المطلوب منك تحليل قراءة الطالب للنص المرجعي بدقة وأمانة علمية وتربوية، استناداً إلى النص المرجعي والنص المقروء الفعلي (وما تم التعرف عليه صوتياً).

النص المرجعي المطلوب قراءته:
"${req.target}"

النص الذي نطق به الطالب (المسموع):
"${req.transcript}"

مستوى النص: ${req.level || 'عام'}
الملاحظة الإرشادية للنص: ${req.focusTip || 'قراءة جهرية معبرة وصحيحة الحركات'}

قواعد التقييم:
1. قيّم بدقة مدى صحة الكلمات ونطق الحروف والتشكيل دون إفراط في القسوة أو التهاون.
2. حدد مخارج الحروف التي أخطأ الطالب فيها أو أبدلها (مثل الصاد والسين، أو الضاد والظاء، أو القاف والكاف، أو الثاء والذال والزاي).
3. قدّم نقاط قوة واقعية ونقاط تحسين واضحة ومحددة.
4. اكتب نصيحة تربوية لطيفة ومحفزة للطالب باللغة العربية الفصحى المبسطة.
5. اكتب توجيهاً إرشادياً للمعلم لمساعدته في تدريب هذا الطالب.
6. لا تختلق نتائج وهمية أو تتظاهر بسماع صوت إن لم يتطابق مع المعطيات.

أعد النتيجة بصيغة JSON حصراً بالشكل التالي:
{
  "aiScore": عدد صحيح بين 0 و 100,
  "pronunciationAccuracy": نسبة مئوية بين 0 و 100,
  "tashkeelAccuracy": نسبة مئوية بين 0 و 100,
  "articulationNotes": [
    {
      "letter": "حرف",
      "mukhraj": "المخرج الصوتي للحرف",
      "observation": "ملاحظة التوجيه"
    }
  ],
  "strengths": ["نقطة قوة 1", "نقطة قوة 2"],
  "improvements": ["موضع تحسين 1", "موضع تحسين 2"],
  "pedagogicalTip": "نصيحة فهيم الذكية والمحفزة للطالب",
  "teacherFeedback": "ملاحظة توجيهية للمعلم"
}
`

  try {
    const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = []

    if (req.audioBase64) {
      parts.push({
        inlineData: {
          mimeType: req.audioMime || 'audio/webm',
          data: req.audioBase64,
        },
      })
    }
    parts.push({ text: promptText })

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: { parts },
      config: {
        systemInstruction: 'أنت خبير تدريس اللغة العربية ومخارج الحروف. تُخرج تحليلات دقيقة ومنصفة ومشجعة بصيغة JSON صحيحة حصراً.',
        responseMimeType: 'application/json',
      },
    })

    const raw = response.text?.trim()
    if (!raw) {
      return { ok: false, error: 'Empty response from model' }
    }

    const parsed = JSON.parse(raw) as Partial<GeminiEvaluationResult>
    const aiScore = Math.max(0, Math.min(100, Math.round(Number(parsed.aiScore ?? 75))))
    const pronunciationAccuracy = Math.max(0, Math.min(100, Math.round(Number(parsed.pronunciationAccuracy ?? aiScore))))
    const tashkeelAccuracy = Math.max(0, Math.min(100, Math.round(Number(parsed.tashkeelAccuracy ?? aiScore))))

    const articulationNotes: ArticulationNote[] = Array.isArray(parsed.articulationNotes)
      ? parsed.articulationNotes.slice(0, 8).map((an) => ({
          letter: String(an?.letter || '').slice(0, 10),
          mukhraj: String(an?.mukhraj || '').slice(0, 60),
          observation: String(an?.observation || '').slice(0, 160),
        }))
      : []

    const strengths: string[] = Array.isArray(parsed.strengths)
      ? parsed.strengths.slice(0, 4).map((s) => String(s).slice(0, 200))
      : ['محاولة جيدة والتزام بالقراءة']

    const improvements: string[] = Array.isArray(parsed.improvements)
      ? parsed.improvements.slice(0, 4).map((s) => String(s).slice(0, 200))
      : []

    const pedagogicalTip = String(parsed.pedagogicalTip || 'واصل التدريب والتكرار مع الاستماع للنموذج الصوتي.').slice(0, 300)
    const teacherFeedback = String(parsed.teacherFeedback || 'يُوصى بمتابعة الطالب في مخارج الحروف المحددة.').slice(0, 400)

    return {
      ok: true,
      data: {
        aiScore,
        pronunciationAccuracy,
        tashkeelAccuracy,
        articulationNotes,
        strengths,
        improvements,
        pedagogicalTip,
        teacherFeedback,
      },
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn('[gemini] Evaluation call failed:', msg)
    return { ok: false, error: msg }
  }
}
