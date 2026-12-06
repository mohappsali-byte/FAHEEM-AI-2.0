import { getHeaders, getAuthHeaders } from './lib/_headers'
import { sdkFetch } from './lib/_fetch'
import { throwFromResponse } from './lib/_errors'

export function normalizeEvaluationToReportPayload({
  attemptId,
  text,
  level,
  mode = 'practice',
  evaluation,
  transcript = '',
  stats = null,
  audioUrl = null,
  assignmentId = null,
  grade = '',
  studentName = '',
  studentId = '',
}) {
  const counts = evaluation?.counts || stats || {}
  const ops = Array.isArray(evaluation?.ops) ? evaluation.ops.slice(0, 160) : null
  const totalWords = Number(
    stats?.total ??
      evaluation?.totalWords ??
      text?.words ??
      (Array.isArray(ops) ? ops.filter((o) => o.type !== 'added').length : 0),
  ) || 0

  const errorStats = {
    correct: Number(counts.correct || 0),
    substituted: Number(counts.substituted || 0),
    missing: Number(counts.missing || 0),
    added: Number(counts.added || 0),
    repeated: Number(counts.repeated || 0),
    phoneticConfusions: Number(
      counts.phoneticConfusions ??
        (Array.isArray(evaluation?.phoneticConfusions) ? evaluation.phoneticConfusions.length : 0),
    ),
    maddErrors: Array.isArray(evaluation?.maddIssues) ? evaluation.maddIssues.length : 0,
    hesitations: Number(evaluation?.acousticMetrics?.hesitationCount || 0),
    lowAcousticClarity: Number(counts.lowAcousticClarity || evaluation?.lowAcousticClarity || 0),
    totalWords,
  }

  return {
    attemptId,
    studentId: studentId || undefined,
    studentName: studentName || undefined,
    grade: grade || '',
    textId: text?.id || 'custom',
    title: text?.title || 'نص قرائي',
    target: text?.text || '',
    transcript: String(transcript || ''),
    level: level?.id || text?.level || 'easy',
    levelName: level?.name || text?.levelName || 'سهل',
    mode: mode === 'practice' ? 'practice' : 'test',
    assignmentId: assignmentId || null,
    score: evaluation?.score ?? null,
    autoScore: evaluation?.score ?? null,
    durationSec: evaluation?.durationSec ?? null,
    wcpm: evaluation?.wcpm ?? null,
    hasTranscript: evaluation?.hasTranscript ?? Boolean(String(transcript || '').trim()),
    transcriptSource: evaluation?.transcriptSource || null,
    audioAnalyzed: Boolean(evaluation?.audioAnalyzed),
    subScores: evaluation?.subScores || null,
    errorStats,
    ops,
    letters: Array.isArray(evaluation?.letters) ? evaluation.letters.slice(0, 64) : null,
    phoneticConfusions: Array.isArray(evaluation?.phoneticConfusions)
      ? evaluation.phoneticConfusions.slice(0, 20)
      : [],
    maddIssues: Array.isArray(evaluation?.maddIssues) ? evaluation.maddIssues.slice(0, 20) : [],
    timelineErrors: Array.isArray(evaluation?.timelineErrors) ? evaluation.timelineErrors.slice(0, 40) : [],
    notes: Array.isArray(evaluation?.notes) ? evaluation.notes.slice(0, 10) : [],
    tip: evaluation?.tip || '',
    remedialExercises: Array.isArray(evaluation?.remedialExercises)
      ? evaluation.remedialExercises.slice(0, 3)
      : [],
    tashkeelVerification: evaluation?.tashkeelVerification || null,
    scoreBreakdown: evaluation?.scoreBreakdown || null,
    acousticMetrics: evaluation?.acousticMetrics || null,
    audioUrl: audioUrl || null,
    at: new Date().toISOString(),
  }
}

export async function savePermanentReport(payload) {
  const res = await sdkFetch('/api/reports', {
    method: 'POST',
    credentials: 'include',
    headers: getHeaders(),
    body: JSON.stringify(payload),
  }, { route: 'reports-save' })
  if (!res.ok) {
    await throwFromResponse(res, 'تعذّر حفظ التقرير في قاعدة البيانات', 'reports-save')
  }
  return res.json()
}

export async function listReports(params = {}) {
  const qs = new URLSearchParams()
  if (params.mode && params.mode !== 'all') qs.set('mode', params.mode)
  if (params.status && params.status !== 'all') qs.set('status', params.status)
  if (params.level && params.level !== 'all') qs.set('level', params.level)
  if (params.studentId) qs.set('studentId', params.studentId)
  if (params.sort) qs.set('sort', params.sort)
  if (params.q) qs.set('q', params.q)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const res = await sdkFetch(`/api/reports${suffix}`, {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders(),
  }, { route: 'reports-list' })
  if (!res.ok) {
    await throwFromResponse(res, 'تعذّر جلب سجل التقارير', 'reports-list')
  }
  return res.json()
}

export async function getReportById(idOrAttemptId) {
  const res = await sdkFetch(`/api/reports/${encodeURIComponent(idOrAttemptId)}`, {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders(),
  }, { route: 'reports-get' })
  if (!res.ok) {
    await throwFromResponse(res, 'تعذّر تحميل التقرير', 'reports-get')
  }
  return res.json()
}

const isIOSDevice = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))

export async function downloadReportPdf(reportIdOrAttemptId, meta = {}) {
  const res = await sdkFetch(`/api/reports/${encodeURIComponent(reportIdOrAttemptId)}/pdf`, {
    method: 'GET',
    credentials: 'include',
    headers: getAuthHeaders(),
  }, { route: 'reports-pdf', timeoutMs: 45_000 })
  if (!res.ok) {
    await throwFromResponse(res, 'تعذّر تصدير التقرير بصيغة PDF', 'reports-pdf')
  }

  const blob = await res.blob()
  const safeStudent = String(meta.studentName || 'طالب')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_')
    .slice(0, 32)
  const datePart = String(meta.date || new Date().toISOString()).slice(0, 10)
  const filename = `تقرير_فهيم_${safeStudent}_${datePart}.pdf`

  if (isIOSDevice() && typeof navigator !== 'undefined' && navigator.canShare) {
    try {
      const file = new File([blob], filename, { type: 'application/pdf' })
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: filename })
        return { ok: true, filename }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return { ok: false, filename }
    }
  }

  const blobUrl = URL.createObjectURL(blob)
  try {
    const a = document.createElement('a')
    a.href = blobUrl
    a.download = filename
    a.rel = 'noopener'
    document.body.appendChild(a)
    a.click()
    a.remove()
    return { ok: true, filename }
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 12_000)
  }
}

export function reportStatusMeta(report) {
  const approved = Boolean(report?.isTeacherApproved || report?.status === 'published')
  const isPractice = report?.mode === 'practice'
  return {
    approved,
    statusLabel: approved ? 'معتمد من المعلم' : 'آلي أولي',
    modeLabel: isPractice ? 'تدريب ذاتي' : 'واجب مدرسي',
    badgeClass: approved
      ? 'bg-[#ECFDF5] text-[#047857] border-[#A7F3D0]'
      : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]',
    modeClass: isPractice
      ? 'bg-[#EEF0FF] text-[#4338E8] border-[#C7D2FE]'
      : 'bg-[#F0FDFA] text-[#0F766E] border-[#99F6E4]',
  }
}

export function formatReportDateTime(iso) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  try {
    const dateStr = new Intl.DateTimeFormat('ar-SA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      timeZone: 'Asia/Riyadh',
    }).format(d)
    const timeStr = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Riyadh',
    }).format(d)
    return `${dateStr} · ${timeStr}`
  } catch {
    return String(iso).slice(0, 16).replace('T', ' ')
  }
}
