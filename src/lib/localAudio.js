// وحدة التسجيل الصوتي المحلي والرفع الآمن إلى خادم فهيم (/api/audio/*) مع دعم التخزين المؤقت في IndexedDB
import { getHeaders, getActiveSessionToken } from './_headers'
import { sdkFetch } from './_fetch'

const MIN_AUDIO_BYTES = 256

const MIN_DURATION_SEC = 0.5
const MAX_UPLOAD_BYTES = 7_000_000

const DB_NAME = 'faheem_audio_db'
const STORE_NAME = 'pending_audio'

function openAudioDb() {
  return new Promise((resolve, reject) => {
    const idb = typeof globalThis !== 'undefined' ? globalThis.indexedDB : undefined
    if (!idb) {
      return reject(new Error('IndexedDB not supported'))
    }
    const req = idb.open(DB_NAME, 1)
    req.onupgradeneeded = (e) => {
      const db = e.target.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true })
      }
    }
    req.onsuccess = (e) => resolve(e.target.result)
    req.onerror = (e) => reject(e.target.error)
  })
}

export async function savePendingAudioOffline(blob, metadata) {
  try {
    const db = await openAudioDb()
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      const req = store.add({ blob, metadata, createdAt: new Date().toISOString() })
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  } catch (err) {
    console.warn('[localAudio] Offline audio save warning:', err)
  }
}

export function isRecordingSupported() {
  return (
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function' &&
    typeof MediaRecorder !== 'undefined'
  )
}

function isAppleMobileOrSafari() {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  return /iPhone|iPad|iPod/i.test(ua) || (/Safari/i.test(ua) && !/Chrome|CriOS|Edg|FxiOS|SamsungBrowser/i.test(ua))
}

function pickSupportedMime() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return ''
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4;codecs=mp4a.40.2',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
    'audio/aac',
    'audio/wav',
  ]
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime
    } catch { /* ignore */ }
  }
  return ''
}

export async function createLocalRecorder({ maxSeconds = 50, onTrackEnded } = {}) {
  if (!isRecordingSupported()) {
    const err = new Error('التسجيل الصوتي غير مدعوم في هذا المتصفح.')
    err.code = 'RECORDING_UNSUPPORTED'
    throw err
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  })

  const mimeType = pickSupportedMime()
  let recorder
  try {
    recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
  } catch {
    try {
      recorder = new MediaRecorder(stream)
    } catch {
      stream.getTracks().forEach((t) => t.stop())
      const err = new Error('تعذّر تهيئة مسجّل الصوت في هذا المتصفح.')
      err.code = 'RECORDER_INIT_FAILED'
      throw err
    }
  }

  const chunks = []
  const startedAt = Date.now()
  let disconnected = false

  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data)
  }

  for (const track of stream.getAudioTracks()) {
    track.addEventListener('ended', () => {
      disconnected = true
      try {
        if (recorder.state !== 'inactive') recorder.stop()
      } catch {}
      try { onTrackEnded?.() } catch {}
    })
  }

  try {
    recorder.start(250)
  } catch {
    recorder.start()
  }

  const cleanupTracks = () => {
    try { stream.getTracks().forEach((t) => t.stop()) } catch {}
  }

  const defaultFallbackMime = isAppleMobileOrSafari() ? 'audio/mp4' : 'audio/webm'

  return {
    mimeType: recorder.mimeType || mimeType || defaultFallbackMime,
    get maxSeconds() { return maxSeconds },
    async stop() {
      const durationSec = Number(((Date.now() - startedAt) / 1000).toFixed(2))
      if (recorder.state !== 'inactive') {
        await new Promise((resolve) => {
          recorder.onstop = () => resolve()
          try { recorder.stop() } catch { resolve() }
        })
      }
      cleanupTracks()
      const chunkMime = chunks.find((c) => c && typeof c.type === 'string' && c.type)?.type || ''
      const finalMime = recorder.mimeType || mimeType || chunkMime || defaultFallbackMime
      const blob = new Blob(chunks, { type: finalMime })
      const valid = !disconnected && blob.size >= MIN_AUDIO_BYTES && durationSec >= MIN_DURATION_SEC
      return {
        ok: valid,
        disconnected,
        blob,
        mimeType: finalMime,
        sizeBytes: blob.size,
        durationSec,
        errorCode: disconnected
          ? 'MIC_DISCONNECTED'
          : durationSec < MIN_DURATION_SEC
            ? 'DURATION_TOO_SHORT'
            : blob.size < MIN_AUDIO_BYTES
              ? 'AUDIO_EMPTY'
              : blob.size > MAX_UPLOAD_BYTES
                ? 'AUDIO_TOO_LARGE'
                : null,
      }
    },
    cancel() {
      try {
        if (recorder.state !== 'inactive') recorder.stop()
      } catch {}
      cleanupTracks()
    },
  }
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onloadend = () => {
      const res = typeof reader.result === 'string' ? reader.result : ''
      const base64 = res.includes(',') ? res.split(',')[1] : res
      if (!base64) {
        reject(new Error('تعذّر ترميز الملف الصوتي.'))
        return
      }
      resolve(base64)
    }
    reader.onerror = () => reject(new Error('فشل قراءة الملف الصوتي المسجل.'))
    reader.readAsDataURL(blob)
  })
}

export async function uploadLocalRecording({ blob, durationSec, attemptId = null, mimeType = '' }) {
  if (!blob || blob.size < MIN_AUDIO_BYTES) {
    const err = new Error('الملف الصوتي المسجل فارغ أو قصير جداً.')
    err.code = 'AUDIO_EMPTY'
    throw err
  }
  if (blob.size > MAX_UPLOAD_BYTES) {
    const err = new Error('حجم التسجيل الصوتي يتجاوز الحد المسموح.')
    err.code = 'AUDIO_TOO_LARGE'
    throw err
  }
  const resolvedMime = (mimeType || blob.type || (isAppleMobileOrSafari() ? 'audio/mp4' : 'audio/webm')).trim()
  const audioBase64 = await blobToBase64(blob)
  try {
    const res = await sdkFetch('/api/audio/upload', {
      method: 'POST',
      credentials: 'include',
      headers: getHeaders(),
      body: JSON.stringify({
        audioBase64,
        mimeType: resolvedMime,
        durationSec: Number(durationSec),
        attemptId,
      }),
    }, { route: 'audio/upload', timeoutMs: 60_000 })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      const err = new Error(data?.error || 'تعذّر حفظ التسجيل الصوتي على الخادم.')
      err.code = data?.code || 'UPLOAD_FAILED'
      err.status = res.status
      throw err
    }
    return data
  } catch (netErr) {
    await savePendingAudioOffline(blob, { durationSec, attemptId, mimeType: resolvedMime })
    throw netErr
  }
}

export function getPlayableAudioUrl(audioUrl) {
  if (!audioUrl || typeof audioUrl !== 'string') return ''
  if (!audioUrl.startsWith('/api/audio/')) return audioUrl
  if (audioUrl.includes('?auth=') || audioUrl.includes('&auth=')) return audioUrl

  const sessionToken = getActiveSessionToken()
  if (sessionToken) {
    return `${audioUrl}?auth=${encodeURIComponent(sessionToken)}`
  }
  return audioUrl
}

