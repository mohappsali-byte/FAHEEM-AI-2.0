import { createPortal } from 'react-dom'
import { useState } from 'react'
import { X, Ear, Lightbulb, Sparkles, CheckCircle2, Clock } from 'lucide-react'
import ScoreRing from './ScoreRing'
import LetterChips from './LetterChips'
import WordDiff from './WordDiff'

export function shortDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر']
  return `${d.getDate()} ${months[d.getMonth()]}`
}

export function StatusBadge({ status }) {
  const published = status === 'published'
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
        published ? 'bg-[#ECFDF5] text-[#047857]' : 'bg-[#FFF7ED] text-[#B45309]'
      }`}
    >
      {published ? <CheckCircle2 size={11} /> : <Clock size={11} />}
      {published ? 'منشور' : 'مسودة'}
    </span>
  )
}

export default function AttemptCard({ attempt }) {
  const [open, setOpen] = useState(false)
  const shell = typeof document !== 'undefined' ? document.getElementById('app-shell') : null

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="w-full text-right rounded-2xl bg-white border border-[#E9EDF9] p-3.5 flex items-center gap-3 hover:border-primary/30 hover:shadow-soft transition"
      >
        <span className="shrink-0">
          <span className="block w-1.5 h-10 rounded-full" style={{ background: attempt.score >= 85 ? '#10B981' : attempt.score >= 60 ? '#F59E0B' : '#EF4444' }} />
        </span>
        <span className="flex-1 min-w-0">
          <span className="block font-display font-bold text-base text-[#172554] truncate">
            {attempt.title || attempt.target}
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
            <span className="text-[11px] text-[#64748B]">مستوى {attempt.levelName || attempt.unitName || '—'}</span>
            <span className="text-[11px] text-[#94A3B8]">·</span>
            <span className="text-[11px] text-[#64748B]">{shortDate(attempt.at || attempt.createdAt)}</span>
            <StatusBadge status={attempt.status} />
          </span>
        </span>
        <span
          className="shrink-0 w-11 h-11 rounded-xl flex items-center justify-center font-display font-extrabold"
          style={{
            background: attempt.score >= 85 ? 'rgba(16,185,129,0.12)' : attempt.score >= 60 ? 'rgba(245,158,11,0.14)' : 'rgba(239,68,68,0.10)',
            color: attempt.score >= 85 ? '#047857' : attempt.score >= 60 ? '#B45309' : '#B91C1C',
          }}
        >
          {attempt.score ?? 0}
        </span>
      </button>

      {open && createPortal(
        <div
          className="fixed inset-0 z-50 bg-[#172554]/50 backdrop-blur-sm flex items-end md:items-center justify-center p-0 md:p-6"
          style={{ height: 'var(--visual-height, 100dvh)' }}
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full md:max-w-xl bg-[#F7F9FF] rounded-t-3xl md:rounded-3xl p-5 md:p-6 overflow-y-auto"
            style={{ maxHeight: 'calc(var(--visual-height, 100dvh) - 1.5rem)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold text-[#64748B]">تقرير محاولة</p>
                <h3 className="font-display font-extrabold text-xl text-[#172554] mt-0.5">{attempt.title || 'تقرير قراءة'}</h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="w-9 h-9 rounded-full bg-white border border-[#E9EDF9] flex items-center justify-center text-[#64748B]"
                aria-label="إغلاق"
              >
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 rounded-3xl bg-white border border-[#E9EDF9] p-4 flex items-center gap-4">
              <ScoreRing score={attempt.score || 0} size={104} />
              <div className="min-w-0">
                <p className="text-[11px] text-[#64748B]">النص المطلوب</p>
                <p className="font-reading text-[#172554]" style={{ fontSize: 'clamp(1.4rem, 4vw, 2rem)', fontWeight: 600 }}>{attempt.target}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[#EEF1FA] text-[#4338CA]">
                    {attempt.verdict || '—'}
                  </span>
                  <StatusBadge status={attempt.status} />
                  {attempt.mode === 'practice' && (
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#EEF0FF] text-[#4338CA]">تدريب</span>
                  )}
                  <span className="text-[11px] text-[#94A3B8]">{shortDate(attempt.at || attempt.createdAt)}</span>
                </div>
              </div>
            </div>

            {attempt.transcript !== undefined && (
              <div className="mt-3 rounded-3xl bg-white border border-[#E9EDF9] p-4">
                <WordDiff reference={attempt.target} heard={attempt.transcript} />
              </div>
            )}

            {Array.isArray(attempt.letters) && attempt.letters.length > 0 && (
              <div className="mt-3 rounded-3xl bg-white border border-[#E9EDF9] p-4">
                <p className="text-xs font-semibold text-[#64748B] mb-3">الحروف ومخارجها</p>
                <LetterChips target={attempt.target} letters={attempt.letters} />
              </div>
            )}

            <div className="mt-3 rounded-3xl bg-white border border-[#E9EDF9] p-4 space-y-3">
              <div className="flex items-start gap-2">
                <Ear size={16} className="mt-0.5 text-[#0D9488] shrink-0" />
                <div>
                  <p className="text-xs font-semibold text-[#64748B]">ما سمعه فهيم</p>
                  <p className="text-sm text-[#172554]">{attempt.transcript ? `«${attempt.transcript}»` : 'لم يصل صوت واضح'}</p>
                </div>
              </div>
              {Array.isArray(attempt.notes) && attempt.notes.length > 0 && (
                <div className="flex items-start gap-2">
                  <Sparkles size={16} className="mt-0.5 text-[#4338CA] shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-[#64748B]">ملاحظات</p>
                    <ul className="text-sm text-[#172554] space-y-1 mt-0.5">
                      {attempt.notes.map((n, i) => (
                        <li key={i} className="flex gap-1.5">
                          <span className="text-[#4338CA]/50">•</span>
                          <span>{n}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
              {attempt.tip && (
                <div className="flex items-start gap-2">
                  <Lightbulb size={16} className="mt-0.5 text-[#B45309] shrink-0" />
                  <div>
                    <p className="text-xs font-semibold text-[#64748B]">نصيحة</p>
                    <p className="text-sm text-[#172554]">{attempt.tip}</p>
                  </div>
                </div>
              )}
              {attempt.teacherNote && (
                <div className="rounded-2xl bg-[#F1F5FF] border border-[#E0E7FF] p-3">
                  <p className="text-xs font-semibold text-[#4338CA]">ملاحظة المعلم</p>
                  <p className="text-sm text-[#172554] mt-0.5">{attempt.teacherNote}</p>
                </div>
              )}
            </div>

            <p className="mt-3 text-[11px] text-[#94A3B8] text-center leading-relaxed">
              التقييم آلي تقديري يعتمد على تحويل الصوت إلى نص، ويساعد على التدريب ولا يغني عن ملاحظة المعلم.
            </p>
          </div>
        </div>,
        shell || document.body
      )}
    </>
  )
}
