import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { LEVEL_META, type LevelId } from './validation.js'
import { TEXTS as CURRICULUM_TEXTS, countWords as countCurriculumWords } from '../src/curriculum.js'

const DATA_DIR = path.join(process.cwd(), 'data')
const DB_PATH = process.env.FAHEEM_DB_PATH ? path.resolve(process.env.FAHEEM_DB_PATH) : path.join(DATA_DIR, 'faheem.db')
const AUDIO_DIR = process.env.FAHEEM_AUDIO_DIR
  ? path.resolve(process.env.FAHEEM_AUDIO_DIR)
  : process.env.FAHEEM_DB_PATH
    ? path.join(path.dirname(DB_PATH), `${path.basename(DB_PATH, path.extname(DB_PATH))}_audio`)
    : path.join(DATA_DIR, 'audio')
let _inMemoryFallbackSecret: string | null = null

export function getAudioStorageDir(): string {
  return AUDIO_DIR
}

let _db: DatabaseSync | null = null

export interface TeamConfigState {
  selfSignup: boolean
  loginConfig: {
    pin: boolean
    memberPicker: boolean
    loginName: 'username' | 'phone'
  }
  signup: {
    signup: 'invite' | 'approval' | 'anyone'
    signupRoles: string[]
    defaultRole: string
  }
  signupConfigured: boolean
  roleAccess: {
    adminRoles: string[]
    powers: Record<string, string[]>
    codePowers: Record<string, string[]>
    teamPowers: Record<string, string[]>
  }
}

export function defaultTeamConfig(): TeamConfigState {
  return {
    selfSignup: false,
    loginConfig: {
      pin: true,
      memberPicker: false,
      loginName: 'username',
    },
    signup: {
      signup: 'anyone',
      signupRoles: ['student'],
      defaultRole: 'student',
    },
    signupConfigured: false,
    roleAccess: {
      adminRoles: [],
      powers: {},
      codePowers: {},
      teamPowers: {},
    },
  }
}

function seedBuiltinTexts(db: DatabaseSync) {
  const specs: Array<{ file: string; level: LevelId; collection: string }> = [
    { file: 'texts_easy.json', level: 'easy', collection: 'texts_easy' },
    { file: 'texts_medium.json', level: 'medium', collection: 'texts_medium' },
    { file: 'texts_hard.json', level: 'hard', collection: 'texts_hard' },
  ]
  const check = db.prepare('SELECT COUNT(*) as cnt FROM custom_texts WHERE collection = ?')
  const insert = db.prepare(`
    INSERT OR IGNORE INTO custom_texts (
      id, collection, title, text, level, level_name, topic, tip, words, active, created_by, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'curriculum', ?, ?)
  `)

  const now = new Date().toISOString()
  for (const spec of specs) {
    const existing = check.get(spec.collection) as { cnt: number } | undefined
    if (existing && existing.cnt > 0) continue

    const filePath = path.join(DATA_DIR, spec.file)
    let items: Array<Record<string, unknown>> = []
    if (fs.existsSync(filePath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'))
        if (Array.isArray(parsed)) items = parsed
      } catch (err) {
        console.error(`[db] Failed to parse ${spec.file}:`, err)
      }
    }

    if (items.length === 0) {
      items = CURRICULUM_TEXTS
        .filter((t) => t.level === spec.level)
        .map((t) => ({
          id: t.id,
          title: t.title,
          text: t.text,
          topic: t.topic,
          tip: t.tip,
          words: countCurriculumWords(t.text),
        }))
    }

    const meta = LEVEL_META[spec.level]
    for (const item of items) {
      const payload = item?.data && typeof item.data === 'object' ? (item.data as Record<string, unknown>) : item
      const id = payload?.id || item?.id
      if (!id || !payload?.text) continue
      const words = typeof payload.words === 'number'
        ? payload.words
        : countCurriculumWords(String(payload.text))
      insert.run(
        String(id),
        spec.collection,
        String(payload.title || '').slice(0, 120) || 'نص',
        String(payload.text),
        meta.id,
        String(payload.levelName || meta.name),
        String(payload.topic || 'عام').slice(0, 80),
        String(payload.tip || '').slice(0, 400),
        words,
        now,
        now,
      )
    }
  }
}

export function getDb(): DatabaseSync {
  if (_db) return _db
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true })
  const db = new DatabaseSync(DB_PATH)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA foreign_keys = ON;')

  db.exec(`
    CREATE TABLE IF NOT EXISTS student_accounts (
      user_id TEXT PRIMARY KEY,
      handle TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      pin_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student',
      disabled_role TEXT,
      list TEXT NOT NULL DEFAULT 'users',
      status TEXT NOT NULL DEFAULT 'active',
      avatar_url TEXT,
      joined_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS student_invites (
      code TEXT PRIMARY KEY,
      handle TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student',
      list TEXT NOT NULL DEFAULT 'users',
      label TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      expires_at TEXT
    );

    CREATE TABLE IF NOT EXISTS students_roster (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      grade TEXT NOT NULL,
      level TEXT NOT NULL,
      level_name TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      handle TEXT,
      account_id TEXT,
      secret_code_hash TEXT,
      secret_code_plain TEXT,
      secret_owner_can_read INTEGER NOT NULL DEFAULT 0,
      group_id TEXT,
      visible_to TEXT,
      created_by TEXT NOT NULL,
      at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS enrollments (
      id TEXT PRIMARY KEY,
      roster_id TEXT,
      code TEXT,
      status TEXT NOT NULL,
      student_id TEXT NOT NULL,
      student_name TEXT NOT NULL,
      student_grade TEXT NOT NULL DEFAULT '',
      student_account TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      linked_by TEXT,
      requested_at TEXT,
      approved_at TEXT,
      at TEXT NOT NULL,
      group_id TEXT,
      visible_to TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_enrollments_student ON enrollments(student_id);

    CREATE TABLE IF NOT EXISTS attempts (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      student_name TEXT NOT NULL,
      text_id TEXT NOT NULL,
      title TEXT NOT NULL,
      target TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT '',
      level TEXT NOT NULL,
      level_name TEXT NOT NULL,
      unit_id TEXT NOT NULL,
      unit_name TEXT NOT NULL,
      difficulty TEXT NOT NULL,
      words INTEGER NOT NULL,
      mode TEXT NOT NULL,
      stats_json TEXT,
      transcript TEXT NOT NULL DEFAULT '',
      score INTEGER,
      verdict_json TEXT,
      letters_json TEXT,
      notes_json TEXT,
      tip TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL DEFAULT 'local',
      status TEXT NOT NULL DEFAULT 'draft',
      teacher_note TEXT,
      at TEXT NOT NULL,
      reviewed_at TEXT,
      reviewed_by TEXT,
      group_id TEXT,
      visible_to TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      assignment_id TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_attempts_student ON attempts(student_id);
    CREATE INDEX IF NOT EXISTS idx_attempts_status ON attempts(status);
    CREATE INDEX IF NOT EXISTS idx_attempts_created_at ON attempts(created_at);
  `);

  // Schema migration for Phase 3: Audio, Gemini AI Evaluation and Assignment Link
  try { db.exec('ALTER TABLE attempts ADD COLUMN audio_url TEXT;') } catch { /* exists */ }
  try { db.exec('ALTER TABLE attempts ADD COLUMN ai_evaluation_json TEXT;') } catch { /* exists */ }
  try { db.exec('ALTER TABLE attempts ADD COLUMN firestore_synced_at TEXT;') } catch { /* exists */ }
  try { db.exec('ALTER TABLE attempts ADD COLUMN assignment_id TEXT;') } catch { /* exists */ }

  // Migration: ensure attempts.score allows NULL for unevaluated attempts awaiting teacher review
  try {
    const cols = db.prepare('PRAGMA table_info(attempts)').all() as Array<{ name: string; notnull: number }>
    const scoreCol = cols.find((c) => c.name === 'score')
    if (scoreCol && scoreCol.notnull === 1) {
      db.exec('BEGIN')
      db.exec(`
        CREATE TABLE attempts__migration (
          id TEXT PRIMARY KEY,
          student_id TEXT NOT NULL,
          student_name TEXT NOT NULL,
          text_id TEXT NOT NULL,
          title TEXT NOT NULL,
          target TEXT NOT NULL,
          topic TEXT NOT NULL DEFAULT '',
          level TEXT NOT NULL,
          level_name TEXT NOT NULL,
          unit_id TEXT NOT NULL,
          unit_name TEXT NOT NULL,
          difficulty TEXT NOT NULL,
          words INTEGER NOT NULL,
          mode TEXT NOT NULL,
          stats_json TEXT,
          transcript TEXT NOT NULL DEFAULT '',
          score INTEGER,
          verdict_json TEXT,
          letters_json TEXT,
          notes_json TEXT,
          tip TEXT NOT NULL DEFAULT '',
          source TEXT NOT NULL DEFAULT 'local',
          status TEXT NOT NULL DEFAULT 'draft',
          teacher_note TEXT,
          at TEXT NOT NULL,
          reviewed_at TEXT,
          reviewed_by TEXT,
          group_id TEXT,
          visible_to TEXT,
          created_by TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          audio_url TEXT,
          ai_evaluation_json TEXT,
          firestore_synced_at TEXT,
          assignment_id TEXT
        );
      `)
      db.exec(`
        INSERT INTO attempts__migration (
          id, student_id, student_name, text_id, title, target, topic, level, level_name,
          unit_id, unit_name, difficulty, words, mode, stats_json, transcript, score,
          verdict_json, letters_json, notes_json, tip, source, status, teacher_note,
          at, reviewed_at, reviewed_by, group_id, visible_to, created_by, created_at, updated_at,
          audio_url, ai_evaluation_json, firestore_synced_at, assignment_id
        )
        SELECT
          id, student_id, student_name, text_id, title, target, topic, level, level_name,
          unit_id, unit_name, difficulty, words, mode, stats_json, transcript, score,
          verdict_json, letters_json, notes_json, tip, source, status, teacher_note,
          at, reviewed_at, reviewed_by, group_id, visible_to, created_by, created_at, updated_at,
          audio_url, ai_evaluation_json, firestore_synced_at, assignment_id
        FROM attempts;
      `)
      db.exec('DROP TABLE attempts;')
      db.exec('ALTER TABLE attempts__migration RENAME TO attempts;')
      db.exec('CREATE INDEX IF NOT EXISTS idx_attempts_student ON attempts(student_id);')
      db.exec('CREATE INDEX IF NOT EXISTS idx_attempts_status ON attempts(status);')
      db.exec('CREATE INDEX IF NOT EXISTS idx_attempts_created_at ON attempts(created_at);')
      db.exec('COMMIT')
    }
  } catch (err) {
    console.warn('[db] Note on attempts schema migration:', err)
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS audio_recordings (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      attempt_id TEXT,
      filename TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      duration_sec REAL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audio_recordings_student ON audio_recordings(student_id);
  `);
  try { db.exec('ALTER TABLE audio_recordings ADD COLUMN duration_sec REAL;') } catch { /* exists */ }
  db.exec(`

    CREATE TABLE IF NOT EXISTS assignments (
      id TEXT PRIMARY KEY,
      student_id TEXT NOT NULL,
      student_name TEXT NOT NULL DEFAULT '',
      text_id TEXT NOT NULL,
      title TEXT NOT NULL,
      text TEXT NOT NULL,
      words INTEGER NOT NULL,
      level TEXT NOT NULL,
      level_name TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      at TEXT NOT NULL,
      group_id TEXT,
      visible_to TEXT,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_assignments_student ON assignments(student_id);

    CREATE TABLE IF NOT EXISTS custom_texts (
      id TEXT PRIMARY KEY,
      collection TEXT NOT NULL,
      title TEXT NOT NULL,
      text TEXT NOT NULL,
      level TEXT NOT NULL,
      level_name TEXT NOT NULL,
      topic TEXT NOT NULL DEFAULT 'عام',
      tip TEXT NOT NULL DEFAULT '',
      words INTEGER NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_custom_texts_collection ON custom_texts(collection);

    CREATE TABLE IF NOT EXISTS app_config (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_rate_limits (
      bucket TEXT PRIMARY KEY,
      attempts INTEGER NOT NULL DEFAULT 0,
      first_attempt_at INTEGER NOT NULL,
      locked_until INTEGER
    );

    CREATE TABLE IF NOT EXISTS revoked_tokens (
      jti TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_revoked_tokens_exp ON revoked_tokens(expires_at);

    CREATE TABLE IF NOT EXISTS sync_tombstones (
      collection TEXT NOT NULL,
      doc_id TEXT NOT NULL,
      deleted_at TEXT NOT NULL,
      PRIMARY KEY (collection, doc_id)
    );

    CREATE TABLE IF NOT EXISTS teacher_accounts (
      id TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'teacher',
      status TEXT NOT NULL DEFAULT 'active',
      session_version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS teacher_access_codes (
      id TEXT PRIMARY KEY,
      teacher_id TEXT NOT NULL REFERENCES teacher_accounts(id) ON DELETE CASCADE,
      code_prefix TEXT NOT NULL,
      lookup_hmac TEXT UNIQUE NOT NULL,
      code_hash TEXT NOT NULL,
      label TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'active',
      created_by TEXT,
      created_at TEXT NOT NULL,
      last_used_at TEXT,
      revoked_at TEXT,
      rotated_from_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_teacher_access_codes_teacher ON teacher_access_codes(teacher_id);
    CREATE INDEX IF NOT EXISTS idx_teacher_access_codes_lookup ON teacher_access_codes(lookup_hmac);

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      attempt_id TEXT UNIQUE NOT NULL,
      report_number TEXT UNIQUE NOT NULL,
      student_id TEXT NOT NULL,
      student_name TEXT NOT NULL,
      grade TEXT NOT NULL DEFAULT '',
      text_id TEXT NOT NULL,
      title TEXT NOT NULL,
      target TEXT NOT NULL,
      transcript TEXT NOT NULL DEFAULT '',
      level TEXT NOT NULL,
      level_name TEXT NOT NULL,
      mode TEXT NOT NULL,
      assignment_id TEXT,
      score INTEGER,
      auto_score INTEGER,
      teacher_score INTEGER,
      teacher_note TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      is_teacher_approved INTEGER NOT NULL DEFAULT 0,
      duration_sec REAL,
      wcpm INTEGER,
      has_transcript INTEGER NOT NULL DEFAULT 0,
      transcript_source TEXT,
      audio_analyzed INTEGER NOT NULL DEFAULT 0,
      sub_scores_json TEXT,
      error_stats_json TEXT,
      ops_json TEXT,
      letters_json TEXT,
      phonetic_confusions_json TEXT,
      madd_issues_json TEXT,
      timeline_errors_json TEXT,
      notes_json TEXT,
      tip TEXT NOT NULL DEFAULT '',
      remedial_exercises_json TEXT,
      tashkeel_verification_json TEXT,
      score_breakdown_json TEXT,
      acoustic_metrics_json TEXT,
      audio_url TEXT,
      previous_report_id TEXT,
      previous_score INTEGER,
      delta_score INTEGER,
      sync_state TEXT NOT NULL DEFAULT 'saved_server',
      firestore_synced_at TEXT,
      reviewed_at TEXT,
      reviewed_by TEXT,
      at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_reports_student_at ON reports(student_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_reports_attempt ON reports(attempt_id);
    CREATE INDEX IF NOT EXISTS idx_reports_mode ON reports(mode);
  `)

  // Safe idempotent backfill for pre-existing evaluated attempts without a report record
  try {
    const missing = db.prepare(`
      SELECT a.*
      FROM attempts a
      LEFT JOIN reports r ON r.attempt_id = a.id
      WHERE r.id IS NULL
      ORDER BY a.created_at ASC
    `).all() as Array<Record<string, unknown>>

    if (missing.length > 0) {
      const insertRpt = db.prepare(`
        INSERT OR IGNORE INTO reports (
          id, attempt_id, report_number, student_id, student_name, grade, text_id, title, target, transcript,
          level, level_name, mode, assignment_id, score, auto_score, teacher_score, teacher_note, status, is_teacher_approved,
          duration_sec, wcpm, has_transcript, transcript_source, audio_analyzed,
          sub_scores_json, error_stats_json, ops_json, letters_json, phonetic_confusions_json, madd_issues_json,
          timeline_errors_json, notes_json, tip, remedial_exercises_json, tashkeel_verification_json,
          score_breakdown_json, acoustic_metrics_json, audio_url,
          previous_report_id, previous_score, delta_score, sync_state, firestore_synced_at, reviewed_at, reviewed_by,
          at, created_at, updated_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?, ?,
          ?, ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?, 'saved_server', ?, ?, ?,
          ?, ?, ?
        )
      `)
      const findRosterGrade = db.prepare(`
        SELECT grade FROM students_roster WHERE account_id = ? OR id = ? LIMIT 1
      `)
      const findEnrollGrade = db.prepare(`
        SELECT student_grade FROM enrollments WHERE student_id = ? LIMIT 1
      `)
      const lastByStudent = new Map<string, { id: string; score: number | null }>()

      for (const a of missing) {
        const sid = String(a.student_id)
        const aid = String(a.id)
        const created = String(a.at || a.created_at || new Date().toISOString())
        const datePart = created.slice(0, 10).replace(/-/g, '') || new Date().toISOString().slice(0, 10).replace(/-/g, '')
        const hashSuffix = crypto.createHash('sha1').update(aid).digest('hex').slice(0, 6).toUpperCase()
        const reportNumber = `FHM-${datePart}-${hashSuffix}`
        const reportId = `rpt_${crypto.createHash('sha1').update(`rpt:${aid}`).digest('hex').slice(0, 16)}`
        const rosterRow = findRosterGrade.get(sid, sid) as { grade?: string } | undefined
        const enrollRow = findEnrollGrade.get(sid) as { student_grade?: string } | undefined
        const grade = String(rosterRow?.grade || enrollRow?.student_grade || '')
        const status = String(a.status || 'draft') === 'published' ? 'published' : 'draft'
        const isApproved = status === 'published' ? 1 : 0
        const scoreVal = a.score !== null && a.score !== undefined && Number.isFinite(Number(a.score)) ? Math.round(Number(a.score)) : null
        let durationSec: number | null = null
        let wcpm: number | null = null
        let errorStatsJson: string | null = a.stats_json ? String(a.stats_json) : null
        let aiEval: Record<string, unknown> | null = null
        if (a.ai_evaluation_json) {
          try {
            aiEval = JSON.parse(String(a.ai_evaluation_json)) as Record<string, unknown>
          } catch { /* ignore */ }
        }
        if (aiEval && typeof aiEval.durationSec === 'number' && Number.isFinite(aiEval.durationSec)) {
          durationSec = Number(aiEval.durationSec.toFixed(1))
        }
        if (aiEval && typeof aiEval.wcpm === 'number' && Number.isFinite(aiEval.wcpm)) {
          wcpm = Math.round(aiEval.wcpm)
        }
        if (aiEval && (aiEval.counts || aiEval.wordStats) && !errorStatsJson) {
          errorStatsJson = JSON.stringify(aiEval.counts || aiEval.wordStats)
        }
        const transcriptSource = aiEval?.transcriptSource ? String(aiEval.transcriptSource) : null
        const audioAnalyzed = aiEval?.audioAnalyzed ? 1 : 0
        const subScoresJson = aiEval?.subScores ? JSON.stringify(aiEval.subScores) : null
        const opsJson = Array.isArray(aiEval?.ops) ? JSON.stringify(aiEval.ops) : null
        const phoneticConfJson = Array.isArray(aiEval?.phoneticConfusions) ? JSON.stringify(aiEval.phoneticConfusions) : '[]'
        const maddIssuesJson = Array.isArray(aiEval?.maddIssues) ? JSON.stringify(aiEval.maddIssues) : '[]'
        const timelineJson = Array.isArray(aiEval?.timelineErrors) ? JSON.stringify(aiEval.timelineErrors) : '[]'
        const remedialJson = Array.isArray(aiEval?.remedialExercises) ? JSON.stringify(aiEval.remedialExercises) : '[]'
        const tashkeelJson = aiEval?.tashkeelVerification ? JSON.stringify(aiEval.tashkeelVerification) : null
        const breakdownJson = aiEval?.scoreBreakdown ? JSON.stringify(aiEval.scoreBreakdown) : null
        const acousticJson = aiEval?.acousticMetrics ? JSON.stringify(aiEval.acousticMetrics) : null
        const autoScore = aiEval && typeof aiEval.score === 'number' ? Math.round(aiEval.score) : scoreVal
        const teacherScore = isApproved ? scoreVal : null
        const prev = lastByStudent.get(sid) || null
        const prevScore = prev?.score ?? null
        const delta = prevScore !== null && scoreVal !== null ? scoreVal - prevScore : null

        insertRpt.run(
          reportId,
          aid,
          reportNumber,
          sid,
          String(a.student_name || 'طالب'),
          grade,
          String(a.text_id || 'custom'),
          String(a.title || 'نص'),
          String(a.target || ''),
          String(a.transcript || ''),
          String(a.level || 'easy'),
          String(a.level_name || 'سهل'),
          String(a.mode || 'test') === 'practice' ? 'practice' : 'test',
          a.assignment_id ? String(a.assignment_id) : null,
          scoreVal,
          autoScore,
          teacherScore,
          a.teacher_note != null ? String(a.teacher_note) : null,
          status,
          isApproved,
          durationSec,
          wcpm,
          String(a.transcript || '').trim().length > 0 ? 1 : 0,
          transcriptSource,
          audioAnalyzed,
          subScoresJson,
          errorStatsJson,
          opsJson,
          a.letters_json ? String(a.letters_json) : null,
          phoneticConfJson,
          maddIssuesJson,
          timelineJson,
          a.notes_json ? String(a.notes_json) : '[]',
          String(a.tip || ''),
          remedialJson,
          tashkeelJson,
          breakdownJson,
          acousticJson,
          a.audio_url ? String(a.audio_url) : null,
          prev?.id || null,
          prevScore,
          delta,
          a.firestore_synced_at ? String(a.firestore_synced_at) : null,
          a.reviewed_at ? String(a.reviewed_at) : null,
          a.reviewed_by ? String(a.reviewed_by) : null,
          created,
          String(a.created_at || created),
          String(a.updated_at || created),
        )
        if (scoreVal !== null) {
          lastByStudent.set(sid, { id: reportId, score: scoreVal })
        }
      }
    }

    // Repair any pre-existing backfilled reports missing sub_scores_json when attempts has ai_evaluation_json
    const needRepair = db.prepare(`
      SELECT r.id as report_id, a.ai_evaluation_json
      FROM reports r
      JOIN attempts a ON a.id = r.attempt_id
      WHERE r.sub_scores_json IS NULL AND a.ai_evaluation_json IS NOT NULL
    `).all() as Array<{ report_id: string; ai_evaluation_json: string }>

    if (needRepair.length > 0) {
      const repairStmt = db.prepare(`
        UPDATE reports SET
          duration_sec = COALESCE(duration_sec, ?),
          transcript_source = COALESCE(transcript_source, ?),
          sub_scores_json = COALESCE(sub_scores_json, ?),
          ops_json = COALESCE(ops_json, ?),
          phonetic_confusions_json = COALESCE(phonetic_confusions_json, ?),
          madd_issues_json = COALESCE(madd_issues_json, ?),
          timeline_errors_json = COALESCE(timeline_errors_json, ?),
          remedial_exercises_json = COALESCE(remedial_exercises_json, ?),
          tashkeel_verification_json = COALESCE(tashkeel_verification_json, ?),
          score_breakdown_json = COALESCE(score_breakdown_json, ?),
          acoustic_metrics_json = COALESCE(acoustic_metrics_json, ?)
        WHERE id = ?
      `)
      for (const row of needRepair) {
        try {
          const aiEval = JSON.parse(row.ai_evaluation_json) as Record<string, unknown>
          repairStmt.run(
            typeof aiEval.durationSec === 'number' ? Number(aiEval.durationSec.toFixed(1)) : null,
            aiEval.transcriptSource ? String(aiEval.transcriptSource) : null,
            aiEval.subScores ? JSON.stringify(aiEval.subScores) : null,
            Array.isArray(aiEval.ops) ? JSON.stringify(aiEval.ops) : null,
            Array.isArray(aiEval.phoneticConfusions) ? JSON.stringify(aiEval.phoneticConfusions) : null,
            Array.isArray(aiEval.maddIssues) ? JSON.stringify(aiEval.maddIssues) : null,
            Array.isArray(aiEval.timelineErrors) ? JSON.stringify(aiEval.timelineErrors) : null,
            Array.isArray(aiEval.remedialExercises) ? JSON.stringify(aiEval.remedialExercises) : null,
            aiEval.tashkeelVerification ? JSON.stringify(aiEval.tashkeelVerification) : null,
            aiEval.scoreBreakdown ? JSON.stringify(aiEval.scoreBreakdown) : null,
            aiEval.acousticMetrics ? JSON.stringify(aiEval.acousticMetrics) : null,
            row.report_id,
          )
        } catch { /* ignore */ }
      }
    }
  } catch (err) {
    console.warn('[db] Note on reports backfill:', err)
  }

  seedBuiltinTexts(db)
  _db = db
  return db
}

export function getAppConfig<T>(key: string, fallback: T): T {
  const db = getDb()
  const row = db.prepare('SELECT value_json FROM app_config WHERE key = ?').get(key) as { value_json: string } | undefined
  if (!row) return fallback
  try {
    return JSON.parse(row.value_json) as T
  } catch {
    return fallback
  }
}

export function setAppConfig<T>(key: string, value: T): void {
  const db = getDb()
  db.prepare(`
    INSERT INTO app_config (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(key, JSON.stringify(value), new Date().toISOString())
}

export function getTeamConfig(): TeamConfigState {
  const def = defaultTeamConfig()
  const saved = getAppConfig<Partial<TeamConfigState>>('team_config', {})
  return {
    ...def,
    ...saved,
    loginConfig: { ...def.loginConfig, ...(saved.loginConfig || {}) },
    signup: { ...def.signup, ...(saved.signup || {}) },
    roleAccess: { ...def.roleAccess, ...(saved.roleAccess || {}) },
  }
}

export function saveTeamConfig(cfg: TeamConfigState): void {
  setAppConfig('team_config', cfg)
}

export function getOrCreateSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim()
  if (envSecret && envSecret.length >= 16) return envSecret

  if (_inMemoryFallbackSecret) return _inMemoryFallbackSecret

  const db = getDb()
  const row = db.prepare("SELECT value_json FROM app_config WHERE key = 'internal_session_secret'").get() as
    | { value_json: string }
    | undefined
  if (row?.value_json) {
    try {
      const parsed = JSON.parse(row.value_json)
      if (typeof parsed === 'string' && parsed.length >= 32) {
        _inMemoryFallbackSecret = parsed
        return parsed
      }
    } catch { /* regenerate below */ }
  }

  const generated = crypto.randomBytes(32).toString('hex')
  db.prepare(`
    INSERT INTO app_config (key, value_json, updated_at)
    VALUES ('internal_session_secret', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(JSON.stringify(generated), new Date().toISOString())
  _inMemoryFallbackSecret = generated
  return _inMemoryFallbackSecret
}

export function getOrCreateTeacherCodePepper(): string {
  const envPepper = process.env.TEACHER_CODE_PEPPER?.trim()
  if (envPepper && envPepper.length >= 16) return envPepper

  const db = getDb()
  const row = db.prepare("SELECT value_json FROM app_config WHERE key = 'teacher_code_pepper'").get() as
    | { value_json: string }
    | undefined
  if (row?.value_json) {
    try {
      const parsed = JSON.parse(row.value_json)
      if (typeof parsed === 'string' && parsed.length >= 32) {
        return parsed
      }
    } catch { /* regenerate below */ }
  }

  const generated = crypto.randomBytes(32).toString('hex')
  db.prepare(`
    INSERT INTO app_config (key, value_json, updated_at)
    VALUES ('teacher_code_pepper', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(JSON.stringify(generated), new Date().toISOString())
  return generated
}

export function revokeTokenJti(jti: string, expiresAtMs: number): void {
  if (!jti) return
  const db = getDb()
  const now = Date.now()
  db.prepare('DELETE FROM revoked_tokens WHERE expires_at <= ?').run(now)
  db.prepare(`
    INSERT INTO revoked_tokens (jti, expires_at)
    VALUES (?, ?)
    ON CONFLICT(jti) DO UPDATE SET expires_at = excluded.expires_at
  `).run(jti, Math.max(now + 60_000, Math.round(expiresAtMs)))
}

export function isTokenRevoked(jti: string | undefined | null): boolean {
  if (!jti) return false
  const db = getDb()
  const now = Date.now()
  const row = db.prepare('SELECT expires_at FROM revoked_tokens WHERE jti = ?').get(jti) as { expires_at: number } | undefined
  if (!row) return false
  if (row.expires_at <= now) {
    db.prepare('DELETE FROM revoked_tokens WHERE jti = ?').run(jti)
    return false
  }
  return true
}

export function checkRateLimit(bucket: string, maxAttempts: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const db = getDb()
  const now = Date.now()
  const row = db.prepare('SELECT attempts, first_attempt_at, locked_until FROM auth_rate_limits WHERE bucket = ?').get(bucket) as
    | { attempts: number; first_attempt_at: number; locked_until: number | null }
    | undefined

  if (!row) return { allowed: true, retryAfterSec: 0 }
  if (row.locked_until && row.locked_until > now) {
    return { allowed: false, retryAfterSec: Math.ceil((row.locked_until - now) / 1000) }
  }
  if (now - row.first_attempt_at > windowMs) {
    db.prepare('DELETE FROM auth_rate_limits WHERE bucket = ?').run(bucket)
    return { allowed: true, retryAfterSec: 0 }
  }
  if (row.attempts >= maxAttempts) {
    const lockedUntil = row.first_attempt_at + windowMs
    db.prepare('UPDATE auth_rate_limits SET locked_until = ? WHERE bucket = ?').run(lockedUntil, bucket)
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((lockedUntil - now) / 1000)) }
  }
  return { allowed: true, retryAfterSec: 0 }
}

export function recordRateLimitFailure(bucket: string, maxAttempts: number, windowMs: number, lockMs: number): { locked: boolean; retryAfterSec: number } {
  const db = getDb()
  const now = Date.now()
  const row = db.prepare('SELECT attempts, first_attempt_at, locked_until FROM auth_rate_limits WHERE bucket = ?').get(bucket) as
    | { attempts: number; first_attempt_at: number; locked_until: number | null }
    | undefined

  if (!row || now - row.first_attempt_at > windowMs) {
    const nextAttempts = 1
    const lockedUntil = nextAttempts >= maxAttempts ? now + lockMs : null
    db.prepare(`
      INSERT INTO auth_rate_limits (bucket, attempts, first_attempt_at, locked_until)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(bucket) DO UPDATE SET
        attempts = excluded.attempts,
        first_attempt_at = excluded.first_attempt_at,
        locked_until = excluded.locked_until
    `).run(bucket, nextAttempts, now, lockedUntil)
    return { locked: !!lockedUntil, retryAfterSec: lockedUntil ? Math.ceil(lockMs / 1000) : 0 }
  }

  const nextAttempts = row.attempts + 1
  const lockedUntil = nextAttempts >= maxAttempts ? now + lockMs : row.locked_until
  db.prepare('UPDATE auth_rate_limits SET attempts = ?, locked_until = ? WHERE bucket = ?').run(nextAttempts, lockedUntil, bucket)
  return { locked: !!lockedUntil && lockedUntil > now, retryAfterSec: lockedUntil ? Math.ceil((lockedUntil - now) / 1000) : 0 }
}

export function clearRateLimit(bucket: string): void {
  const db = getDb()
  db.prepare('DELETE FROM auth_rate_limits WHERE bucket = ?').run(bucket)
}
