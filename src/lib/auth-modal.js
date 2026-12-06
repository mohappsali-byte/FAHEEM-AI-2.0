/**
 * Account summary & navigation modal for FAHEEM AI.
 * - Signed in: shows user summary and Sign out action.
 * - Signed out: routes Teachers to the Teacher Access Code screen (`#/teacher`)
 *   and Students to the Student Login screen (`#/login`).
 */

import { auth } from './auth'
import { resolveFaceLang, isRtlLang } from './_lang.js'

let activeClose = null

export function showAuthModal(options = {}) {
  if (activeClose) activeClose(null)

  const lang = resolveFaceLang()
  const rtl = isRtlLang(lang)
  const ar = lang === 'ar' || rtl
  const current = auth.getCurrentUser()
  const ownerMode = options?.context === 'owner'

  return new Promise((resolve) => {
    const overlay = document.createElement('div')
    overlay.dir = rtl ? 'rtl' : 'ltr'
    overlay.style.cssText =
      'position:fixed;inset:0;z-index:99990;display:flex;align-items:center;justify-content:center;' +
      'padding:16px;background:rgba(15,23,42,0.48);backdrop-filter:blur(6px);' +
      "font-family:'Tajawal','Cairo',system-ui,-apple-system,sans-serif;"

    const card = document.createElement('div')
    card.style.cssText =
      'width:100%;max-width:400px;background:#fff;border-radius:24px;border:1px solid #E4E9F7;' +
      'padding:24px;box-shadow:0 24px 60px rgba(23,37,84,0.22);position:relative;color:#172554;'

    const close = (result) => {
      activeClose = null
      overlay.remove()
      document.removeEventListener('keydown', onKey)
      resolve(result)
    }
    activeClose = close

    const onKey = (e) => {
      if (e.key === 'Escape') close(null)
    }
    document.addEventListener('keydown', onKey)
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(null)
    })

    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.textContent = '✕'
    closeBtn.setAttribute('aria-label', ar ? 'إغلاق' : 'Close')
    closeBtn.style.cssText =
      `position:absolute;top:14px;${rtl ? 'left' : 'right'}:14px;width:32px;height:32px;` +
      'border-radius:999px;border:none;background:#F1F5F9;color:#64748B;cursor:pointer;font-size:14px;'
    closeBtn.addEventListener('click', () => close(null))
    card.appendChild(closeBtn)

    const title = document.createElement('h2')
    title.style.cssText = 'margin:0 0 8px;font-size:20px;font-weight:800;color:#172554;'

    const body = document.createElement('p')
    body.style.cssText = 'margin:0 0 16px;font-size:13px;line-height:1.65;color:#64748B;'

    if (current && !ownerMode) {
      title.textContent = ar ? 'حسابي' : 'Your account'
      const roleLabel = current.kind === 'teacher' ? (ar ? 'معلم الفصل' : 'Teacher') : (ar ? 'طالب' : 'Student')
      const displayName = current.displayName || current.handle || ''
      body.textContent = ar
        ? `مسجّل الدخول باسم: ${displayName} (${roleLabel})`
        : `Signed in as ${displayName} (${roleLabel})`

      card.appendChild(title)
      card.appendChild(body)

      const actions = document.createElement('div')
      actions.style.cssText = 'display:flex;flex-direction:column;gap:10px;'

      const outBtn = document.createElement('button')
      outBtn.type = 'button'
      outBtn.textContent = ar ? 'تسجيل الخروج' : 'Sign out'
      outBtn.style.cssText =
        'width:100%;padding:12px 16px;border-radius:999px;border:none;background:#EF4444;' +
        'color:#fff;font-weight:700;font-size:14px;cursor:pointer;'
      outBtn.addEventListener('click', () => close({ signedOut: true }))
      actions.appendChild(outBtn)

      card.appendChild(actions)
    } else {
      title.textContent = ar ? 'دخول المعلم · فهيم' : 'Teacher Sign In'
      body.textContent = ar
        ? 'أدخل رمز دخول المعلم الخاص بك في بوابة المعلم.'
        : 'Sign in with your Teacher Access Code on the teacher gate.'

      card.appendChild(title)
      card.appendChild(body)

      const teacherBtn = document.createElement('button')
      teacherBtn.type = 'button'
      teacherBtn.textContent = ar ? 'دخول المعلم' : 'Teacher Sign In'
      teacherBtn.style.cssText =
        'width:100%;padding:12px 16px;border-radius:999px;border:none;background:#4338CA;' +
        'color:#fff;font-weight:700;font-size:14px;cursor:pointer;box-shadow:0 8px 20px rgba(67,56,202,0.25);'
      teacherBtn.addEventListener('click', () => {
        close(null)
        try {
          window.location.hash = '#/teacher'
        } catch { /* ignore */ }
      })
      card.appendChild(teacherBtn)

      if (!ownerMode) {
        const studentLink = document.createElement('button')
        studentLink.type = 'button'
        studentLink.textContent = ar ? 'دخول الطلاب باسم الدخول والرمز (PIN)' : 'Student login (Username & PIN)'
        studentLink.style.cssText =
          'margin-top:10px;width:100%;padding:11px 16px;border-radius:999px;border:1px solid #E2E8F0;' +
          'background:#fff;color:#0D9488;font-weight:700;font-size:13px;cursor:pointer;'
        studentLink.addEventListener('click', () => {
          close(null)
          try {
            window.location.hash = '#/login'
          } catch { /* ignore */ }
        })
        card.appendChild(studentLink)
      }
    }

    overlay.appendChild(card)
    document.body.appendChild(overlay)
  })
}
