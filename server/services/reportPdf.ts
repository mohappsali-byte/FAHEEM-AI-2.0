import path from 'node:path'
import fs from 'node:fs'
import PDFDocument from 'pdfkit'

export interface PdfReportRecord {
  id: string
  attemptId: string
  reportNumber: string
  studentId: string
  studentName: string
  grade: string
  textId: string
  title: string
  target: string
  transcript: string
  level: string
  levelName: string
  mode: 'practice' | 'test'
  assignmentId?: string | null
  score: number | null
  autoScore: number | null
  teacherScore: number | null
  teacherNote?: string | null
  status: 'draft' | 'published'
  isTeacherApproved: boolean
  durationSec: number | null
  wcpm: number | null
  hasTranscript: boolean
  transcriptSource?: string | null
  audioAnalyzed: boolean
  subScores?: {
    wordAccuracy?: number | null
    letterAccuracy?: number | null
    fluencyScore?: number | null
    maddScore?: number | null
    tashkeelScore?: number | null
  } | null
  errorStats?: {
    correct?: number
    substituted?: number
    missing?: number
    added?: number
    repeated?: number
    phoneticConfusions?: number
    maddErrors?: number
    hesitations?: number
    lowAcousticClarity?: number
    totalWords?: number
  } | null
  ops?: Array<{
    type: 'correct' | 'substituted' | 'missing' | 'added'
    ref?: string
    heard?: string
    repeated?: boolean
    confusedPair?: { expected: string; observed: string; group: string } | null
    errorCategory?: string
  }> | null
  phoneticConfusions?: Array<{
    word?: string
    heard?: string
    expected?: string
    observed?: string
    group?: string
    tip?: string
  }> | null
  maddIssues?: Array<{
    word?: string
    letter?: string
    note?: string
    tip?: string
  }> | null
  notes?: string[]
  tip?: string
  remedialExercises?: Array<{
    title?: string
    instruction?: string
    items?: string[]
  }> | null
  previousReportId?: string | null
  previousScore?: number | null
  deltaScore?: number | null
  reviewedAt?: string | null
  at: string
  createdAt: string
}

export interface PdfHistoryPoint {
  id: string
  reportNumber: string
  title: string
  score: number | null
  mode: string
  at: string
}

const A4_W = 595.28
const A4_H = 841.89
const PAD_X = 28
const CONTENT_W = A4_W - PAD_X * 2 // 539.28 pt
const AR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/
const AR_GLYPH_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/
const LTR_CORE_REGEX = /[A-Za-z0-9%+\-./]/
const ARABIC_FEATURES = ['arab', 'liga', 'rlig'] as unknown as PDFKit.Mixins.OpenTypeFeatures[]

function resolveFontPaths() {
  const base = path.join(process.cwd(), 'server', 'assets', 'fonts')
  const candidates = {
    ar: path.join(base, 'NotoSansArabic-Regular.ttf'),
    arBold: path.join(base, 'NotoSansArabic-Bold.ttf'),
    lat: path.join(base, 'DejaVuSans.ttf'),
    latBold: path.join(base, 'DejaVuSans-Bold.ttf'),
  }
  const sysFallback = {
    ar: '/usr/share/fonts/truetype/noto/NotoSansArabic-Regular.ttf',
    arBold: '/usr/share/fonts/truetype/noto/NotoSansArabic-Bold.ttf',
    lat: '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    latBold: '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  }
  return {
    ar: fs.existsSync(candidates.ar) ? candidates.ar : sysFallback.ar,
    arBold: fs.existsSync(candidates.arBold) ? candidates.arBold : sysFallback.arBold,
    lat: fs.existsSync(candidates.lat) ? candidates.lat : sysFallback.lat,
    latBold: fs.existsSync(candidates.latBold) ? candidates.latBold : sysFallback.latBold,
  }
}

function cleanStr(v: unknown, maxLen = 400): string {
  return String(v ?? '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

function formatArabicDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso || '')
  try {
    const datePart = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      timeZone: 'Asia/Riyadh',
    }).format(d)
    const timePart = new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Riyadh',
    }).format(d)
    return `${datePart} • ${timePart}`
  } catch {
    return iso.slice(0, 16).replace('T', ' ')
  }
}

function isPureArabicRun(s: string): boolean {
  // NotoSansArabic covers Arabic letters & Arabic punctuation (، ؛ ؟); route ASCII punctuation/symbols to DejaVuSans
  return /^[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF،؛؟ـ\u064B-\u065F\u0670]+$/.test(s)
}

function splitScriptTokens(text: string): Array<{ text: string; isAr: boolean; isLtr: boolean }> {
  // Split preserving whitespace, separating Arabic runs, LTR alphanumeric runs, and ASCII/symbol characters cleanly
  const rawParts = String(text || '').split(/(\s+)/).filter(Boolean)
  const out: Array<{ text: string; isAr: boolean; isLtr: boolean }> = []
  for (const part of rawParts) {
    if (/^\s+$/.test(part)) {
      out.push({ text: ' ', isAr: false, isLtr: false })
      continue
    }
    let buf = ''
    let bufKind: 'ar' | 'lat' | 'sym' | null = null
    const flush = () => {
      if (!buf) return
      out.push({
        text: buf,
        isAr: bufKind === 'ar',
        isLtr: bufKind === 'lat',
      })
      buf = ''
      bufKind = null
    }
    for (let ci = 0; ci < part.length; ci += 1) {
      const ch = part[ci]
      const prevCh = ci > 0 ? part[ci - 1] : ''
      const nextCh = ci + 1 < part.length ? part[ci + 1] : ''
      const isDigitColon = ch === ':' && /\d/.test(prevCh) && /\d/.test(nextCh)
      const kind: 'ar' | 'lat' | 'sym' = AR_GLYPH_REGEX.test(ch) || '،؛؟ـ'.includes(ch)
        ? 'ar'
        : LTR_CORE_REGEX.test(ch) || isDigitColon
          ? 'lat'
          : 'sym'
      if (kind === 'sym') {
        flush()
        out.push({ text: ch, isAr: false, isLtr: false })
      } else if (bufKind === null || bufKind === kind) {
        buf += ch
        bufKind = kind
      } else {
        flush()
        buf = ch
        bufKind = kind
      }
    }
    flush()
  }
  return out
}

function measureToken(doc: PDFKit.PDFDocument, tok: { text: string; isAr: boolean }, fontSize: number, bold: boolean): number {
  if (tok.text === ' ') {
    doc.font(bold ? 'lat-b' : 'lat').fontSize(fontSize)
    return doc.widthOfString(' ')
  }
  const useArFont = tok.isAr && isPureArabicRun(tok.text)
  doc.font(useArFont ? (bold ? 'ar-b' : 'ar') : (bold ? 'lat-b' : 'lat')).fontSize(fontSize)
  return doc.widthOfString(tok.text)
}

function drawRtlLine(
  doc: PDFKit.PDFDocument,
  tokens: Array<{ text: string; isAr: boolean; isLtr: boolean; w: number }>,
  xRight: number,
  y: number,
  fontSize: number,
  bold: boolean,
  color: string,
  align: 'right' | 'center' | 'left' = 'right',
  boxWidth = 0,
) {
  const trimmed = [...tokens]
  while (trimmed.length && trimmed[0].text === ' ') trimmed.shift()
  while (trimmed.length && trimmed[trimmed.length - 1].text === ' ') trimmed.pop()
  if (trimmed.length === 0) return

  const totalW = trimmed.reduce((s, t) => s + t.w, 0)
  let cursorRight = xRight
  if (align === 'center' && boxWidth > 0) {
    cursorRight = xRight - Math.max(0, (boxWidth - totalW) / 2)
  } else if (align === 'left' && boxWidth > 0) {
    cursorRight = xRight - Math.max(0, boxWidth - totalW)
  }

  // Group into RTL vs LTR directional segments
  // Only split into LTR when surrounded by genuine LTR tokens (letters/numbers); standalone punctuation stays RTL
  const segments: Array<{ dir: 'rtl' | 'ltr'; items: typeof trimmed }> = []
  let curSeg: { dir: 'rtl' | 'ltr'; items: typeof trimmed } | null = null
  for (let i = 0; i < trimmed.length; i += 1) {
    const it = trimmed[i]
    const dir: 'rtl' | 'ltr' | 'neutral' = it.text === ' '
      ? 'neutral'
      : it.isLtr && !it.isAr
        ? 'ltr'
        : 'rtl'

    if (dir === 'neutral') {
      const next = trimmed[i + 1]
      const nextIsLtr = next ? (next.isLtr && !next.isAr) : false
      if (curSeg && curSeg.dir === 'ltr' && nextIsLtr) {
        curSeg.items.push(it)
      } else {
        if (!curSeg || curSeg.dir !== 'rtl') {
          if (curSeg) segments.push(curSeg)
          curSeg = { dir: 'rtl', items: [it] }
        } else {
          curSeg.items.push(it)
        }
      }
      continue
    }

    if (!curSeg) {
      curSeg = { dir, items: [it] }
    } else if (curSeg.dir === dir) {
      curSeg.items.push(it)
    } else {
      segments.push(curSeg)
      curSeg = { dir, items: [it] }
    }
  }
  if (curSeg) segments.push(curSeg)

  const mirrorRtlChar = (txt: string): string => {
    if (txt === '(') return ')'
    if (txt === ')') return '('
    if (txt === '[') return ']'
    if (txt === ']') return '['
    return txt
  }

  doc.fillColor(color)
  for (const seg of segments) {
    if (seg.dir === 'rtl') {
      for (const it of seg.items) {
        cursorRight -= it.w
        if (it.text === ' ') continue
        const useArFont = it.isAr && isPureArabicRun(it.text)
        const fontName = useArFont ? (bold ? 'ar-b' : 'ar') : (bold ? 'lat-b' : 'lat')
        const yAdj = useArFont ? y : y + fontSize * 0.14
        const glyphText = useArFont ? it.text : mirrorRtlChar(it.text)
        doc.font(fontName).fontSize(fontSize).text(glyphText, cursorRight, yAdj, {
          lineBreak: false,
          features: useArFont ? ARABIC_FEATURES : undefined,
        })
      }
    } else {
      const segW = seg.items.reduce((s, i) => s + i.w, 0)
      cursorRight -= segW
      let lx = cursorRight
      for (const it of seg.items) {
        if (it.text !== ' ') {
          const useArFont = it.isAr && isPureArabicRun(it.text)
          const fontName = useArFont ? (bold ? 'ar-b' : 'ar') : (bold ? 'lat-b' : 'lat')
          const yAdj = useArFont ? y : y + fontSize * 0.14
          doc.font(fontName).fontSize(fontSize).text(it.text, lx, yAdj, {
            lineBreak: false,
            features: useArFont ? ARABIC_FEATURES : undefined,
          })
        }
        lx += it.w
      }
    }
  }
}

function drawRtlParagraph(
  doc: PDFKit.PDFDocument,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  opts: {
    fontSize?: number
    bold?: boolean
    color?: string
    lineHeight?: number
    maxLines?: number
    align?: 'right' | 'center' | 'left'
  } = {},
): number {
  const {
    fontSize = 9.5,
    bold = false,
    color = '#1E293B',
    lineHeight = fontSize * 1.48,
    maxLines = 4,
    align = 'right',
  } = opts
  const cleaned = cleanStr(text, 1200)
  if (!cleaned) return y

  const rawTokens = splitScriptTokens(cleaned)
  const measured = rawTokens.map((t) => ({
    ...t,
    w: measureToken(doc, t, fontSize, bold),
  }))

  const lines: Array<typeof measured> = []
  let cur: typeof measured = []
  let curW = 0
  for (const m of measured) {
    if (cur.length === 0 && m.text === ' ') continue
    if (curW + m.w > maxWidth && cur.length > 0 && m.text !== ' ') {
      lines.push(cur)
      if (lines.length >= maxLines) {
        const last = lines[lines.length - 1]
        last.push({ text: '…', isAr: false, isLtr: false, w: measureToken(doc, { text: '…', isAr: false }, fontSize, bold) })
        cur = []
        break
      }
      cur = []
      curW = 0
    }
    cur.push(m)
    curW += m.w
  }
  if (cur.length > 0 && lines.length < maxLines) {
    lines.push(cur)
  }

  let cy = y
  const xRight = x + maxWidth
  for (const line of lines) {
    drawRtlLine(doc, line, xRight, cy, fontSize, bold, color, align, maxWidth)
    cy += lineHeight
  }
  return cy
}

function drawLogoMark(doc: PDFKit.PDFDocument, x: number, y: number, size: number) {
  doc.save()
  doc.roundedRect(x, y, size, size, 8).fill('#4F46E5')
  // Stylized open book / acoustic wave emblem in crisp white & teal
  const cx = x + size / 2
  const cy = y + size / 2 + 1
  doc.lineWidth(1.6).strokeColor('#FFFFFF')
  doc.moveTo(cx, cy - size * 0.22).lineTo(cx, cy + size * 0.25).stroke()
  doc.moveTo(cx, cy - size * 0.2)
    .bezierCurveTo(cx - size * 0.14, cy - size * 0.27, cx - size * 0.26, cy - size * 0.2, cx - size * 0.3, cy - size * 0.14)
    .lineTo(cx - size * 0.3, cy + size * 0.18)
    .bezierCurveTo(cx - size * 0.22, cy + size * 0.14, cx - size * 0.1, cy + size * 0.18, cx, cy + size * 0.24)
    .stroke()
  doc.moveTo(cx, cy - size * 0.2)
    .bezierCurveTo(cx + size * 0.14, cy - size * 0.27, cx + size * 0.26, cy - size * 0.2, cx + size * 0.3, cy - size * 0.14)
    .lineTo(cx + size * 0.3, cy + size * 0.18)
    .bezierCurveTo(cx + size * 0.22, cy + size * 0.14, cx + size * 0.1, cy + size * 0.18, cx, cy + size * 0.24)
    .stroke()
  doc.circle(cx + size * 0.32, y + size * 0.22, 3.2).fill('#2DD4BF')
  doc.restore()
}

function drawScoreRing(doc: PDFKit.PDFDocument, cx: number, cy: number, radius: number, score: number | null) {
  doc.save()
  doc.lineWidth(7).strokeColor('#E2E8F0')
  doc.circle(cx, cy, radius).stroke()

  if (score !== null && Number.isFinite(score)) {
    const clamped = Math.max(0, Math.min(100, score))
    const color = clamped >= 85 ? '#059669' : clamped >= 65 ? '#0D9488' : '#D97706'
    const steps = Math.max(2, Math.round((clamped / 100) * 60))
    const startAngle = -Math.PI / 2
    const endAngle = startAngle + (clamped / 100) * Math.PI * 2
    doc.lineWidth(7).lineCap('round').strokeColor(color)
    for (let i = 0; i < steps; i += 1) {
      const a0 = startAngle + ((endAngle - startAngle) * i) / steps
      const a1 = startAngle + ((endAngle - startAngle) * (i + 1)) / steps
      doc.moveTo(cx + radius * Math.cos(a0), cy + radius * Math.sin(a0))
        .lineTo(cx + radius * Math.cos(a1), cy + radius * Math.sin(a1))
        .stroke()
    }
    const label = `${Math.round(clamped)}%`
    doc.font('lat-b').fontSize(17).fillColor('#0F172A')
    const w = doc.widthOfString(label)
    doc.text(label, cx - w / 2, cy - 10, { lineBreak: false })
  } else {
    doc.font('lat-b').fontSize(16).fillColor('#64748B')
    const w = doc.widthOfString('—')
    doc.text('—', cx - w / 2, cy - 10, { lineBreak: false })
  }
  doc.restore()
}

function drawMetricBar(
  doc: PDFKit.PDFDocument,
  x: number,
  y: number,
  width: number,
  label: string,
  valueText: string,
  pct: number | null,
  barColor: string,
) {
  // Label on right, value on left, bar underneath
  drawRtlParagraph(doc, label, x + 70, y, width - 70, { fontSize: 8.5, bold: true, color: '#334155', maxLines: 1, align: 'right' })
  drawRtlParagraph(doc, valueText, x, y, 72, { fontSize: 8.5, bold: true, color: '#0F172A', maxLines: 1, align: 'left' })
  const barY = y + 14
  doc.save()
  doc.roundedRect(x, barY, width, 5.5, 2.75).fill('#E2E8F0')
  if (pct !== null && Number.isFinite(pct) && pct > 0) {
    const fillW = Math.max(6, Math.min(width, (Math.max(0, Math.min(100, pct)) / 100) * width))
    doc.roundedRect(x + width - fillW, barY, fillW, 5.5, 2.75).fill(barColor)
  }
  doc.restore()
}

function renderColoredWordComparison(
  doc: PDFKit.PDFDocument,
  ops: PdfReportRecord['ops'],
  targetText: string,
  x: number,
  y: number,
  maxWidth: number,
  maxHeight: number,
) {
  const safeOps: NonNullable<PdfReportRecord['ops']> = Array.isArray(ops) && ops.length > 0
    ? ops.filter((op) => op.type !== 'added' && (op.ref || op.heard))
    : cleanStr(targetText, 1200)
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => ({ type: 'correct' as const, ref: w, heard: undefined }))

  const wordCount = safeOps.length
  const fontSize = wordCount > 36 ? 8.3 : wordCount > 24 ? 9 : 9.8
  const chipPadX = 5
  const chipH = fontSize + 6
  const gapX = 4.5
  const gapY = 4.5

  let cursorRight = x + maxWidth
  let cy = y
  let drawn = 0

  for (const op of safeOps) {
    const word = cleanStr(op.ref || op.heard || '', 60)
    if (!word) continue
    const hasAr = AR_REGEX.test(word)
    doc.font(hasAr ? 'ar' : 'lat').fontSize(fontSize)
    const textW = doc.widthOfString(word)
    const chipW = Math.min(maxWidth, textW + chipPadX * 2)

    if (cursorRight - chipW < x) {
      cy += chipH + gapY
      cursorRight = x + maxWidth
      if (cy + chipH > y + maxHeight) {
        const remaining = wordCount - drawn
        if (remaining > 0) {
          drawRtlParagraph(doc, `... (+${remaining} كلمة)`, x, cy - chipH - gapY + chipH + 1, maxWidth, {
            fontSize: 7.8,
            color: '#64748B',
            maxLines: 1,
            align: 'left',
          })
        }
        break
      }
    }

    const chipX = cursorRight - chipW
    const isCorrect = op.type === 'correct'
    const isMissing = op.type === 'missing'
    const bg = isCorrect ? '#ECFDF5' : isMissing ? '#FEF3C7' : '#FEF2F2'
    const border = isCorrect ? '#A7F3D0' : isMissing ? '#FDE68A' : '#FECACA'
    const textColor = isCorrect ? '#065F46' : isMissing ? '#92400E' : '#991B1B'

    doc.save()
    doc.roundedRect(chipX, cy, chipW, chipH, 4).fillAndStroke(bg, border)
    doc.fillColor(textColor)
      .font(hasAr ? 'ar' : 'lat')
      .fontSize(fontSize)
      .text(word, chipX + chipPadX, hasAr ? cy + 1.5 : cy + 3, {
        lineBreak: false,
        features: hasAr ? ARABIC_FEATURES : undefined,
      })
    doc.restore()

    cursorRight = chipX - gapX
    drawn += 1
  }
}

export async function generateReadingReportPdf(
  report: PdfReportRecord,
  history: PdfHistoryPoint[] = [],
): Promise<Buffer> {
  const fonts = resolveFontPaths()
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    info: {
      Title: `تقرير فهيم - ${report.studentName} - ${report.reportNumber}`,
      Author: 'FAHEEM AI 2.0',
      Subject: `تقييم القراءة الجهرية - ${report.title}`,
      Keywords: 'FAHEEM AI, Arabic Reading Assessment, Report',
    },
  })

  const chunks: Buffer[] = []
  doc.on('data', (chunk: Buffer) => chunks.push(chunk))
  const finished = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })

  doc.registerFont('ar', fonts.ar)
  doc.registerFont('ar-b', fonts.arBold)
  doc.registerFont('lat', fonts.lat)
  doc.registerFont('lat-b', fonts.latBold)

  // Page top accent strip
  doc.rect(0, 0, A4_W, 5).fill('#4F46E5')

  // 1. HEADER SECTION (y: 16 .. 86)
  const hdrY = 16
  const hdrH = 70
  doc.roundedRect(PAD_X, hdrY, CONTENT_W, hdrH, 10).fillAndStroke('#F8FAFF', '#E0E7FF')
  drawLogoMark(doc, A4_W - PAD_X - 48, hdrY + 13, 40)

  drawRtlParagraph(doc, 'تقرير تقييم مهارات القراءة الجهرية', PAD_X + 195, hdrY + 12, CONTENT_W - 252, {
    fontSize: 13.5,
    bold: true,
    color: '#1E1B4B',
    maxLines: 1,
    align: 'right',
  })
  drawRtlParagraph(doc, 'منصة فهيم FAHEEM AI — التقييم الأكاديمي المعتمد', PAD_X + 195, hdrY + 34, CONTENT_W - 252, {
    fontSize: 8.6,
    bold: false,
    color: '#4338CA',
    maxLines: 1,
    align: 'right',
  })

  // Report Number & Date on Left of Header
  drawRtlParagraph(doc, `رقم التقرير: ${report.reportNumber}`, PAD_X + 12, hdrY + 10, 180, {
    fontSize: 8.4,
    bold: true,
    color: '#334155',
    maxLines: 1,
    align: 'left',
  })
  drawRtlParagraph(doc, `التاريخ: ${formatArabicDateTime(report.at || report.createdAt)}`, PAD_X + 12, hdrY + 26, 180, {
    fontSize: 8,
    color: '#64748B',
    maxLines: 1,
    align: 'left',
  })

  // Approval Badge pill in header left
  const approved = Boolean(report.isTeacherApproved || report.status === 'published')
  const badgeBg = approved ? '#DCFCE7' : '#FEF3C7'
  const badgeBorder = approved ? '#86EFAC' : '#FCD34D'
  const badgeColor = approved ? '#166534' : '#92400E'
  const badgeText = approved ? 'معتمد من المعلم' : 'تقييم آلي أولي'
  doc.roundedRect(PAD_X + 12, hdrY + 44, 128, 18, 9).fillAndStroke(badgeBg, badgeBorder)
  drawRtlParagraph(doc, badgeText, PAD_X + 12, hdrY + 46.5, 128, {
    fontSize: 8,
    bold: true,
    color: badgeColor,
    maxLines: 1,
    align: 'center',
  })

  // 2. HORIZONTAL STUDENT INFO STRIP (y: 94 .. 142)
  const infoY = 94
  const infoH = 48
  doc.roundedRect(PAD_X, infoY, CONTENT_W, infoH, 8).fillAndStroke('#FFFFFF', '#E2E8F0')
  const infoCols = [
    { label: 'اسم الطالب', value: cleanStr(report.studentName || 'طالب', 36) },
    { label: 'الصف الدراسي', value: cleanStr(report.grade || 'غير محدد', 26) },
    { label: 'النص القرائي', value: cleanStr(report.title || 'نص', 46) },
    { label: 'مستوى الصعوبة', value: cleanStr(report.levelName || 'سهل', 16) },
    { label: 'نوع التدريب', value: report.mode === 'practice' ? 'تدريب ذاتي' : 'واجب مدرسي' },
  ]
  const colW = CONTENT_W / infoCols.length
  for (let i = 0; i < infoCols.length; i += 1) {
    // RTL order: index 0 on the far right
    const cellX = A4_W - PAD_X - (i + 1) * colW
    if (i > 0) {
      doc.moveTo(cellX + colW, infoY + 8).lineTo(cellX + colW, infoY + infoH - 8).lineWidth(0.75).strokeColor('#E2E8F0').stroke()
    }
    drawRtlParagraph(doc, infoCols[i].label, cellX + 5, infoY + 5, colW - 10, {
      fontSize: 7.3,
      color: '#64748B',
      maxLines: 1,
      align: 'center',
    })
    drawRtlParagraph(doc, infoCols[i].value, cellX + 5, infoY + 18, colW - 10, {
      fontSize: 8.1,
      bold: true,
      color: '#0F172A',
      lineHeight: 10.5,
      maxLines: 2,
      align: 'center',
    })
  }

  // 3. PERFORMANCE SUMMARY SIDE-BY-SIDE KPIs (y: 148 .. 258)
  const kpiY = 148
  const kpiH = 110
  const ringCardW = 148
  const barsCardW = CONTENT_W - ringCardW - 10 // 381.28
  const ringCardX = A4_W - PAD_X - ringCardW
  const barsCardX = PAD_X

  doc.roundedRect(ringCardX, kpiY, ringCardW, kpiH, 9).fillAndStroke('#FFFFFF', '#E2E8F0')
  drawRtlParagraph(doc, 'الدرجة الكلية', ringCardX + 8, kpiY + 7, ringCardW - 16, {
    fontSize: 8.8,
    bold: true,
    color: '#334155',
    maxLines: 1,
    align: 'center',
  })
  drawScoreRing(doc, ringCardX + ringCardW / 2, kpiY + 55, 29, report.score)
  const ringCaption =
    approved && report.autoScore !== null && report.teacherScore !== null && report.autoScore !== report.teacherScore
      ? `الآلي: ${report.autoScore}% | المعلم: ${report.teacherScore}%`
      : approved
        ? 'درجة معتمدة من المعلم'
        : 'تقييم آلي أولي'
  drawRtlParagraph(doc, ringCaption, ringCardX + 6, kpiY + 90, ringCardW - 12, {
    fontSize: 7.4,
    bold: true,
    color: approved ? '#047857' : '#B45309',
    maxLines: 1,
    align: 'center',
  })

  doc.roundedRect(barsCardX, kpiY, barsCardW, kpiH, 9).fillAndStroke('#FFFFFF', '#E2E8F0')
  const sub = report.subScores || {}
  const stats = report.errorStats || {}
  const wordAcc = typeof sub.wordAccuracy === 'number' ? sub.wordAccuracy : null
  const letterAcc = typeof sub.letterAccuracy === 'number' ? sub.letterAccuracy : null
  const fluencyPct = typeof sub.fluencyScore === 'number' ? sub.fluencyScore : null
  const wcpmLabel = report.wcpm !== null && report.wcpm !== undefined ? `${report.wcpm} كلمة/د` : '—'

  drawMetricBar(
    doc,
    barsCardX + 12,
    kpiY + 10,
    barsCardW - 24,
    'دقة قراءة الكلمات',
    wordAcc !== null ? `${wordAcc}%` : '—',
    wordAcc,
    '#4F46E5',
  )
  drawMetricBar(
    doc,
    barsCardX + 12,
    kpiY + 34,
    barsCardW - 24,
    'وضوح الحروف والمخارج',
    letterAcc !== null ? `${letterAcc}%` : '—',
    letterAcc,
    '#0D9488',
  )
  drawMetricBar(
    doc,
    barsCardX + 12,
    kpiY + 58,
    barsCardW - 24,
    'الطلاقة وسرعة القراءة (WCPM)',
    wcpmLabel,
    fluencyPct ?? (report.wcpm !== null ? Math.min(100, Math.round((report.wcpm / 120) * 100)) : null),
    '#059669',
  )

  const totalWords = Number(stats.totalWords || (Array.isArray(report.ops) ? report.ops.filter((o) => o.type !== 'added').length : 0) || 0)
  const correctWords = Number(stats.correct ?? (Array.isArray(report.ops) ? report.ops.filter((o) => o.type === 'correct').length : 0))
  const nonRepAdded = Math.max(0, Number(stats.added || 0) - Number(stats.repeated || 0))
  const errorWords = Number(stats.substituted || 0) + Number(stats.missing || 0) + nonRepAdded
  const deltaStr =
    report.deltaScore === null || report.deltaScore === undefined
      ? 'أول محاولة'
      : report.deltaScore > 0
        ? `+${report.deltaScore}%`
        : report.deltaScore < 0
          ? `${report.deltaScore}%`
          : '0%'

  doc.moveTo(barsCardX + 12, kpiY + 83).lineTo(barsCardX + barsCardW - 12, kpiY + 83).lineWidth(0.6).strokeColor('#E2E8F0').stroke()
  drawRtlParagraph(
    doc,
    `صحيحة: ${correctWords}  |  أخطاء: ${errorWords}  |  الإجمالي: ${totalWords || '—'}  |  الفرق عن السابق: ${deltaStr}`,
    barsCardX + 12,
    kpiY + 89,
    barsCardW - 24,
    { fontSize: 8.1, bold: true, color: '#334155', maxLines: 1, align: 'center' },
  )

  // 4. TWO-COLUMN ANALYSIS: ERRORS (RIGHT) & RECOMMENDATIONS (LEFT) (y: 266 .. 454)
  const midY = 266
  const midH = 188
  const rightColW = 264
  const leftColW = CONTENT_W - rightColW - 10 // 265.28
  const rightColX = A4_W - PAD_X - rightColW
  const leftColX = PAD_X

  // Right Box: Reading Errors Breakdown
  doc.roundedRect(rightColX, midY, rightColW, midH, 9).fillAndStroke('#FFFFFF', '#E2E8F0')
  drawRtlParagraph(doc, 'تحليل الأخطاء القرائية المرصودة', rightColX + 10, midY + 8, rightColW - 20, {
    fontSize: 9.8,
    bold: true,
    color: '#1E1B4B',
    maxLines: 1,
  })
  doc.moveTo(rightColX + 10, midY + 26).lineTo(rightColX + rightColW - 10, midY + 26).lineWidth(0.6).strokeColor('#E2E8F0').stroke()

  const ops = Array.isArray(report.ops) ? report.ops : []
  const missingWords = ops.filter((o) => o.type === 'missing' && o.ref).map((o) => String(o.ref))
  const subOps = ops.filter((o) => o.type === 'substituted')
  const addedWords = ops.filter((o) => o.type === 'added' && !o.repeated && o.heard).map((o) => String(o.heard))
  const repWords = ops.filter((o) => o.type === 'added' && o.repeated && o.heard).map((o) => String(o.heard))

  const missingCnt = Number(stats.missing ?? missingWords.length)
  const subCnt = Number(stats.substituted ?? subOps.length)
  const addCnt = Math.max(0, Number(stats.added ?? addedWords.length + repWords.length) - Number(stats.repeated ?? repWords.length))
  const repCnt = Number(stats.repeated ?? repWords.length)

  const errItems = [
    {
      title: `الحذف (${missingCnt})`,
      detail: missingWords.length ? missingWords.slice(0, 4).join('، ') : 'لا يوجد حذف مسجل',
      bg: missingCnt > 0 ? '#FFFBEB' : '#F8FAFC',
      fg: missingCnt > 0 ? '#92400E' : '#475569',
    },
    {
      title: `الاستبدال (${subCnt})`,
      detail: subOps.length ? subOps.slice(0, 2).map((o) => `${o.ref || ''} ← ${o.heard || ''}`).join(' | ') : 'لا يوجد استبدال مسجل',
      bg: subCnt > 0 ? '#FEF2F2' : '#F8FAFC',
      fg: subCnt > 0 ? '#991B1B' : '#475569',
    },
    {
      title: `الإضافة (${addCnt})`,
      detail: addedWords.length ? addedWords.slice(0, 4).join('، ') : 'لا توجد كلمات مضافة',
      bg: addCnt > 0 ? '#EFF6FF' : '#F8FAFC',
      fg: addCnt > 0 ? '#1E40AF' : '#475569',
    },
    {
      title: `التكرار (${repCnt})`,
      detail: repWords.length ? Array.from(new Set(repWords)).slice(0, 4).join('، ') : 'لا يوجد تكرار',
      bg: repCnt > 0 ? '#F5F3FF' : '#F8FAFC',
      fg: repCnt > 0 ? '#5B21B6' : '#475569',
    },
  ]

  let errY = midY + 32
  for (const item of errItems) {
    doc.roundedRect(rightColX + 10, errY, rightColW - 20, 29, 5).fill(item.bg)
    drawRtlParagraph(doc, `${item.title}: ${item.detail}`, rightColX + 16, errY + 4, rightColW - 32, {
      fontSize: 8.1,
      bold: false,
      color: item.fg,
      lineHeight: 11,
      maxLines: 2,
    })
    errY += 32
  }
  const phonCount = Array.isArray(report.phoneticConfusions) ? report.phoneticConfusions.length : Number(stats.phoneticConfusions || 0)
  const maddCount = Array.isArray(report.maddIssues) ? report.maddIssues.length : Number(stats.maddErrors || 0)
  const extraErrLine =
    phonCount > 0
      ? `التباس مخارج (${phonCount}): ${report.phoneticConfusions?.slice(0, 2).map((c) => `${c.expected || ''} / ${c.observed || ''}`).join('، ')}`
      : maddCount > 0
        ? `ملاحظات المد (${maddCount}): مراجعة إطالة حروف المد الطبيعي`
        : Number(stats.lowAcousticClarity || 0) > 0
          ? `كلمات منخفضة الوضوح الصوتي: ${stats.lowAcousticClarity}`
          : 'دقة مخارج الحروف: ضمن النطاق الجيد'
  drawRtlParagraph(doc, extraErrLine, rightColX + 12, midY + 164, rightColW - 24, {
    fontSize: 7.9,
    bold: true,
    color: '#334155',
    maxLines: 1,
  })

  // Left Box: Educational Recommendations & Teacher Note
  doc.roundedRect(leftColX, midY, leftColW, midH, 9).fillAndStroke('#FFFFFF', '#E2E8F0')
  drawRtlParagraph(doc, 'التوصيات التربوية وخطة التحسين', leftColX + 10, midY + 8, leftColW - 20, {
    fontSize: 9.8,
    bold: true,
    color: '#0F766E',
    maxLines: 1,
  })
  doc.moveTo(leftColX + 10, midY + 26).lineTo(leftColX + leftColW - 10, midY + 26).lineWidth(0.6).strokeColor('#E2E8F0').stroke()

  let recY = midY + 32
  const strengthText =
    wordAcc !== null && wordAcc >= 85
      ? 'نقطة قوة: تميز في مطابقة كلمات النص واستقرار القراءة.'
      : correctWords > 0
        ? `نقطة قوة: نطق ${correctWords} كلمة من النص بصورة صحيحة.`
        : 'بداية جيدة: مواصلة التدريب المتدرج تعزز الثقة في القراءة.'
  recY = drawRtlParagraph(doc, strengthText, leftColX + 12, recY, leftColW - 24, {
    fontSize: 8.1,
    bold: true,
    color: '#065F46',
    lineHeight: 11.5,
    maxLines: 2,
  })
  recY += 3

  const focusTip = cleanStr(report.tip || (Array.isArray(report.notes) && report.notes[0]) || 'التركيز على وضوح الحروف والتشكيل.', 180)
  recY = drawRtlParagraph(doc, `مجال التحسين: ${focusTip}`, leftColX + 12, recY, leftColW - 24, {
    fontSize: 8.1,
    color: '#334155',
    lineHeight: 11.5,
    maxLines: 2,
  })
  recY += 4

  const exercises = Array.isArray(report.remedialExercises) ? report.remedialExercises.slice(0, 2) : []
  for (const ex of exercises) {
    if (recY > midY + 135) break
    const exLine = `• ${cleanStr(ex.title || 'تمرين علاجي', 55)}: ${cleanStr(ex.items?.[0] || ex.instruction || '', 85)}`
    recY = drawRtlParagraph(doc, exLine, leftColX + 12, recY, leftColW - 24, {
      fontSize: 7.8,
      color: '#475569',
      lineHeight: 10.8,
      maxLines: 2,
    })
    recY += 2
  }

  if (report.teacherNote) {
    doc.roundedRect(leftColX + 10, midY + 146, leftColW - 20, 34, 6).fillAndStroke('#F0FDFA', '#99F6E4')
    drawRtlParagraph(doc, `ملاحظة المعلم: ${cleanStr(report.teacherNote, 130)}`, leftColX + 16, midY + 151, leftColW - 32, {
      fontSize: 7.9,
      bold: true,
      color: '#115E59',
      lineHeight: 11,
      maxLines: 2,
    })
  }

  // 5. WORD-BY-WORD TEXT COMPARISON (y: 462 .. 680)
  const cmpY = 462
  const cmpH = 218
  doc.roundedRect(PAD_X, cmpY, CONTENT_W, cmpH, 9).fillAndStroke('#FFFFFF', '#E2E8F0')
  drawRtlParagraph(doc, 'مقارنة النص الأصلي بالنطق الفعلي (تفريغ القراءة)', PAD_X + 12, cmpY + 8, CONTENT_W - 24, {
    fontSize: 9.8,
    bold: true,
    color: '#1E1B4B',
    maxLines: 1,
  })
  drawRtlParagraph(doc, 'أخضر: كلمة صحيحة   |   أحمر: استبدال   |   أصفر: كلمة ساقطة', PAD_X + 12, cmpY + 9, 250, {
    fontSize: 7.5,
    color: '#64748B',
    maxLines: 1,
    align: 'left',
  })
  doc.moveTo(PAD_X + 12, cmpY + 26).lineTo(A4_W - PAD_X - 12, cmpY + 26).lineWidth(0.6).strokeColor('#E2E8F0').stroke()

  drawRtlParagraph(doc, 'النص الأصلي المقروء:', PAD_X + 14, cmpY + 31, CONTENT_W - 28, {
    fontSize: 8.2,
    bold: true,
    color: '#475569',
    maxLines: 1,
  })
  renderColoredWordComparison(doc, report.ops, report.target, PAD_X + 14, cmpY + 47, CONTENT_W - 28, 92)

  doc.moveTo(PAD_X + 14, cmpY + 145).lineTo(A4_W - PAD_X - 14, cmpY + 145).lineWidth(0.6).strokeColor('#E2E8F0').stroke()
  drawRtlParagraph(doc, 'النطق الفعلي المستخرج (ASR):', PAD_X + 14, cmpY + 150, CONTENT_W - 28, {
    fontSize: 8.2,
    bold: true,
    color: '#475569',
    maxLines: 1,
  })
  const transcriptShown = cleanStr(report.transcript || '', 480)
  drawRtlParagraph(
    doc,
    transcriptShown || 'لم يتوفر تفريغ نصي كافٍ من محرك الصوت؛ التسجيل الصوتي محفوظ في المنصة للمراجعة.',
    PAD_X + 14,
    cmpY + 166,
    CONTENT_W - 28,
    {
      fontSize: 8.9,
      color: transcriptShown ? '#0F172A' : '#64748B',
      lineHeight: 13.5,
      maxLines: 3,
    },
  )

  // 6. PERFORMANCE COMPARISON & TREND CHART (y: 688 .. 774)
  const trY = 688
  const trH = 86
  doc.roundedRect(PAD_X, trY, CONTENT_W, trH, 9).fillAndStroke('#F8FAFC', '#E2E8F0')
  drawRtlParagraph(doc, 'مقارنة الأداء مع المحاولات السابقة', PAD_X + 12, trY + 8, CONTENT_W - 24, {
    fontSize: 9.4,
    bold: true,
    color: '#1E1B4B',
    maxLines: 1,
  })

  const scoredHistory = history.filter((h) => h.score !== null && h.score !== undefined && Number.isFinite(Number(h.score))).slice(-6)
  if (scoredHistory.length >= 2) {
    // Draw horizontal bar comparison mini chart on the left side + summary narrative on right side
    const chartX = PAD_X + 14
    const chartY = trY + 28
    const chartW = 240
    const chartH = 48
    doc.roundedRect(chartX, chartY, chartW, chartH, 6).fillAndStroke('#FFFFFF', '#E2E8F0')

    const barGap = 8
    const slotW = (chartW - 20) / scoredHistory.length
    const barW = Math.min(24, slotW - barGap)
    scoredHistory.forEach((pt, idx) => {
      const val = Math.max(0, Math.min(100, Number(pt.score)))
      const isCurrent = pt.id === report.id
      const bx = chartX + 10 + idx * slotW + (slotW - barW) / 2
      const bh = Math.max(4, Math.round((val / 100) * 24))
      const by = chartY + 34 - bh
      doc.roundedRect(bx, by, barW, bh, 2.5).fill(isCurrent ? '#4F46E5' : '#94A3B8')
      doc.font('lat-b').fontSize(6.8).fillColor(isCurrent ? '#312E81' : '#475569')
      const lbl = `${Math.round(val)}`
      doc.text(lbl, bx + barW / 2 - doc.widthOfString(lbl) / 2, by - 9, { lineBreak: false })
      doc.font('lat').fontSize(6.4).fillColor('#64748B')
      const tag = isCurrent ? 'الآن' : `#${idx + 1}`
      if (tag === 'الآن') {
        doc.font('ar-b').fontSize(6.5).text(tag, bx + barW / 2 - doc.widthOfString(tag) / 2, chartY + 36, { lineBreak: false, features: ARABIC_FEATURES })
      } else {
        doc.text(tag, bx + barW / 2 - doc.widthOfString(tag) / 2, chartY + 37, { lineBreak: false })
      }
    })

    const prevTxt =
      report.previousScore !== null && report.previousScore !== undefined
        ? `النتيجة السابقة: ${report.previousScore}%  |  النتيجة الحالية: ${report.score ?? '—'}%`
        : `عدد المحاولات المقاسة: ${scoredHistory.length}`
    const trendAdvice =
      report.deltaScore !== null && report.deltaScore !== undefined
        ? report.deltaScore > 0
          ? `تحسن ملحوظ بمقدار +${report.deltaScore} نقطة مئوية مقارنة بالمحاولة السابقة.`
          : report.deltaScore < 0
            ? `انخفاض بمقدار ${Math.abs(report.deltaScore)} نقطة مئوية؛ يُنصح بمراجعة الكلمات المتأثرة أعلاه.`
            : 'مستوى مستقر مطابق لنتيجة المحاولة السابقة.'
        : 'مسار الأداء متاح عبر سجل التقارير الدائم.'

    drawRtlParagraph(doc, prevTxt, PAD_X + chartW + 24, trY + 32, CONTENT_W - chartW - 38, {
      fontSize: 8.6,
      bold: true,
      color: '#0F172A',
      maxLines: 1,
    })
    drawRtlParagraph(doc, trendAdvice, PAD_X + chartW + 24, trY + 49, CONTENT_W - chartW - 38, {
      fontSize: 8.2,
      color: '#334155',
      lineHeight: 11.5,
      maxLines: 2,
    })
  } else {
    drawRtlParagraph(
      doc,
      'هذا هو التقرير المرجعي الأول المسجل لهذا الطالب؛ ستُعرض رسوم مقارنة التقدم تلقائياً ابتداءً من المحاولة التالية.',
      PAD_X + 14,
      trY + 34,
      CONTENT_W - 28,
      { fontSize: 8.6, color: '#475569', lineHeight: 13, maxLines: 2 },
    )
  }

  // 7. FOOTER (y: 786 .. 826)
  const ftY = 788
  doc.moveTo(PAD_X, ftY).lineTo(A4_W - PAD_X, ftY).lineWidth(0.75).strokeColor('#CBD5E1').stroke()
  const notice = approved
    ? 'حالة الاعتماد: تقرير معتمد من المعلم ومسجل في قاعدة البيانات الدائمة.'
    : 'تنبيه أكاديمي: هذا تقييم آلي أولي لا يُعد اعتماداً نهائياً إلا بعد مراجعة المعلم.'
  drawRtlParagraph(doc, notice, PAD_X + 215, ftY + 8, CONTENT_W - 215, {
    fontSize: 7.6,
    bold: approved,
    color: approved ? '#047857' : '#92400E',
    maxLines: 1,
  })
  drawRtlParagraph(doc, `صفحة 1 من 1  |  ${report.reportNumber}`, PAD_X, ftY + 8, 210, {
    fontSize: 7.6,
    bold: true,
    color: '#475569',
    maxLines: 1,
    align: 'left',
  })
  const engFooter = 'FAHEEM AI 2.0 — Arabic Oral Reading Assessment Platform'
  doc.font('lat').fontSize(7.2).fillColor('#94A3B8')
  const engW = doc.widthOfString(engFooter)
  doc.text(engFooter, PAD_X + (CONTENT_W - engW) / 2, ftY + 24, { lineBreak: false })

  doc.end()
  return finished
}
