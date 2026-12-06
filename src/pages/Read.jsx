import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ChevronRight, Mic, Square, RotateCcw, Loader2, AlertCircle, RefreshCw,
  ArrowLeft, Headphones, ShieldCheck, Volume2,
} from 'lucide-react'
import { audio } from '../lib/audio'
import { db } from '../lib/db'
import { toUserErrorMessage } from '../lib/_errors'
import { createLocalRecorder, getPlayableAudioUrl, isRecordingSupported, uploadLocalRecording } from '../lib/localAudio'
import { speech } from '../speech'
import { levelOf, countWords, textsOfLevel, nextTextIn } from '../curriculum'
import { useTextLibrary } from '../texts'
import { evaluatePronunciation } from '../evaluator'
import { saveAttempt } from '../attempts'
import { normalizeEvaluationToReportPayload, savePermanentReport } from '../reports'
import { recordLocalPractice } from '../gamification'
import { useAuth } from '../hooks/useAuth'
import { useStudentPrefs } from '../hooks/useStudentPrefs'
import ScoreRing from '../components/ScoreRing'
import ReadStage from '../components/ReadStage'
import FaheemMascot from '../components/FaheemMascot'
import ReadingResultView from '../components/ReadingResultView'
import { diffWords } from '../textDiff'

function createAttemptId() {
  const bytes = new Uint8Array(8)
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `att_${hex}`
}

export default function Read() {
  const { textId } = useParams()
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { texts, loading } = useTextLibrary()
  const text = useMemo(() => texts.find((t) => t.id === textId) || null, [texts, textId])
  const level = text ? levelOf(text.level) : levelOf('easy')
  const list = useMemo(() => (text ? textsOfLevel(texts, text.level) : []), [texts, text])
  const indexInLevel = text ? list.findIndex((t) => t.id === text.id) : 0
  const { signedIn, loading: authLoading, user, isOwner } = useAuth()
  const isTeacher = isOwner || user?.kind === 'teacher'
  const canPersistStudentData = signedIn && !isTeacher
  const { gradeInfo } = useStudentPrefs()

  const queryMode = searchParams.get('mode')
  const assignmentId = searchParams.get('assignmentId') || ''
  const initialMode = queryMode === 'practice' || queryMode === 'test' ? queryMode : null

  const [mode, setMode] = useState(initialMode) // null | practice | test
  const [status, setStatus] = useState('idle') // idle | recording | analyzing | analysis_failed | result
  const [analysisStep, setAnalysisStep] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const [result, setResult] = useState(null)
  const [analysisFailure, setAnalysisFailure] = useState(null)
  const [error, setError] = useState('')
  const [audioError, setAudioError] = useState('')
  const [saveState, setSaveState] = useState(null)
  const [session, setSession] = useState([])
  const [finished, setFinished] = useState(false)
  const [liveHeard, setLiveHeard] = useState('')
  const [previewAudioUrl, setPreviewAudioUrl] = useState('')
  const [assignmentAuth, setAssignmentAuth] = useState(() => (assignmentId ? 'checking' : 'none'))
  const [assignmentRetryTick, setAssignmentRetryTick] = useState(0)

  const recorderRef = useRef(null)
  const speechRef = useRef(null)
  const wordCache = useRef(new Map())
  const playerRef = useRef(null)
  const previewUrlRef = useRef('')
  const pendingSaveRef = useRef(null)

  const maxSeconds = useMemo(() => {
    const words = countWords(text?.text || '')
    return Math.min(50, Math.max(14, Math.ceil(words * 2.4)))
  }, [text])

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current) {
      try { URL.revokeObjectURL(previewUrlRef.current) } catch {}
      previewUrlRef.current = ''
    }
    setPreviewAudioUrl('')
  }, [])

  useEffect(() => () => {
    try { speechRef.current?.cancel() } catch {}
    try { recorderRef.current?.cancel() } catch {}
    try { playerRef.current?.pause() } catch {}
    speech.stopSpeaking()
    if (previewUrlRef.current) {
      try { URL.revokeObjectURL(previewUrlRef.current) } catch {}
    }
  }, [])

  useEffect(() => {
    setMode(queryMode === 'practice' || queryMode === 'test' ? queryMode : null)
    setStatus('idle')
    setResult(null)
    setAnalysisFailure(null)
    setError('')
    setAudioError('')
    setSaveState(null)
    setSeconds(0)
    setLiveHeard('')
    pendingSaveRef.current = null
    revokePreview()
  }, [textId, queryMode, assignmentId, revokePreview])

  useEffect(() => {
    if (!assignmentId) {
      setAssignmentAuth('none')
      return
    }
    if (authLoading) {
      setAssignmentAuth('checking')
      return
    }
    if (!signedIn || !user?.id) {
      setAssignmentAuth('auth_required')
      return
    }
    if (isTeacher) {
      setAssignmentAuth('teacher_preview')
      return
    }
    let alive = true
    setAssignmentAuth('checking')
    db.getShared('assignments', assignmentId)
      .then((doc) => {
        if (!alive) return
        if (doc && doc.studentId === user.id) {
          setAssignmentAuth('allowed')
        } else {
          setAssignmentAuth('denied')
        }
      })
      .catch((err) => {
        if (!alive) return
        const code = String(err?.code || '')
        if (err?.status === 403 || err?.status === 404 || code === 'FORBIDDEN' || code === 'PERMISSION_DENIED' || code === 'NOT_FOUND') {
          setAssignmentAuth('denied')
        } else {
          setAssignmentAuth('error')
        }
      })
    return () => { alive = false }
  }, [assignmentId, authLoading, signedIn, isTeacher, user?.id, assignmentRetryTick])

  useEffect(() => {
    if (status !== 'recording') return
    const t = setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [status])

  const runEvaluationAndPersist = useCallback(async ({
    attemptId,
    heard,
    blob,
    mimeType,
    durationSec,
    localPreview,
    existingAudioId = null,
    existingAudioUrl = null,
  }) => {
    if (!text) return
    const isPractice = (mode || 'practice') === 'practice'
    let uploadedAudioId = existingAudioId || null
    let uploadedAudioUrl = existingAudioUrl || null
    let audioUploadFailed = false

    setStatus('analyzing')
    setError('')
    setAnalysisFailure(null)
    setAnalysisStep(0) // جارٍ استقبال تسجيلك الصوتي...

    if (canPersistStudentData && !uploadedAudioId && blob) {
      try {
        const up = await uploadLocalRecording({
          blob,
          durationSec,
          attemptId: isPractice ? null : attemptId,
          mimeType,
        })
        uploadedAudioId = up.id || null
        uploadedAudioUrl = up.audioUrl || null
      } catch (upErr) {
        audioUploadFailed = true
        if (!heard) {
          setAnalysisFailure({
            attemptId,
            audioId: null,
            audioUrl: localPreview || null,
            blob,
            mimeType,
            durationSec,
            transcript: heard,
            reason: toUserErrorMessage(upErr, 'تعذّر رفع التسجيل الصوتي للتحليل. تسجيلك محفوظ مؤقتاً — اضغط «إعادة التحليل».'),
            errorCode: upErr?.code || 'UPLOAD_FAILED',
            isSilent: false,
          })
          setStatus('analysis_failed')
          return
        }
      }
    }

    if (!isPractice && canPersistStudentData && blob && !uploadedAudioUrl) {
      audioUploadFailed = true
    }

    setAnalysisStep(1) // جارٍ التعرف على الكلمات...
    const evaluation = await evaluatePronunciation({
      target: text.text,
      transcript: heard,
      focus: text.tip,
      levelName: level.name,
      durationSec,
      audioId: uploadedAudioId,
    })

    const hasValidEvaluation =
      evaluation &&
      evaluation.ok !== false &&
      evaluation.analysisStatus !== 'failed' &&
      evaluation.analysisStatus !== 'silent_audio' &&
      evaluation.score !== null &&
      evaluation.score !== undefined &&
      Number.isFinite(Number(evaluation.score)) &&
      Boolean(evaluation.hasTranscript)

    if (!hasValidEvaluation) {
      setAnalysisFailure({
        attemptId,
        audioId: uploadedAudioId || evaluation?.audioId || null,
        audioUrl: localPreview || uploadedAudioUrl || null,
        blob: blob || null,
        mimeType: mimeType || '',
        durationSec,
        transcript: heard,
        reason:
          evaluation?.errorMessage ||
          'تعذر إكمال التحليل الصوتي لهذا التسجيل. اضغط «إعادة التحليل» لإعادة المعالجة دون الحاجة لإعادة التسجيل.',
        errorCode: evaluation?.errorCode || 'ANALYSIS_FAILED',
        isSilent: evaluation?.analysisStatus === 'silent_audio' || evaluation?.errorCode === 'SILENT_AUDIO',
      })
      setStatus('analysis_failed')
      return
    }

    setAnalysisStep(2) // جارٍ تحليل مهارات القراءة...
    const finalTranscript = typeof evaluation.transcript === 'string'
      ? evaluation.transcript
      : heard
    const opsForStats = Array.isArray(evaluation.ops) && evaluation.ops.length > 0
      ? evaluation.ops
      : diffWords(text.text, finalTranscript).ops
    const diff = diffWords(text.text, finalTranscript)
    const computedStats = evaluation.counts || { ...diff.counts, total: diff.total }

    setAnalysisStep(3) // جارٍ إعداد تقريرك التعليمي...

    setResult({
      ...evaluation,
      attemptId,
      audioId: uploadedAudioId,
      transcript: finalTranscript,
      ops: opsForStats,
      audioUrl: localPreview || uploadedAudioUrl || null,
      audioUploadFailed,
    })
    setStatus('result')

    // التدريب الذاتي: يُحفظ للطالب فقط في سجله وتقاريره الدائمة بعد اكتمال التحليل الفعلي فقط
    if (isPractice) {
      if (canPersistStudentData) {
        setSession((prev) => [...prev, { attemptId, id: text.id, title: text.title, score: evaluation.score, level: text.level }])
        recordLocalPractice(user?.id, {
          textId: text.id,
          title: text.title,
          level: text.level,
          levelName: level.name,
          score: evaluation.score,
          subScores: evaluation.subScores || null,
        })
        const reportPayload = normalizeEvaluationToReportPayload({
          attemptId,
          text,
          level,
          mode: 'practice',
          evaluation: { ...evaluation, ops: opsForStats },
          transcript: finalTranscript,
          stats: computedStats,
          audioUrl: uploadedAudioUrl,
          assignmentId: null,
          grade: gradeInfo?.id || '',
          studentName: user?.displayName || '',
          studentId: user?.id || '',
        })
        pendingSaveRef.current = {
          attemptId,
          mode: 'practice',
          text,
          level,
          evaluation: { ...evaluation, ops: opsForStats },
          transcript: finalTranscript,
          stats: computedStats,
          audioUrl: uploadedAudioUrl,
          assignmentId: null,
          blob: blob || null,
          durationSec,
          grade: gradeInfo?.id || '',
          studentName: user?.displayName || '',
          studentId: user?.id || '',
        }
        setSaveState('saving')
        try {
          const repRes = await savePermanentReport(reportPayload)
          if (repRes?.report) {
            setResult((prev) => (prev ? { ...prev, attemptId, savedReport: repRes.report } : prev))
            setSaveState('saved_practice')
            try { window.dispatchEvent(new CustomEvent('faheem:reports-updated')) } catch {}
          } else {
            setSaveState('failed')
          }
        } catch {
          setSaveState('failed')
        }
      } else {
        setSaveState(isTeacher ? 'teacher_preview' : null)
      }
      return
    }

    if (isTeacher) {
      pendingSaveRef.current = null
      setSaveState('teacher_preview')
      return
    }

    pendingSaveRef.current = {
      attemptId,
      mode: 'test',
      text,
      level,
      evaluation: { ...evaluation, ops: opsForStats },
      transcript: finalTranscript,
      stats: computedStats,
      audioUrl: uploadedAudioUrl,
      assignmentId: assignmentId || null,
      blob: blob || null,
      durationSec,
      grade: gradeInfo?.id || '',
      studentName: user?.displayName || '',
      studentId: user?.id || '',
      attemptSaved: false,
      reportSaved: false,
    }

    // الاختبار/الواجب الرسمي: يُحفظ التسجيل والتقرير في attempts و reports بعد اكتمال التحليل بنجاح فقط
    if (canPersistStudentData) {
      if (audioUploadFailed || (assignmentId && assignmentAuth !== 'allowed')) {
        setSaveState('failed')
      } else {
        setAnalysisStep(4) // جارٍ حفظ النتيجة...
        setSaveState('saving')
        try {
          const saved = await saveAttempt({
            id: attemptId,
            text,
            level,
            evaluation,
            transcript: finalTranscript,
            mode: 'test',
            stats: computedStats,
            audioUrl: uploadedAudioUrl,
            assignmentId: assignmentId || null,
          })
          if (saved) pendingSaveRef.current.attemptSaved = saved

          const reportPayload = normalizeEvaluationToReportPayload({
            attemptId,
            text,
            level,
            mode: 'test',
            evaluation: { ...evaluation, ops: opsForStats },
            transcript: finalTranscript,
            stats: computedStats,
            audioUrl: uploadedAudioUrl,
            assignmentId: assignmentId || null,
            grade: gradeInfo?.id || '',
            studentName: user?.displayName || '',
            studentId: user?.id || '',
          })
          const repRes = await savePermanentReport(reportPayload)
          if (repRes?.report) {
            pendingSaveRef.current.reportSaved = repRes.report
            setResult((prev) => (prev ? { ...prev, attemptId, savedReport: repRes.report } : prev))
          }

          if (!saved || !repRes?.report) {
            setSaveState('failed')
          } else {
            setSaveState(saved.syncState === 'synced' ? 'saved_synced' : 'saved_pending')
            setSession((prev) => [
              ...prev,
              { attemptId, id: text.id, title: text.title, score: evaluation.score, level: text.level },
            ])
            try { window.dispatchEvent(new CustomEvent('faheem:reports-updated')) } catch {}
          }
        } catch {
          setSaveState('failed')
        }
      }
    }
  }, [text, level, canPersistStudentData, isTeacher, user?.id, user?.displayName, gradeInfo?.id, mode, assignmentId, assignmentAuth])

  const finishAttempt = useCallback(async ({ transcript, recResult }) => {
    if (!text) return
    const heard = String(transcript || '').trim()
    const validAudio = !!(recResult && recResult.ok && recResult.blob)
    const durationSec = recResult?.durationSec ?? (seconds >= 2 ? seconds : null)

    if (!heard && !validAudio) {
      setStatus('idle')
      setError('لم يصل صوت واضح للتسجيل. اقترب قليلاً من الميكروفون وحاول مرة أخرى.')
      return
    }

    let localPreview = ''
    if (validAudio) {
      revokePreview()
      localPreview = URL.createObjectURL(recResult.blob)
      previewUrlRef.current = localPreview
      setPreviewAudioUrl(localPreview)
    }

    await runEvaluationAndPersist({
      attemptId: createAttemptId(),
      heard,
      blob: validAudio ? recResult.blob : null,
      mimeType: recResult?.mimeType || '',
      durationSec,
      localPreview,
      existingAudioId: null,
      existingAudioUrl: null,
    })
  }, [text, seconds, revokePreview, runEvaluationAndPersist])

  const reanalyzeAudio = useCallback(async () => {
    if (!analysisFailure) return
    await runEvaluationAndPersist({
      attemptId: analysisFailure.attemptId || createAttemptId(),
      heard: analysisFailure.transcript || '',
      blob: analysisFailure.blob || null,
      mimeType: analysisFailure.mimeType || '',
      durationSec: analysisFailure.durationSec ?? null,
      localPreview: previewUrlRef.current || analysisFailure.audioUrl || '',
      existingAudioId: analysisFailure.audioId || null,
      existingAudioUrl: analysisFailure.audioId ? `/api/audio/${analysisFailure.audioId}` : null,
    })
  }, [analysisFailure, runEvaluationAndPersist])

  const retrySave = useCallback(async () => {
    const pending = pendingSaveRef.current
    if (!pending || !canPersistStudentData) return
    setSaveState('saving')
    try {
      let audioUrl = pending.audioUrl
      if (!audioUrl && pending.blob) {
        const up = await uploadLocalRecording({
          blob: pending.blob,
          durationSec: pending.durationSec,
          attemptId: pending.mode === 'practice' ? null : pending.attemptId,
        })
        audioUrl = up.audioUrl || null
        pending.audioUrl = audioUrl
        if (audioUrl) {
          setResult((prev) => (prev ? {
            ...prev,
            audioUploadFailed: false,
            audioUrl: previewUrlRef.current || audioUrl,
          } : prev))
        }
      }

      if (pending.mode === 'practice') {
        const reportPayload = normalizeEvaluationToReportPayload({
          attemptId: pending.attemptId,
          text: pending.text,
          level: pending.level,
          mode: 'practice',
          evaluation: pending.evaluation,
          transcript: pending.transcript,
          stats: pending.stats,
          audioUrl,
          assignmentId: null,
          grade: pending.grade || '',
          studentName: pending.studentName || '',
          studentId: pending.studentId || '',
        })
        const repRes = await savePermanentReport(reportPayload)
        if (!repRes?.report) {
          setSaveState('failed')
          return
        }
        setResult((prev) => (prev ? { ...prev, attemptId: pending.attemptId, savedReport: repRes.report } : prev))
        setSaveState('saved_practice')
        try { window.dispatchEvent(new CustomEvent('faheem:reports-updated')) } catch {}
        return
      }

      let saved = pending.attemptSaved
      if (!saved) {
        saved = await saveAttempt({
          id: pending.attemptId,
          upsert: true,
          text: pending.text,
          level: pending.level,
          evaluation: pending.evaluation,
          transcript: pending.transcript,
          mode: 'test',
          stats: pending.stats,
          audioUrl,
          assignmentId: pending.assignmentId,
        })
        pending.attemptSaved = saved
      }

      let savedRep = pending.reportSaved
      if (!savedRep) {
        const reportPayload = normalizeEvaluationToReportPayload({
          attemptId: pending.attemptId,
          text: pending.text,
          level: pending.level,
          mode: 'test',
          evaluation: pending.evaluation,
          transcript: pending.transcript,
          stats: pending.stats,
          audioUrl,
          assignmentId: pending.assignmentId,
          grade: pending.grade || '',
          studentName: pending.studentName || '',
          studentId: pending.studentId || '',
        })
        const repRes = await savePermanentReport(reportPayload)
        savedRep = repRes?.report || null
        pending.reportSaved = savedRep
      }

      if (savedRep) {
        setResult((prev) => (prev ? { ...prev, attemptId: pending.attemptId, savedReport: savedRep } : prev))
      }

      if (!saved || !savedRep) {
        setSaveState('failed')
        return
      }
      setSaveState(saved.syncState === 'synced' ? 'saved_synced' : 'saved_pending')
      try { window.dispatchEvent(new CustomEvent('faheem:reports-updated')) } catch {}
      setSession((prev) => {
        if (prev.some((item) => item.attemptId === pending.attemptId)) return prev
        return [
          ...prev,
          {
            attemptId: pending.attemptId,
            id: pending.text.id,
            title: pending.text.title,
            score: pending.evaluation.score,
            level: pending.text.level,
          },
        ]
      })
    } catch {
      setSaveState('failed')
    }
  }, [canPersistStudentData])

  const stopRecording = useCallback(async () => {
    const live = speechRef.current
    const rec = recorderRef.current
    if (!live && !rec) return
    speechRef.current = null
    recorderRef.current = null
    setStatus('analyzing')
    try {
      let heard = ''
      let failure = ''
      if (live) {
        const res = await live.stop()
        heard = res?.text || ''
        failure = res?.error || live.error || ''
      }

      let recResult = null
      if (rec) {
        recResult = await rec.stop()
      }

      if (recResult?.disconnected) {
        setStatus('idle')
        setError('انقطع اتصال الميكروفون أثناء التسجيل. تأكد من توصيله ثم أعد المحاولة.')
        return
      }

      if (recResult && !recResult.ok) {
        if (recResult.errorCode === 'DURATION_TOO_SHORT') {
          setStatus('idle')
          setError('التسجيل قصير جداً. اقرأ النص بصوت واضح ثم أوقف التسجيل.')
          return
        }
        if (recResult.errorCode === 'AUDIO_TOO_LARGE') {
          setStatus('idle')
          setError('التسجيل طويل جداً. حاول قراءة النص في مدة أقصر.')
          return
        }
        if (!String(heard).trim()) {
          setStatus('idle')
          setError('لم يُلتقط صوت واضح من الميكروفون. حاول مرة أخرى.')
          return
        }
      }

      if (!String(heard).trim() && !(recResult && recResult.ok)) {
        setStatus('idle')
        if (failure === 'not-allowed' || failure === 'service-not-allowed' || failure === 'audio-capture') {
          setError('نحتاج إلى إذن الميكروفون لنستمع إلى قراءتك. اسمح له ثم أعد المحاولة.')
        } else {
          setError('لم نسمع صوتك بوضوح. اقترب من الميكروفون وحاول مجدداً.')
        }
        return
      }

      await finishAttempt({ transcript: heard, recResult })
    } catch (err) {
      setStatus('idle')
      setError(toUserErrorMessage(err, 'تعذّر إنهاء التحليل الآن. أعد المحاولة.'))
    }
  }, [finishAttempt])

  useEffect(() => {
    if (status === 'recording' && seconds >= maxSeconds) stopRecording()
  }, [seconds, status, maxSeconds, stopRecording])

  async function startRecording() {
    setError('')
    setResult(null)
    setAnalysisFailure(null)
    setSaveState(null)
    setLiveHeard('')
    pendingSaveRef.current = null
    revokePreview()

    const canRecordAudio = isRecordingSupported()
    const canStt = speech.recognitionSupported()
    const isMobileBrowser =
      typeof navigator !== 'undefined' &&
      /Android|iPhone|iPad|iPod|Mobile|SamsungBrowser/i.test(navigator.userAgent || '')

    if (!canRecordAudio && !canStt) {
      setError('هذا المتصفح لا يدعم التسجيل الصوتي. جرّب Chrome أو Edge أو Safari.')
      return
    }

    let localRec = null
    if (canRecordAudio) {
      try {
        localRec = await createLocalRecorder({
          maxSeconds,
          onTrackEnded: () => {
            try { speechRef.current?.cancel() } catch {}
            speechRef.current = null
            recorderRef.current = null
            setStatus('idle')
            setError('انقطع الميكروفون أثناء التسجيل. تأكد منه ثم أعد المحاولة.')
          },
        })
      } catch (err) {
        const name = String(err?.name || '')
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setError('اسمح للموقع باستخدام الميكروفون من شريط المتصفح ثم أعد المحاولة.')
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          setError('لم يتم العثور على ميكروفون متصل بالجهاز.')
        } else {
          setError('تعذّر فتح الميكروفون. تأكد من عدم استخدامه في برنامج آخر.')
        }
        return
      }
    }

    recorderRef.current = localRec

    // على الهواتف الذكية يتسبب تشغيل SpeechRecognition بالتوازي مع MediaRecorder في سحب الميكروفون؛ نعتمد على تسجيل الصوت للخادم
    const shouldRunLiveStt = canStt && !(isMobileBrowser && localRec)
    if (shouldRunLiveStt) {
      try {
        const live = speech.listen({
          onPartial: ({ final, interim }) => setLiveHeard(`${final} ${interim}`.replace(/\s+/g, ' ').trim()),
          onError: (code) => {
            if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
              try { speechRef.current?.cancel() } catch {}
              speechRef.current = null
              // لا نلغي تسجيل MediaRecorder إن كان يعمل بنجاح
              if (!recorderRef.current) {
                setStatus('idle')
                setError('اسمح للموقع باستخدام الميكروفون ثم أعد المحاولة.')
              }
            }
          },
        })
        speechRef.current = live
        setSeconds(0)
        setStatus('recording')
        return
      } catch {
        speechRef.current = null
      }
    }

    if (localRec) {
      setSeconds(0)
      setStatus('recording')
      return
    }

    setError('تعذّر بدء التسجيل الصوتي في هذا المتصفح.')
  }

  const speakWord = useCallback(async (word) => {
    const key = String(word).trim()
    try {
      const local = speech.hasArabicVoiceSync() || (await speech.hasArabicVoice())
      if (local) {
        speech.speak(key, { rate: 0.85 }).then((played) => {
          if (!played) setAudioError('تعذّر تشغيل نطق هذه الكلمة على هذا الجهاز.')
        })
        return
      }
      if (!playerRef.current) playerRef.current = new Audio()
      const player = playerRef.current
      let url = wordCache.current.get(key)
      if (!url) {
        const res = await audio.speak(key, { voice: 'ghizlane' })
        url = res.url
        wordCache.current.set(key, url)
      }
      player.src = url
      player.currentTime = 0
      await player.play()
    } catch {
      setAudioError('تعذّر تشغيل نطق هذه الكلمة. تحقق من مستوى الصوت.')
    }
  }, [])

  function retry() {
    setResult(null)
    setAnalysisFailure(null)
    setError('')
    setSaveState(null)
    setSeconds(0)
    setStatus('idle')
    pendingSaveRef.current = null
    revokePreview()
  }

  function next() {
    const nextText = nextTextIn(texts, text)
    if (nextText) navigate(`/student/read/${nextText.id}?mode=${mode || 'practice'}`)
    else setFinished(true)
  }

  function restartLevel() {
    setSession([])
    setFinished(false)
    setStatus('idle')
    setResult(null)
    revokePreview()
    if (list[0]) navigate(`/student/read/${list[0].id}?mode=${mode || 'practice'}`)
  }

  if (loading && !text) {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 py-8">
          <div className="h-64 rounded-3xl shimmer" />
        </div>
      </div>
    )
  }

  if (assignmentId && assignmentAuth === 'checking') {
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-3xl px-4 py-8">
          <div className="h-64 rounded-3xl shimmer" />
        </div>
      </div>
    )
  }

  if (assignmentId && assignmentAuth === 'auth_required') {
    return (
      <div className="h-full overflow-y-auto flex items-center justify-center p-6">
        <div className="student-card rounded-3xl p-8 text-center max-w-md w-full space-y-4">
          <p className="font-display text-xl text-[#1E293B]">سجّل الدخول لفتح الواجب</p>
          <p className="text-sm text-[#475569]">يجب تسجيل الدخول بحساب الطالب المعني للتحقق من ملكية هذا الواجب.</p>
          <button
            type="button"
            onClick={() => navigate('/login')}
            className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-2.5 text-sm font-bold"
          >
            دخول الطالب
          </button>
        </div>
      </div>
    )
  }

  if (assignmentId && assignmentAuth === 'teacher_preview') {
    return (
      <div className="h-full overflow-y-auto flex items-center justify-center p-6">
        <div className="student-card rounded-3xl p-8 text-center max-w-md w-full space-y-4">
          <p className="font-display text-xl text-[#1E293B]">واجب مخصص للطالب فقط</p>
          <p className="text-sm text-[#475569]">
            في وضع معاينة المعلم لا يمكن فتح أو تسليم واجبات الطلاب. لإدارة الواجبات انتقل إلى لوحة المعلم.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <Link to="/teacher/assignments" className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-2.5 text-sm font-bold">
              واجبات الطلاب في لوحة المعلم
            </Link>
            <Link to="/student" className="tap-44 inline-flex items-center gap-2 rounded-2xl bg-white border border-[#C7D2FE] px-5 py-2.5 text-sm font-bold text-[#4338E8]">
              العودة للمعاينة
            </Link>
          </div>
        </div>
      </div>
    )
  }

  if (assignmentId && assignmentAuth === 'denied') {
    return (
      <div className="h-full overflow-y-auto flex items-center justify-center p-6">
        <div className="student-card rounded-3xl p-8 text-center max-w-md w-full space-y-4">
          <p className="font-display text-xl text-[#1E293B]">هذا الواجب غير متاح لحسابك</p>
          <p className="text-sm text-[#475569]">الواجب المطلوب غير موجود أو أُسند إلى طالب آخر.</p>
          <Link to="/student/assignments" className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-2.5 text-sm font-bold">
            العودة إلى واجباتي
          </Link>
        </div>
      </div>
    )
  }

  if (assignmentId && assignmentAuth === 'error') {
    return (
      <div className="h-full overflow-y-auto flex items-center justify-center p-6">
        <div className="student-card rounded-3xl p-8 text-center max-w-md w-full space-y-4">
          <p className="font-display text-xl text-[#1E293B]">تعذّر التحقق من الواجب</p>
          <p className="text-sm text-[#475569]">تحقّق من الاتصال بالشبكة ثم أعد المحاولة.</p>
          <button
            type="button"
            onClick={() => setAssignmentRetryTick((n) => n + 1)}
            className="tap-44 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-2.5 text-sm font-bold"
          >
            إعادة المحاولة
          </button>
        </div>
      </div>
    )
  }

  if (!text) {
    return (
      <div className="h-full overflow-y-auto flex items-center justify-center p-6">
        <div className="student-card rounded-3xl p-8 text-center max-w-md w-full">
          <p className="font-display text-xl text-[#1E293B]">لم نجد هذا النص</p>
          <Link to="/student/texts" className="tap-44 mt-4 inline-flex items-center gap-2 rounded-2xl student-btn-primary px-5 py-2.5 text-sm font-bold">
            العودة إلى ركن التدريب
          </Link>
        </div>
      </div>
    )
  }

  if (finished) {
    const done = session.filter((r) => r.level === text.level).slice(-list.length)
    const rated = done.filter((r) => r.score !== null && r.score !== undefined && Number.isFinite(Number(r.score)))
    const avg = rated.length ? Math.round(rated.reduce((s, r) => s + Number(r.score), 0) / rated.length) : null
    const levelLabel = level.id === 'hard' ? 'متقدم' : level.name
    return (
      <div className="h-full overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-4 md:px-6 py-8 pb-[calc(2.5rem+env(safe-area-inset-bottom))]">
          <div className="anim-pop student-card rounded-3xl p-6 md:p-8 text-center space-y-5">
            <div className="flex justify-center">
              <FaheemMascot mood="celebrating" size={100} />
            </div>
            <div>
              <h1 className="font-display t-title text-[#1E293B]">أتممت مستوى {levelLabel}!</h1>
              <p className="t-small text-[#475569] mt-1">{list.length} نصاً في هذا المستوى</p>
            </div>
            <div className="flex justify-center">
              <ScoreRing score={avg} size={146} label="متوسط المستوى" />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-right">
              {done.map((r, i) => (
                <div key={`${r.id}-${i}`} className="rounded-2xl border border-[#E6E3FF] bg-[#F8F7FF] p-3">
                  <p className="font-display font-bold text-sm text-[#1E293B] truncate">{r.title}</p>
                  <p className="text-xs text-[#635BFF] font-bold tabular-nums mt-0.5">
                    {r.score != null ? `${r.score}/100` : 'تم الحفظ'}
                  </p>
                </div>
              ))}
            </div>
            <div className="flex flex-col sm:flex-row gap-2.5 justify-center pt-2">
              <button type="button" onClick={restartLevel} className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl student-btn-primary px-5 py-3 text-sm font-bold">
                <RotateCcw size={16} /> أعد المستوى
              </button>
              <Link to="/student/progress" className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl bg-white border-2 border-[#E6E3FF] px-5 py-3 text-sm font-bold text-[#1E293B]">
                تقدّمي
              </Link>
              <Link to="/student/texts" className="tap-44 inline-flex items-center justify-center gap-2 rounded-2xl bg-white border-2 border-[#E6E3FF] px-5 py-3 text-sm font-bold text-[#1E293B]">
                ركن التدريب <ArrowLeft size={16} />
              </Link>
            </div>
          </div>
        </div>
      </div>
    )
  }

  const total = list.length
  const pct = Math.round(((indexInLevel + (status === 'result' ? 1 : 0)) / Math.max(1, total)) * 100)
  const levelLabel = level.id === 'hard' ? 'متقدم' : level.name
  const backLink = assignmentId ? '/student/assignments' : '/student/texts'
  const backLabel = assignmentId ? 'واجباتي' : 'ركن التدريب'

  const problemWords = result && result.hasTranscript
    ? (Array.isArray(result.ops) && result.ops.length > 0
        ? result.ops
        : diffWords(text.text, result.transcript).ops)
        .filter((o) => o.type !== 'added' && o.type !== 'correct')
        .map((o) => o.ref)
    : []

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 md:px-6 py-4 md:py-7 pb-[calc(2.5rem+env(safe-area-inset-bottom))] space-y-5">

        {/* الشريط العلوي المبسط + مؤشر التقدم */}
        <div>
          <div className="flex items-center justify-between gap-3">
            <Link to={backLink} className="tap-44 inline-flex items-center gap-1.5 text-sm font-bold text-[#4338E8] hover:underline whitespace-nowrap">
              <ChevronRight size={19} /> {backLabel}
            </Link>
            <div className="flex items-center gap-2 text-xs font-bold text-[#475569] tabular-nums">
              <span>{indexInLevel + 1} من {total}</span>
              <span>·</span>
              <span className="text-[#635BFF]">{levelLabel}</span>
            </div>
          </div>

          <div className="mt-2 h-2.5 rounded-full bg-[#EEF0FF] overflow-hidden">
            <div
              className="h-full rounded-full transition-all duration-500"
              style={{
                width: `${Math.max(8, pct)}%`,
                background: 'linear-gradient(90deg, #635BFF 0%, #22C55E 100%)',
              }}
            />
          </div>
        </div>

        {/* بطاقة النص والعنوان */}
        <section className="anim-up student-card rounded-3xl p-5 md:p-7">
          <div className="text-center mb-4">
            <p className="text-xs font-bold text-[#635BFF]">
              {text.topic ? `${text.topic} · ` : ''}{countWords(text.text)} كلمة · مستوى {levelLabel}
            </p>
            <h1 className="font-display text-2xl sm:text-3xl text-[#1E293B] mt-1">{text.title}</h1>
          </div>

          {mode === null ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded-2xl bg-[#F8F7FF] border border-[#E6E3FF] p-3.5">
                <FaheemMascot mood="waving" size={64} />
                <p className="text-sm text-[#475569] leading-relaxed">
                  اختر طريقة القراءة التي تناسبك الآن: تدرّب بحرّية مع الاستماع، أو سجّل قراءة رسمية ليسمعها معلمك.
                </p>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMode('practice')}
                  className="tap-44 rounded-3xl bg-white border-2 border-[#C7D2FE] p-5 text-right hover:border-[#635BFF] transition active:scale-[0.99]"
                >
                  <span className="inline-flex w-11 h-11 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#635BFF]">
                    <Headphones size={22} />
                  </span>
                  <p className="font-display text-lg text-[#1E293B] mt-3">تدرّب بنفسك</p>
                  <p className="text-xs sm:text-sm text-[#475569] mt-1 leading-relaxed">
                    استمع إلى النص والكلمات، وتدرّب بحرّية دون إرسال للمعلم.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setMode('test')}
                  className="tap-44 rounded-3xl bg-white border-2 border-[#FDE68A] p-5 text-right hover:border-[#FBBF24] transition active:scale-[0.99]"
                >
                  <span className="inline-flex w-11 h-11 items-center justify-center rounded-2xl bg-[#FFFBEB] text-[#B45309]">
                    <ShieldCheck size={22} />
                  </span>
                  <p className="font-display text-lg text-[#1E293B] mt-3">قراءة رسمية للمعلم</p>
                  <p className="text-xs sm:text-sm text-[#475569] mt-1 leading-relaxed">
                    اقرأ بصوتك ليُحفظ تسجيلك وتقريرك ويصل مباشرة إلى معلمك.
                  </p>
                </button>
              </div>
            </div>
          ) : (
            <>
              {!assignmentId && (
                <div className="mb-3 flex items-center justify-center gap-2 text-xs font-bold">
                  <span className={mode === 'test' ? 'text-[#B45309]' : 'text-[#4338E8]'}>
                    {mode === 'test' ? 'وضع القراءة الرسمية للمعلم' : 'وضع التدريب الحر'}
                  </span>
                  <span className="text-[#CBD5E1]">·</span>
                  <button
                    type="button"
                    onClick={() => { setMode(null); retry() }}
                    className="text-[#635BFF] underline"
                  >
                    تغيير
                  </button>
                </div>
              )}

              <ReadStage
                text={text.text}
                level={level}
                practice={mode === 'practice'}
                flagWords={problemWords}
                defaultScale={gradeInfo.defaultReadScale}
                onError={setAudioError}
              />

              {audioError && (
                <p className="mt-3 text-xs font-bold text-[#DC2626] text-center">{audioError}</p>
              )}
            </>
          )}
        </section>

        {/* منطقة الميكروفون الكبيرة والتسجيل والنتيجة */}
        {mode !== null && (
          <div>
            {status === 'idle' && (
              <div className="student-card rounded-3xl p-6 text-center space-y-3">
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={startRecording}
                    className="relative inline-flex w-28 h-28 items-center justify-center rounded-full student-btn-primary text-white transition active:scale-95"
                    aria-label="ابدأ التسجيل"
                  >
                    <Mic size={42} />
                  </button>
                </div>
                <p className="font-display text-xl text-[#1E293B]">اضغط الميكروفون وابدأ القراءة</p>
                <p className="text-xs sm:text-sm text-[#64748B] tabular-nums">
                  يمكنك التسجيل حتى {maxSeconds} ثانية بصوت واضح ومريح
                </p>
              </div>
            )}

            {status === 'recording' && (
              <div className="student-card rounded-3xl p-6 text-center space-y-3 border-2 border-[#EF4444]/40">
                <div className="flex justify-center mb-1">
                  <FaheemMascot mood="listening" size={76} />
                </div>

                <div className="relative inline-flex items-center justify-center">
                  <span className="rec-ring absolute w-28 h-28 rounded-full bg-[#EF4444]/25" />
                  <span className="rec-ring-2 absolute w-28 h-28 rounded-full bg-[#EF4444]/20" />
                  <button
                    type="button"
                    onClick={stopRecording}
                    className="relative inline-flex w-28 h-28 items-center justify-center rounded-full bg-[#EF4444] text-white shadow-[0_18px_36px_-14px_rgba(239,68,68,0.85)] active:scale-95 transition"
                    aria-label="إيقاف التسجيل"
                  >
                    <Square size={32} fill="currentColor" />
                  </button>
                </div>

                <div className="flex items-center justify-center gap-1.5 pt-1">
                  {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
                    <span
                      key={i}
                      className="wave-bar w-2 rounded-full bg-[#635BFF]"
                      style={{ height: 14 + (i % 4) * 7, animationDelay: `${i * 0.08}s` }}
                    />
                  ))}
                </div>

                <p className="font-display text-lg text-[#DC2626] tabular-nums">
                  فهيم يستمع إليك الآن… {seconds} ثانية
                </p>
                <p className="text-xs sm:text-sm text-[#475569]">
                  اضغط المربع الأحمر عندما تنتهي من قراءة النص
                </p>

                {liveHeard && (
                  <p className="mx-auto max-w-md rounded-2xl bg-[#F8F7FF] border border-[#E6E3FF] px-4 py-2.5 text-sm text-[#1E293B]">
                    «{liveHeard}»
                  </p>
                )}
              </div>
            )}

            {status === 'analyzing' && (
              <div className="student-card rounded-3xl p-8 text-center space-y-4">
                <div className="flex justify-center">
                  <FaheemMascot mood="thinking" size={88} />
                </div>
                <span className="inline-flex w-12 h-12 items-center justify-center rounded-2xl bg-[#EEF0FF] text-[#635BFF]">
                  <Loader2 size={26} className="soft-spin" />
                </span>
                <p className="font-display text-xl text-[#1E293B]">فهيم يراجع قراءتك الآن…</p>
                <div className="max-w-xs mx-auto space-y-2 text-right">
                  {[
                    'جارٍ استقبال تسجيلك الصوتي...',
                    'جارٍ التعرف على الكلمات...',
                    'جارٍ تحليل مهارات القراءة...',
                    'جارٍ إعداد تقريرك التعليمي...',
                    'جارٍ حفظ النتيجة...',
                  ].map((label, idx) => (
                    <div key={label} className={`flex items-center gap-2.5 text-xs font-bold transition ${idx <= analysisStep ? 'text-[#4338E8]' : 'text-slate-300'}`}>
                      <span className={`w-2.5 h-2.5 rounded-full ${idx <= analysisStep ? 'bg-[#4338E8] animate-pulse' : 'bg-slate-200'}`} />
                      <span>{label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {status === 'analysis_failed' && analysisFailure && (
              <div className="student-card rounded-3xl p-6 md:p-8 space-y-4 border-2 border-[#FCA5A5]">
                <div className="flex flex-col sm:flex-row items-center gap-4 text-center sm:text-right">
                  <FaheemMascot mood="encouraging" size={84} />
                  <div className="flex-1 space-y-1.5">
                    <p className="inline-flex items-center gap-1.5 text-sm font-extrabold text-[#DC2626]">
                      <AlertCircle size={17} /> لم يكتمل تحليل التسجيل الصوتي
                    </p>
                    <h2 className="font-display text-lg sm:text-xl text-[#1E293B]">
                      {analysisFailure.reason}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#475569]">
                      {analysisFailure.isSilent
                        ? 'لم يُحفظ تقرير مكتمل أو نقاط لهذه المحاولة. تأكد من القرب من الميكروفون ثم أعد التسجيل أو حاول إعادة التحليل.'
                        : 'لم يُحفظ تقرير غير مكتمل ولم تُحتسب نجوم مزيفة. يمكنك إعادة التحليل مباشرة دون الحاجة لإعادة القراءة.'}
                    </p>
                  </div>
                </div>

                {analysisFailure.audioUrl && (
                  <div className="rounded-2xl bg-[#EEF0FF]/70 border border-[#C7D2FE] p-4">
                    <p className="text-xs sm:text-sm font-bold text-[#4338E8] flex items-center gap-2 mb-2">
                      <Volume2 size={16} /> تسجيلك الصوتي محفوظ — يمكنك سماعه الآن
                    </p>
                    <audio controls preload="metadata" src={getPlayableAudioUrl(analysisFailure.audioUrl)} className="w-full" />
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={reanalyzeAudio}
                    className="tap-44 flex-1 inline-flex items-center justify-center gap-2 rounded-2xl student-btn-primary px-5 py-3 text-sm font-bold"
                  >
                    <RefreshCw size={16} /> إعادة التحليل
                  </button>
                  <button
                    type="button"
                    onClick={retry}
                    className="tap-44 flex-1 inline-flex items-center justify-center gap-2 rounded-2xl bg-white border-2 border-[#E6E3FF] px-5 py-3 text-sm font-bold text-[#1E293B] hover:border-[#635BFF] transition"
                  >
                    <RotateCcw size={16} /> إعادة التسجيل
                  </button>
                </div>
              </div>
            )}

            {status === 'result' && result && (
              <ReadingResultView
                text={text}
                level={level}
                mode={mode}
                assignmentId={assignmentId}
                result={result}
                previewAudioUrl={previewAudioUrl}
                problemWords={problemWords}
                saveState={saveState}
                signedIn={signedIn}
                studentName={user?.displayName || ''}
                isTeacherPreview={isTeacher}
                isLastInLevel={indexInLevel + 1 >= total}
                onRetry={retry}
                onRetrySave={retrySave}
                onNext={next}
                onSpeakWord={speakWord}
                onGoLogin={() => navigate('/login')}
              />
            )}

            {error && (
              <div className="mt-3 rounded-2xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 text-center text-sm font-bold text-[#DC2626] flex items-center justify-center gap-2">
                <AlertCircle size={17} /> {error}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
