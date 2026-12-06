import fs from 'node:fs'
import { spawn, spawnSync } from 'node:child_process'
import type { AcousticPause, AcousticSummary } from './speechWorker.js'

const SAMPLE_RATE = 16000
const FRAME_LEN = 320 // 20 ms
const HOP_LEN = 160   // 10 ms

let _ffmpegAvailable: boolean | null = null

export function isFfmpegAvailable(): boolean {
  if (_ffmpegAvailable !== null) return _ffmpegAvailable
  try {
    const res = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 4000 })
    _ffmpegAvailable = res.status === 0
  } catch {
    _ffmpegAvailable = false
  }
  return _ffmpegAvailable
}

export function decodeAudioPcm(audioPath: string, timeoutMs = 20_000): Promise<Float32Array> {
  return new Promise((resolve, reject) => {
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      audioPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      String(SAMPLE_RATE),
      '-f',
      's16le',
      'pipe:1',
    ]

    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let settled = false

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try { proc.kill('SIGKILL') } catch { /* ignore */ }
      reject(new Error('ffmpeg decode timed out'))
    }, timeoutMs)

    proc.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk))
    proc.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk))

    proc.on('error', (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(err)
    })

    proc.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (code !== 0) {
        const msg = Buffer.concat(stderrChunks).toString('utf8').trim()
        reject(new Error(`ffmpeg decode failed (${code}): ${msg || 'unknown error'}`))
        return
      }
      const raw = Buffer.concat(stdoutChunks)
      if (raw.length < 320) {
        resolve(new Float32Array(0))
        return
      }
      const count = Math.floor(raw.length / 2)
      const samples = new Float32Array(count)
      for (let i = 0; i < count; i++) {
        samples[i] = raw.readInt16LE(i * 2) / 32768.0
      }
      resolve(samples)
    })
  })
}

export function transcodeAudioToWav(audioPath: string, timeoutMs = 20_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      audioPath,
      '-vn',
      '-ac',
      '1',
      '-ar',
      String(SAMPLE_RATE),
      '-c:a',
      'pcm_s16le',
      '-f',
      'wav',
      'pipe:1',
    ]
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const stdoutChunks: Buffer[] = []
    const stderrChunks: Buffer[] = []
    let settled = false

    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      try { proc.kill('SIGKILL') } catch { /* ignore */ }
      reject(new Error('ffmpeg wav transcode timed out'))
    }, timeoutMs)

    proc.stdout.on('data', (chunk: Buffer) => stdoutChunks.push(chunk))
    proc.stderr.on('data', (chunk: Buffer) => stderrChunks.push(chunk))
    proc.on('error', (err) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      reject(err)
    })
    proc.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (code !== 0) {
        const msg = Buffer.concat(stderrChunks).toString('utf8').trim()
        reject(new Error(`ffmpeg wav transcode failed (${code}): ${msg || 'unknown error'}`))
        return
      }
      resolve(Buffer.concat(stdoutChunks))
    })
  })
}

function percentile(sorted: Float32Array, p: number): number {
  if (sorted.length === 0) return -90
  const idx = (p / 100) * (sorted.length - 1)
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  if (lo === hi) return sorted[lo]
  const frac = idx - lo
  return sorted[lo] * (1 - frac) + sorted[hi] * frac
}

function smoothBooleanMask(mask: Uint8Array, maxGapFrames = 6): Uint8Array {
  const out = new Uint8Array(mask)
  const n = out.length
  let i = 0
  while (i < n) {
    if (out[i]) {
      i += 1
      continue
    }
    let j = i
    while (j < n && !out[j]) j += 1
    if (i > 0 && j < n && j - i <= maxGapFrames) {
      for (let k = i; k < j; k++) out[k] = 1
    }
    i = j
  }
  return out
}

export function computeAcousticSummaryFromPcm(samples: Float32Array): AcousticSummary {
  const n = samples.length
  if (n < FRAME_LEN) {
    return {
      durationSec: Number((n / SAMPLE_RATE).toFixed(2)),
      rmsDbfs: -90,
      peakDbfs: -90,
      noiseFloorDbfs: -90,
      snrDb: 0,
      activeSpeechSec: 0,
      silenceRatio: 1,
      isSilentOrInaudible: true,
      utteranceStartSec: 0,
      utteranceEndSec: Number((n / SAMPLE_RATE).toFixed(2)),
      pauses: [],
      hesitationCount: 0,
      longPauseCount: 0,
      estimatedSyllables: 0,
      noSpeechProb: 1,
    }
  }

  const durationSec = n / SAMPLE_RATE
  const numFrames = 1 + Math.floor((n - FRAME_LEN) / HOP_LEN)
  const frameRms = new Float32Array(numFrames)
  const frameDb = new Float32Array(numFrames)

  let totalSumSq = 0
  let peakAmp = 0
  for (let i = 0; i < n; i++) {
    const s = samples[i]
    totalSumSq += s * s
    const abs = s < 0 ? -s : s
    if (abs > peakAmp) peakAmp = abs
  }

  for (let f = 0; f < numFrames; f++) {
    const start = f * HOP_LEN
    let sumSq = 0
    for (let k = 0; k < FRAME_LEN; k++) {
      const s = samples[start + k]
      sumSq += s * s
    }
    const rms = Math.sqrt(sumSq / FRAME_LEN + 1e-12)
    frameRms[f] = rms
    frameDb[f] = 20 * Math.log10(Math.max(rms, 1e-6))
  }

  const rmsTotal = Math.sqrt(totalSumSq / n + 1e-12)
  const rmsDbfs = 20 * Math.log10(Math.max(rmsTotal, 1e-6))
  const peakDbfs = 20 * Math.log10(Math.max(peakAmp, 1e-6))

  const sortedDb = new Float32Array(frameDb).sort()
  const noiseFloorDb = percentile(sortedDb, 15)
  const speechP90Db = percentile(sortedDb, 90)
  const snrDb = Math.max(0, speechP90Db - noiseFloorDb)

  const speechThreshDb = Math.max(Math.min(noiseFloorDb + 7.5, -32.0), -46.0)
  const rawActive = new Uint8Array(numFrames)
  for (let f = 0; f < numFrames; f++) {
    if (frameDb[f] > speechThreshDb && frameRms[f] > 0.0045) rawActive[f] = 1
  }
  const activeMask = smoothBooleanMask(rawActive, 6)

  for (let f = 1; f < numFrames - 1; f++) {
    if (activeMask[f] && !activeMask[f - 1] && !activeMask[f + 1]) {
      activeMask[f] = 0
    }
  }

  let activeCount = 0
  let firstActive = -1
  let lastActive = -1
  for (let f = 0; f < numFrames; f++) {
    if (activeMask[f]) {
      activeCount += 1
      if (firstActive === -1) firstActive = f
      lastActive = f
    }
  }

  const activeSpeechSec = activeCount * (HOP_LEN / SAMPLE_RATE)
  const isSilentOrInaudible =
    activeSpeechSec < 0.35 ||
    rmsDbfs < -52.0 ||
    peakDbfs < -36.0 ||
    (snrDb < 4.0 && activeSpeechSec < 0.8)

  const pauses: AcousticPause[] = []
  let hesitationCount = 0
  let longPauseCount = 0
  let uttStartSec = 0
  let uttEndSec = durationSec
  let silenceRatio = 1

  if (activeCount > 0 && firstActive >= 0 && lastActive >= firstActive) {
    uttStartSec = firstActive * (HOP_LEN / SAMPLE_RATE)
    uttEndSec = Math.min(durationSec, (lastActive * HOP_LEN + FRAME_LEN) / SAMPLE_RATE)
    const uttFrames = Math.max(1, lastActive - firstActive + 1)
    let activeInUtt = 0
    for (let f = firstActive; f <= lastActive; f++) {
      if (activeMask[f]) activeInUtt += 1
    }
    silenceRatio = Math.max(0, Math.min(1, 1 - activeInUtt / uttFrames))

    let i = firstActive
    while (i <= lastActive) {
      if (activeMask[i]) {
        i += 1
        continue
      }
      let j = i
      while (j <= lastActive && !activeMask[j]) j += 1
      const gapSec = (j - i) * (HOP_LEN / SAMPLE_RATE)
      if (gapSec >= 0.32) {
        const kind: AcousticPause['kind'] =
          gapSec >= 1.15 ? 'long_pause' : gapSec >= 0.45 ? 'hesitation' : 'short_pause'
        if (kind === 'hesitation' || kind === 'long_pause') hesitationCount += 1
        if (kind === 'long_pause') longPauseCount += 1
        pauses.push({
          startSec: Number((i * (HOP_LEN / SAMPLE_RATE)).toFixed(2)),
          endSec: Number((j * (HOP_LEN / SAMPLE_RATE)).toFixed(2)),
          durationSec: Number(gapSec.toFixed(2)),
          kind,
        })
      }
      i = j
    }
  }

  const smoothDb = new Float32Array(numFrames)
  for (let f = 0; f < numFrames; f++) {
    let acc = 0
    let cnt = 0
    const lo = Math.max(0, f - 3)
    const hi = Math.min(numFrames - 1, f + 3)
    for (let k = lo; k <= hi; k++) {
      acc += frameRms[k]
      cnt += 1
    }
    smoothDb[f] = 20 * Math.log10(Math.max(acc / Math.max(1, cnt), 1e-6))
  }

  let estimatedSyllables = 0
  let lastPeak = -999
  for (let f = 1; f < numFrames - 1; f++) {
    if (!activeMask[f]) continue
    if (
      smoothDb[f] > speechThreshDb + 1.5 &&
      smoothDb[f] >= smoothDb[f - 1] &&
      smoothDb[f] >= smoothDb[f + 1] &&
      f - lastPeak >= 11
    ) {
      estimatedSyllables += 1
      lastPeak = f
    }
  }

  return {
    durationSec: Number(durationSec.toFixed(2)),
    rmsDbfs: Number(rmsDbfs.toFixed(1)),
    peakDbfs: Number(peakDbfs.toFixed(1)),
    noiseFloorDbfs: Number(noiseFloorDb.toFixed(1)),
    snrDb: Number(snrDb.toFixed(1)),
    activeSpeechSec: Number(activeSpeechSec.toFixed(2)),
    silenceRatio: Number(silenceRatio.toFixed(3)),
    isSilentOrInaudible,
    utteranceStartSec: Number(uttStartSec.toFixed(2)),
    utteranceEndSec: Number(uttEndSec.toFixed(2)),
    pauses,
    hesitationCount,
    longPauseCount,
    estimatedSyllables,
    noSpeechProb: isSilentOrInaudible ? 1 : Number(Math.max(0, Math.min(1, silenceRatio * 0.6)).toFixed(2)),
  }
}

export async function analyzeAudioSignalWithFfmpeg(audioPath: string): Promise<AcousticSummary> {
  if (!fs.existsSync(audioPath)) {
    throw new Error('Audio file not found on server')
  }
  const samples = await decodeAudioPcm(audioPath)
  return computeAcousticSummaryFromPcm(samples)
}
