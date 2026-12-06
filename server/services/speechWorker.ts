import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'

export interface AcousticPause {
  startSec: number
  endSec: number
  durationSec: number
  kind: 'short_pause' | 'hesitation' | 'long_pause'
}

export interface AcousticWordTiming {
  word: string
  startSec: number
  endSec: number
  durationMs: number
  probability: number
  wordRmsDbfs: number
  voicedRatio: number
  maxVoicedSegmentMs: number
  spectralCentroidHz: number
  highFreqRatio: number
  precedingPauseSec: number
}

export interface AcousticSummary {
  durationSec: number
  rmsDbfs: number
  peakDbfs: number
  noiseFloorDbfs: number
  snrDb: number
  activeSpeechSec: number
  silenceRatio: number
  isSilentOrInaudible: boolean
  utteranceStartSec: number
  utteranceEndSec: number
  pauses: AcousticPause[]
  hesitationCount: number
  longPauseCount: number
  estimatedSyllables: number
  noSpeechProb: number
}

export interface SpeechAnalysisResult {
  ok: boolean
  status: 'processing' | 'completed' | 'transcription_failed' | 'manual_review_required'
  provider: string
  transcript: string | null
  confidence: number | null
  words: AcousticWordTiming[]
  acoustic: AcousticSummary | null
  error?: string
}

interface PendingJob {
  id: string
  audioPath: string
  resolve: (res: SpeechAnalysisResult) => void
  timer: NodeJS.Timeout
}

class PersistentSpeechWorker {
  private proc: ChildProcessWithoutNullStreams | null = null
  private rl: readline.Interface | null = null
  private ready = false
  private starting: Promise<boolean> | null = null
  private pending = new Map<string, PendingJob>()
  private queue: Array<{
    audioPath: string
    resolve: (res: SpeechAnalysisResult) => void
  }> = []
  private busy = false
  private seq = 0

  private pythonChecked = false
  private pythonAvailable = false

  private getVenvDir(): string {
    const custom = process.env.FAHEEM_SPEECH_VENV_DIR?.trim()
    if (custom) return path.resolve(custom)
    return path.join(os.tmpdir(), 'faheem-speech-venv')
  }

  private getPythonPath(): string {
    const tmpVenvPython = path.join(this.getVenvDir(), 'bin', 'python3')
    if (fs.existsSync(tmpVenvPython)) return tmpVenvPython
    const legacyVenvPython = path.resolve(process.cwd(), '.venv', 'bin', 'python3')
    if (fs.existsSync(legacyVenvPython)) return legacyVenvPython
    return 'python3'
  }

  private getScriptPath(): string {
    return path.resolve(process.cwd(), 'server', 'services', 'speech_worker.py')
  }

  public isPreinstalledSync(): boolean {
    if (!fs.existsSync(this.getScriptPath())) return false
    const venvPy = path.join(this.getVenvDir(), 'bin', 'python3')
    if (fs.existsSync(venvPy)) return true
    const legacyVenvPy = path.resolve(process.cwd(), '.venv', 'bin', 'python3')
    return fs.existsSync(legacyVenvPy)
  }

  private async verifyOrBootstrapPython(): Promise<string | null> {
    const checkImport = (pyBin: string): Promise<boolean> =>
      new Promise((res) => {
        try {
          const chk = spawn(pyBin, ['-c', 'import numpy, faster_whisper'], { stdio: 'ignore' })
          chk.on('exit', (code) => res(code === 0))
          chk.on('error', () => res(false))
        } catch {
          res(false)
        }
      })

    const current = this.getPythonPath()
    if (await checkImport(current)) {
      this.pythonChecked = true
      this.pythonAvailable = true
      return current
    }

    if (this.pythonChecked && !this.pythonAvailable) {
      return null
    }

    if (process.env.FAHEEM_ALLOW_WHISPER_BOOTSTRAP !== '1') {
      this.pythonChecked = true
      this.pythonAvailable = false
      return null
    }

    const cwd = process.cwd()
    const venvDir = this.getVenvDir()
    const venvPy = path.join(venvDir, 'bin', 'python3')
    const venvPip = path.join(venvDir, 'bin', 'pip')
    const getPip = path.resolve(cwd, 'get-pip.py')

    const runCmd = (bin: string, args: string[], timeoutMs = 120_000): Promise<boolean> =>
      new Promise((res) => {
        try {
          const p = spawn(bin, args, { stdio: 'ignore' })
          const t = setTimeout(() => {
            try { p.kill() } catch { /* ignore */ }
            res(false)
          }, timeoutMs)
          p.on('exit', (code) => { clearTimeout(t); res(code === 0) })
          p.on('error', () => { clearTimeout(t); res(false) })
        } catch {
          res(false)
        }
      })

    if (!fs.existsSync(venvPy)) {
      const okVenv = (await runCmd('python3', ['-m', 'venv', venvDir], 30_000)) ||
        (await runCmd('python3', ['-m', 'venv', '--without-pip', venvDir], 30_000))
      if (!okVenv || !fs.existsSync(venvPy)) {
        this.pythonChecked = true
        this.pythonAvailable = false
        return null
      }
    }

    if (!fs.existsSync(venvPip) && fs.existsSync(getPip)) {
      await runCmd(venvPy, [getPip, '--quiet'], 60_000)
    }

    if (fs.existsSync(venvPip)) {
      await runCmd(venvPip, ['install', '--no-cache-dir', '--quiet', 'numpy', 'faster-whisper'], 180_000)
    }

    const ready = await checkImport(venvPy)
    this.pythonChecked = true
    this.pythonAvailable = ready
    return ready ? venvPy : null
  }

  private async ensureStarted(): Promise<boolean> {
    if (this.proc && this.ready) return true
    if (this.starting) return this.starting

    this.starting = (async () => {
      const scriptPath = this.getScriptPath()
      if (!fs.existsSync(scriptPath)) {
        this.starting = null
        return false
      }

      const pyPath = await this.verifyOrBootstrapPython()
      if (!pyPath) {
        this.starting = null
        return false
      }

      return new Promise<boolean>((resolve) => {
        const child = spawn(pyPath, [scriptPath, '--worker'], {
          stdio: ['pipe', 'pipe', 'pipe'],
          env: { ...process.env, PYTHONUNBUFFERED: '1' },
        })

      this.proc = child
      this.ready = false

      const startupTimeout = setTimeout(() => {
        if (!this.ready) {
          this.cleanupProcess()
          resolve(false)
        }
      }, 45_000)

      const rl = readline.createInterface({ input: child.stdout })
      this.rl = rl

      rl.on('line', (line) => {
        const trimmed = line.trim()
        if (!trimmed) return
        let msg: Record<string, unknown>
        try {
          msg = JSON.parse(trimmed) as Record<string, unknown>
        } catch {
          return
        }

        if (msg.ready === true) {
          this.ready = true
          clearTimeout(startupTimeout)
          this.starting = null
          resolve(true)
          return
        }

        const id = typeof msg.id === 'string' ? msg.id : ''
        const job = id ? this.pending.get(id) : undefined
        if (!job) return
        clearTimeout(job.timer)
        this.pending.delete(id)
        job.resolve({
          ok: Boolean(msg.ok),
          status: (msg.status as SpeechAnalysisResult['status']) || 'manual_review_required',
          provider: String(msg.provider || 'local-faster-whisper-small'),
          transcript: typeof msg.transcript === 'string' ? msg.transcript : null,
          confidence: typeof msg.confidence === 'number' ? msg.confidence : null,
          words: Array.isArray(msg.words) ? (msg.words as AcousticWordTiming[]) : [],
          acoustic: (msg.acoustic as AcousticSummary | null) || null,
          error: typeof msg.error === 'string' ? msg.error : undefined,
        })
      })

      child.stderr.on('data', (chunk) => {
        const text = String(chunk || '').trim()
        if (text && !text.includes('HF Hub')) {
          console.warn('[speechWorker]', text.slice(0, 300))
        }
      })

      child.on('exit', () => {
        clearTimeout(startupTimeout)
        this.cleanupProcess()
        if (this.starting) {
          this.starting = null
          resolve(false)
        }
      })

      child.on('error', () => {
        clearTimeout(startupTimeout)
        this.cleanupProcess()
        if (this.starting) {
          this.starting = null
          resolve(false)
        }
      })
      })
    })()

    return this.starting
  }

  private cleanupProcess() {
    this.ready = false
    if (this.rl) {
      try { this.rl.close() } catch { /* ignore */ }
      this.rl = null
    }
    if (this.proc) {
      try { this.proc.kill() } catch { /* ignore */ }
      this.proc = null
    }
    for (const [, job] of this.pending) {
      clearTimeout(job.timer)
      job.resolve({
        ok: false,
        status: 'manual_review_required',
        provider: 'local-faster-whisper',
        transcript: null,
        confidence: null,
        words: [],
        acoustic: null,
        error: 'Speech worker process restarted unexpectedly',
      })
    }
    this.pending.clear()
  }

  private async runJob(audioPath: string): Promise<SpeechAnalysisResult> {
    const ok = await this.ensureStarted()
    if (!ok || !this.proc || !this.proc.stdin.writable) {
      return {
        ok: false,
        status: 'manual_review_required',
        provider: 'local-faster-whisper',
        transcript: null,
        confidence: null,
        words: [],
        acoustic: null,
        error: 'Local faster-whisper worker unavailable',
      }
    }

    const id = `job_${++this.seq}_${Date.now()}`
    return new Promise<SpeechAnalysisResult>((resolve) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.cleanupProcess()
        resolve({
          ok: false,
          status: 'manual_review_required',
          provider: 'local-faster-whisper',
          transcript: null,
          confidence: null,
          words: [],
          acoustic: null,
          error: 'Audio analysis timed out',
        })
      }, 45_000)

      this.pending.set(id, { id, audioPath, resolve, timer })
      try {
        this.proc!.stdin.write(JSON.stringify({ id, audioPath }) + '\n')
      } catch (err) {
        clearTimeout(timer)
        this.pending.delete(id)
        resolve({
          ok: false,
          status: 'manual_review_required',
          provider: 'local-faster-whisper',
          transcript: null,
          confidence: null,
          words: [],
          acoustic: null,
          error: err instanceof Error ? err.message : 'Failed to write to worker',
        })
      }
    })
  }

  private drainQueue() {
    if (this.busy) return
    const next = this.queue.shift()
    if (!next) return
    this.busy = true
    this.runJob(next.audioPath)
      .then((res) => next.resolve(res))
      .catch((err) =>
        next.resolve({
          ok: false,
          status: 'manual_review_required',
          provider: 'local-faster-whisper',
          transcript: null,
          confidence: null,
          words: [],
          acoustic: null,
          error: err instanceof Error ? err.message : 'Worker error',
        }),
      )
      .finally(() => {
        this.busy = false
        this.drainQueue()
      })
  }

  analyze(audioPath: string): Promise<SpeechAnalysisResult> {
    if (!fs.existsSync(audioPath)) {
      return Promise.resolve({
        ok: false,
        status: 'transcription_failed',
        provider: 'local-faster-whisper',
        transcript: null,
        confidence: null,
        words: [],
        acoustic: null,
        error: 'Audio file not found on server',
      })
    }
    const stat = fs.statSync(audioPath)
    if (stat.size < 256) {
      return Promise.resolve({
        ok: true,
        status: 'manual_review_required',
        provider: 'local-faster-whisper',
        transcript: null,
        confidence: null,
        words: [],
        acoustic: null,
        error: 'Audio recording too small (< 256 bytes)',
      })
    }
    return new Promise((resolve) => {
      this.queue.push({ audioPath, resolve })
      this.drainQueue()
    })
  }
}

export const speechWorker = new PersistentSpeechWorker()
