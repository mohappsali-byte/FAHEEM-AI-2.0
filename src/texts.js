// مكتبة النصوص — مقسّمة على ثلاث مجموعات، مجموعة لكل مستوى،
// حتى يفرض الخادم حدّ الكلمات الخاص بكل مستوى في قواعد التطبيق.
import { useMemo } from 'react'
import { db } from './lib/db'
import { useLiveShared } from './lib/useLive'
import { LEVELS, TEXTS, countWords, levelOf, validateText } from './curriculum'

export function rowToText(row, levelId) {
  const level = LEVELS.some((l) => l.id === row.level) ? row.level : levelId
  return {
    id: row.id,
    level,
    title: row.title || String(row.text || '').slice(0, 24) || 'نص',
    text: row.text || '',
    topic: row.topic || 'عام',
    tip: row.tip || '',
    words: countWords(row.text || ''),
    active: row.active !== false,
    fromDb: true,
  }
}

/** كل نصوص المنصة، محدَّثة تلقائياً من قاعدة البيانات مع بديل ثابت آمن */
export function useTextLibrary() {
  const easy = useLiveShared(levelOf('easy').collection)
  const medium = useLiveShared(levelOf('medium').collection)
  const hard = useLiveShared(levelOf('hard').collection)

  const loading = easy.loading || medium.loading || hard.loading

  const texts = useMemo(() => {
    // الأساس: النصوص المضمّنة في المنهج (متاحة دائماً لكل زائر)
    const base = new Map()
    for (const t of TEXTS) {
      base.set(t.id, { ...t, words: countWords(t.text), active: true, fromDb: false })
    }

    // ثم تُطبَّق نسخ قاعدة البيانات فوقها: تعديل المعلم ونصوصه الجديدة
    const apply = (res, levelId) => {
      for (const row of res.data || []) {
        const mapped = rowToText(row, levelId)
        if (!mapped.text) continue
        base.set(mapped.id, mapped)
      }
    }
    apply(easy, 'easy')
    apply(medium, 'medium')
    apply(hard, 'hard')

    return Array.from(base.values()).filter((t) => t.active && t.text)
  }, [easy.data, medium.data, hard.data])

  return { texts, loading }
}

/** إحصاء النصوص لكل مستوى */
export function countByLevel(texts = []) {
  const map = {}
  for (const lv of LEVELS) map[lv.id] = 0
  for (const t of texts) map[t.level] = (map[t.level] || 0) + 1
  return map
}

/**
 * حفظ نص جديد أو تعديل نص قائم.
 * يتحقق من المستوى في الواجهة قبل أي كتابة، ثم يكتب في مجموعة المستوى
 * حيث يفرض الخادم حدّ الكلمات (words) الخاص بذلك المستوى.
 */
export async function saveText({ id, level, title, text, topic, tip, prevLevel, active = true }) {
  const check = validateText({ text, level })
  if (!check.ok) {
    const err = new Error(check.message)
    err.code = 'INVALID_TEXT'
    throw err
  }

  const target = levelOf(level)
  const payload = {
    title: String(title || '').trim() || String(text).trim().slice(0, 24),
    text: String(text).trim(),
    level: target.id,
    levelName: target.name,
    topic: String(topic || 'عام').trim(),
    tip: String(tip || '').trim(),
    words: countWords(text),
    active: active !== false,
  }

  const textId = id || `txt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

  if (id && prevLevel && prevLevel !== target.id) {
    // تغيّر المستوى: النص ينتقل إلى مجموعة المستوى الجديد
    await db.upsertShared(target.collection, payload, textId, { visibleTo: 'public' })
    try {
      await db.deleteShared(levelOf(prevLevel).collection, textId)
    } catch {
      // إن فشل الحذف تبقى النسخة القديمة معطّلة بدل أن تظهر مرتين
      await db.upsertShared(levelOf(prevLevel).collection, { active: false }, textId, { visibleTo: 'public' })
    }
    return textId
  }

  await db.upsertShared(target.collection, payload, textId, { visibleTo: 'public' })
  return textId
}

export async function deleteText({ id, level }) {
  await db.deleteShared(levelOf(level).collection, id)
}

export async function setTextActive({ id, level, active }) {
  await db.upsertShared(levelOf(level).collection, { active }, id, { visibleTo: 'public' })
}
