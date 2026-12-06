// نظام التحفيز والإنجازات الفعلي — يعتمد فقط على المحاولات الحقيقية وجلسات التدريب المحلية

const PRACTICE_KEY_PREFIX = 'faheem:practice-log:v1:'

function practiceKey(userId) {
  return `${PRACTICE_KEY_PREFIX}${userId || 'guest'}`
}

export function readPracticeLog(userId) {
  try {
    if (typeof localStorage === 'undefined') return []
    const raw = localStorage.getItem(practiceKey(userId))
    if (!raw) return []
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr : []
  } catch {
    return []
  }
}

/**
 * تسجيل جلسة تدريب ذاتي محلياً في متصفح الطالب فقط.
 * لا يُرسل هذا السجل إلى المعلم أو إلى مجموعة attempts إطلاقاً.
 */
export function recordLocalPractice(userId, entry) {
  try {
    if (typeof localStorage === 'undefined' || !entry) return
    const list = readPracticeLog(userId)
    const item = {
      id: `prc_${Date.now().toString(36)}`,
      textId: entry.textId || '',
      title: entry.title || '',
      level: entry.level || 'easy',
      levelName: entry.levelName || 'سهل',
      score: entry.score !== null && entry.score !== undefined && Number.isFinite(Number(entry.score))
        ? Math.round(Number(entry.score))
        : null,
      subScores: entry.subScores || null,
      at: new Date().toISOString(),
      mode: 'practice',
    }
    const next = [item, ...list].slice(0, 120)
    localStorage.setItem(practiceKey(userId), JSON.stringify(next))
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('faheem:practice-updated'))
    }
    return item
  } catch {
    return null
  }
}

export function starsForAttempt(score, _hasAudioOrTranscript = true) {
  if (score === null || score === undefined || !Number.isFinite(Number(score))) {
    return 0
  }
  const s = Number(score)
  if (s >= 90) return 3
  if (s >= 72) return 2
  return 1
}

export function levelRankForPoints(points) {
  const tiers = [
    { level: 1, title: 'قارئ مبتدئ', min: 0, max: 60 },
    { level: 2, title: 'مستكشف الكلمات', min: 60, max: 180 },
    { level: 3, title: 'نجم القراءة', min: 180, max: 360 },
    { level: 4, title: 'فارس الفصحى', min: 360, max: 650 },
    { level: 5, title: 'بطل فهيم', min: 650, max: 1200 },
  ]
  for (let i = tiers.length - 1; i >= 0; i--) {
    if (points >= tiers[i].min) {
      const cur = tiers[i]
      const span = Math.max(1, cur.max - cur.min)
      const pct = Math.min(100, Math.round(((points - cur.min) / span) * 100))
      return { ...cur, pct, nextAt: cur.max, isMax: i === tiers.length - 1 }
    }
  }
  return { ...tiers[0], pct: 0, nextAt: tiers[0].max, isMax: false }
}

/**
 * حساب النجوم والنقاط والأوسمة من المحاولات الفعلية فقط.
 */
export function computeRealGamification({ attempts = [], practiceLog = [], assignments = [], totalTexts = 62 } = {}) {
  const serverList = Array.isArray(attempts) ? attempts : []
  const localPractice = Array.isArray(practiceLog) ? practiceLog : []
  const assignedList = Array.isArray(assignments) ? assignments : []

  // دمج المحاولات الحقيقية للمؤشرات التعليمية دون تكرار حساب نفس الجلسة
  const combined = [...serverList, ...localPractice]
  const ratedServer = serverList.filter((a) => a.score !== null && a.score !== undefined && Number.isFinite(Number(a.score)))
  const ratedAll = combined.filter((a) => a.score !== null && a.score !== undefined && Number.isFinite(Number(a.score)))

  let stars = 0
  let points = 0

  for (const a of serverList) {
    const hasScore = a.score !== null && a.score !== undefined && Number.isFinite(Number(a.score))
    if (hasScore) {
      stars += starsForAttempt(a.score)
      const base = 15
      const bonus = Math.round(Number(a.score) * 0.25)
      const approvedBonus = a.status === 'published' ? 15 : 0
      points += base + bonus + approvedBonus
    } else if (a.status === 'published') {
      points += 15
    }
  }

  for (const p of localPractice) {
    const hasScore = p.score !== null && p.score !== undefined && Number.isFinite(Number(p.score))
    if (!hasScore) continue
    stars += starsForAttempt(p.score)
    const base = 10
    const bonus = Math.round(Number(p.score) * 0.15)
    points += base + bonus
  }

  const completedTextIds = new Set()
  for (const row of combined) {
    if (row?.textId) completedTextIds.add(row.textId)
  }

  // التحقق من تحسن المستوى: مقارنة محاولة أحدث بأخرى أقدم في النص نفسه أو ارتفاع متوسط آخر ٣ محاولات
  const byTextChrono = new Map()
  const sortedRated = ratedAll
    .slice()
    .sort((a, b) => String(a.at || a.createdAt || '').localeCompare(String(b.at || b.createdAt || '')))
  for (const row of sortedRated) {
    if (!row.textId) continue
    if (!byTextChrono.has(row.textId)) byTextChrono.set(row.textId, [])
    byTextChrono.get(row.textId).push(Number(row.score))
  }
  let hasImprovement = false
  for (const scores of byTextChrono.values()) {
    if (scores.length >= 2 && scores[scores.length - 1] > scores[0]) {
      hasImprovement = true
      break
    }
  }
  if (!hasImprovement && sortedRated.length >= 4) {
    const mid = Math.floor(sortedRated.length / 2)
    const firstHalfAvg = sortedRated.slice(0, mid).reduce((s, r) => s + Number(r.score), 0) / mid
    const secondHalfAvg = sortedRated.slice(mid).reduce((s, r) => s + Number(r.score), 0) / (sortedRated.length - mid)
    if (secondHalfAvg > firstHalfAvg + 3) hasImprovement = true
  }

  // إكمال الواجبات: وجود واجب مسند من المعلم تمت قراءته وإرساله
  const assignmentTextIds = new Set(assignedList.map((a) => a.textId).filter(Boolean))
  const completedAssignments = serverList.filter((a) => a.textId && assignmentTextIds.has(a.textId)).length
  const approvedAssignments = serverList.filter((a) => a.status === 'published').length

  const totalReadings = combined.length
  const bestScore = ratedAll.length ? Math.max(...ratedAll.map((a) => Number(a.score))) : 0
  const avgScore = ratedServer.length
    ? Math.round(ratedServer.reduce((s, a) => s + Number(a.score), 0) / ratedServer.length)
    : ratedAll.length
      ? Math.round(ratedAll.reduce((s, a) => s + Number(a.score), 0) / ratedAll.length)
      : 0

  const badges = [
    {
      id: 'first_reading',
      title: 'أول قراءة',
      desc: 'أكمل أول قراءة بصوتك في المنصة',
      unlocked: totalReadings >= 1,
      progress: Math.min(1, totalReadings),
      target: 1,
      tone: 'yellow',
    },
    {
      id: 'level_improved',
      title: 'تحسين المستوى',
      desc: 'ارفع درجتك عند إعادة قراءة نص أو عبر المحاولات',
      unlocked: hasImprovement,
      progress: hasImprovement ? 1 : 0,
      target: 1,
      tone: 'green',
    },
    {
      id: 'homework_done',
      title: 'إكمال الواجبات',
      desc: 'أرسل واجباً مدرسياً للمعلم أو احصل على اعتماد',
      unlocked: completedAssignments >= 1 || approvedAssignments >= 1,
      progress: Math.min(1, completedAssignments + approvedAssignments),
      target: 1,
      tone: 'purple',
    },
    {
      id: 'five_readings',
      title: 'قارئ نشيط',
      desc: 'أكمل ٥ قراءات فعلية',
      unlocked: totalReadings >= 5,
      progress: Math.min(5, totalReadings),
      target: 5,
      tone: 'blue',
    },
    {
      id: 'self_trainer',
      title: 'متدرب شغوف',
      desc: 'أكمل ٣ جلسات في ركن التدرّب بنفسك',
      unlocked: localPractice.length >= 3,
      progress: Math.min(3, localPractice.length),
      target: 3,
      tone: 'purple',
    },
    {
      id: 'accurate_voice',
      title: 'نطق متقن',
      desc: 'حقّق ٩٠٪ فأكثر في إحدى قراءاتك',
      unlocked: bestScore >= 90,
      progress: Math.min(90, bestScore),
      target: 90,
      tone: 'green',
    },
    {
      id: 'library_explorer',
      title: 'رحلة المعرفة',
      desc: 'اقرأ ١٠ نصوص مختلفة من المكتبة',
      unlocked: completedTextIds.size >= Math.min(10, totalTexts),
      progress: Math.min(10, completedTextIds.size),
      target: Math.min(10, totalTexts),
      tone: 'yellow',
    },
  ]

  const rank = levelRankForPoints(points)
  const unlockedCount = badges.filter((b) => b.unlocked).length

  return {
    stars,
    points,
    rank,
    badges,
    unlockedCount,
    totalReadings,
    practiceCount: localPractice.length,
    officialCount: serverList.length,
    completedTexts: completedTextIds.size,
    avgScore,
    bestScore,
    approvedAssignments,
    completedAssignments,
    hasImprovement,
  }
}

/**
 * تحليل المهارات المتقنة والمهارات المحتاجة للتدريب من بيانات المحاولات الحقيقية.
 */
export function computeSkillInsights(attempts = [], practiceLog = []) {
  const all = [...(attempts || []), ...(practiceLog || [])]
  const buckets = {
    wordAccuracy: { label: 'قراءة الكلمات بدقة', sum: 0, count: 0, tip: 'اقرأ الكلمة كاملة بهدوء قبل الانتقال للتالية.' },
    letterAccuracy: { label: 'وضوح الحروف ومخارجها', sum: 0, count: 0, tip: 'أظهر كل حرف بوضوح خصوصاً الحروف المتقاربة.' },
    fluencyScore: { label: 'الطلاقة وسرعة القراءة', sum: 0, count: 0, tip: 'تدرب على قراءة الجملة متصلة دون توقف طويل.' },
    maddScore: { label: 'إشباع حروف المد', sum: 0, count: 0, tip: 'امدد الألف والواو والياء بمقدارها الطبيعي.' },
  }

  const confusionMap = new Map()

  for (const row of all) {
    const subs = row?.subScores || row?.aiEvaluation?.subScores
    if (subs) {
      for (const k of Object.keys(buckets)) {
        const val = subs[k]
        if (val !== null && val !== undefined && Number.isFinite(Number(val))) {
          buckets[k].sum += Number(val)
          buckets[k].count += 1
        }
      }
    }
    const confs = row?.aiEvaluation?.phoneticConfusions || []
    for (const c of confs) {
      const key = c?.group || (c?.expected && c?.observed ? `${c.expected} / ${c.observed}` : '')
      if (!key) continue
      confusionMap.set(key, (confusionMap.get(key) || 0) + 1)
    }
  }

  const skills = Object.entries(buckets)
    .filter(([, b]) => b.count > 0)
    .map(([id, b]) => ({
      id,
      label: b.label,
      avg: Math.round(b.sum / b.count),
      tip: b.tip,
    }))

  const mastered = skills.filter((s) => s.avg >= 80).sort((a, b) => b.avg - a.avg)
  const needsPractice = skills.filter((s) => s.avg < 80).sort((a, b) => a.avg - b.avg)

  const topConfusions = Array.from(confusionMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([label, count]) => ({ label, count }))

  return { mastered, needsPractice, topConfusions, hasData: skills.length > 0 }
}
