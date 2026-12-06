import { useCallback, useSyncExternalStore } from 'react'
import { GRADES } from '../students'
import { getMemoryIdentity } from '../lib/_session-store'
import { onIdentityChange } from '../lib/_identity-change'

const PREF_KEY_PREFIX = 'faheem:student-prefs:v1'
const SCALE_KEY_PREFIX = 'faheem:read-scale'

function currentPrefScope() {
  const mem = getMemoryIdentity()
  if (mem?.kind === 'teacher') {
    return { persistent: false, prefKey: null, scaleKey: null }
  }
  if (mem?.kind === 'student' && mem?.id) {
    return {
      persistent: true,
      prefKey: `${PREF_KEY_PREFIX}:${mem.id}`,
      scaleKey: `${SCALE_KEY_PREFIX}:${mem.id}`,
    }
  }
  return {
    persistent: true,
    prefKey: `${PREF_KEY_PREFIX}:guest`,
    scaleKey: `${SCALE_KEY_PREFIX}:guest`,
  }
}

export const GRADE_CARDS = [
  {
    id: GRADES[0],
    number: '١',
    short: 'الأول',
    band: 'early',
    suggestedLevel: 'easy',
    defaultReadScale: 1.2,
    tip: 'كلمات قصيرة وواضحة بحروف كبيرة تناسب بدايات القراءة.',
    color: '#22C55E',
    tint: '#ECFDF5',
  },
  {
    id: GRADES[1],
    number: '٢',
    short: 'الثاني',
    band: 'early',
    suggestedLevel: 'easy',
    defaultReadScale: 1.15,
    tip: 'جمل مألوفة وممتعة تدرّبك على الطلاقة والحركات.',
    color: '#10B981',
    tint: '#ECFDF5',
  },
  {
    id: GRADES[2],
    number: '٣',
    short: 'الثالث',
    band: 'mid',
    suggestedLevel: 'medium',
    defaultReadScale: 1.05,
    tip: 'فقرات مترابطة وتدريب متوازن على مخارج الحروف.',
    color: '#FBBF24',
    tint: '#FFFBEB',
  },
  {
    id: GRADES[3],
    number: '٤',
    short: 'الرابع',
    band: 'mid',
    suggestedLevel: 'medium',
    defaultReadScale: 1.0,
    tip: 'تراكيب أغنى تزيد ثقتك وسرعتك في القراءة الجهرية.',
    color: '#F59E0B',
    tint: '#FFFBEB',
  },
  {
    id: GRADES[4],
    number: '٥',
    short: 'الخامس',
    band: 'upper',
    suggestedLevel: 'hard',
    defaultReadScale: 1.0,
    tip: 'نصوص متكاملة تختبر الفصاحة وضبط المدود والوقف.',
    color: '#635BFF',
    tint: '#EEF0FF',
  },
  {
    id: GRADES[5],
    number: '٦',
    short: 'السادس',
    band: 'upper',
    suggestedLevel: 'hard',
    defaultReadScale: 1.0,
    tip: 'تحديات قرائية متقدمة لصقل الأداء والتميّز اللغوي.',
    color: '#4338E8',
    tint: '#EEF0FF',
  },
]

export function gradeMeta(gradeName) {
  return GRADE_CARDS.find((g) => g.id === gradeName) || GRADE_CARDS[0]
}

function defaultPrefsSnapshot() {
  const sysReduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  return {
    textSize: 'normal',
    reduceMotion: Boolean(sysReduce),
    grade: GRADES[0],
  }
}

function readStoredPrefs() {
  const scope = currentPrefScope()
  if (!scope.persistent || !scope.prefKey) return {}
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(scope.prefKey) : null
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

export function getStudentPrefsSnapshot() {
  const scope = currentPrefScope()
  if (!scope.persistent) return defaultPrefsSnapshot()
  const saved = readStoredPrefs()
  const base = defaultPrefsSnapshot()
  return {
    textSize: saved.textSize === 'large' || saved.textSize === 'xlarge' ? saved.textSize : base.textSize,
    reduceMotion: typeof saved.reduceMotion === 'boolean' ? saved.reduceMotion : base.reduceMotion,
    grade: GRADES.includes(saved.grade) ? saved.grade : base.grade,
  }
}

let currentPrefs = getStudentPrefsSnapshot()
const listeners = new Set()

function notifyListeners() {
  for (const listener of listeners) {
    try {
      listener()
    } catch { /* ignore */ }
  }
}

onIdentityChange(() => {
  currentPrefs = getStudentPrefsSnapshot()
  notifyListeners()
})

function subscribePrefs(listener) {
  listeners.add(listener)
  const onStorage = (e) => {
    const scope = currentPrefScope()
    if (scope.persistent && e.key === scope.prefKey) {
      currentPrefs = getStudentPrefsSnapshot()
      notifyListeners()
    }
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage)
  }
  return () => {
    listeners.delete(listener)
    if (typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage)
    }
  }
}

function getPrefsSnapshot() {
  return currentPrefs
}

function commitPrefs(patch) {
  const next = { ...currentPrefs, ...patch }
  if (
    next.textSize === currentPrefs.textSize &&
    next.reduceMotion === currentPrefs.reduceMotion &&
    next.grade === currentPrefs.grade
  ) {
    return
  }
  currentPrefs = next
  const scope = currentPrefScope()
  if (scope.persistent && scope.prefKey) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(scope.prefKey, JSON.stringify(next))
        if (patch.textSize !== undefined && scope.scaleKey) {
          const scaleMap = { normal: 1, large: 1.15, xlarge: 1.3 }
          localStorage.setItem(scope.scaleKey, String(scaleMap[next.textSize] || 1))
        }
      }
    } catch { /* ignore */ }
  }
  notifyListeners()
}

export function useStudentPrefs() {
  const prefs = useSyncExternalStore(subscribePrefs, getPrefsSnapshot, getPrefsSnapshot)

  const setTextSize = useCallback((textSize) => {
    const valid = textSize === 'large' || textSize === 'xlarge' ? textSize : 'normal'
    commitPrefs({ textSize: valid })
  }, [])

  const cycleTextSize = useCallback(() => {
    const order = ['normal', 'large', 'xlarge']
    const next = order[(order.indexOf(currentPrefs.textSize) + 1) % order.length]
    commitPrefs({ textSize: next })
  }, [])

  const toggleReduceMotion = useCallback(() => {
    commitPrefs({ reduceMotion: !currentPrefs.reduceMotion })
  }, [])

  const setGrade = useCallback((grade) => {
    if (!GRADES.includes(grade)) return
    commitPrefs({ grade })
  }, [])

  return {
    ...prefs,
    gradeInfo: gradeMeta(prefs.grade),
    setTextSize,
    cycleTextSize,
    toggleReduceMotion,
    setGrade,
  }
}
