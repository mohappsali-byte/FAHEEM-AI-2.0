import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import './index.css'
import { installEmbedShims } from './lib/_embed-shims'
import { installStorageNotice } from './lib/_storage-notice'
import { resolveFaceLang } from './lib/_lang.js'
import { onIdentityChange, identityAccountEpoch } from './lib/_identity-change'
import { pagePublish, askWorkerPublish, isSamePublish } from './lib/_update-check'
import { auth } from './lib/auth'
import { toUserErrorMessage } from './lib/_errors'

// ── Sync theme-color meta with CSS --color-bg (fallback to --color-primary) ──
;(() => {
  function sync() {
    try {
      const style = getComputedStyle(document.documentElement)
      let raw = style.getPropertyValue('--color-bg').trim()
      if (!raw) raw = style.getPropertyValue('--color-primary').trim()
      if (raw) {
        const rgb = raw.split(/\s+/).map(Number)
        if (rgb.length === 3 && rgb.every((n) => !isNaN(n))) {
          const hex = '#' + rgb.map((n) => n.toString(16).padStart(2, '0')).join('')
          const meta = document.querySelector('meta[name="theme-color"]')
          if (meta) meta.setAttribute('content', hex)
        }
      }
    } catch { /* ignore */ }
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => requestAnimationFrame(sync))
  } else {
    requestAnimationFrame(sync)
  }
})()

// ── iOS keyboard fix: track visualViewport so #root stays within visible area ──
;(() => {
  const vv = window.visualViewport
  const root = document.getElementById('root')
  if (!vv || !root) return

  const doc = document.documentElement

  const sync = () => {
    const kbH = Math.max(0, Math.round(window.innerHeight - vv.height))
    doc.style.setProperty('--keyboard-height', kbH + 'px')
    doc.style.setProperty('--visual-height', vv.height + 'px')

    if (vv.offsetTop === 0 && vv.height >= window.innerHeight - 1) {
      root.style.height = ''
    } else {
      root.style.height = vv.height + 'px'
    }
  }

  vv.addEventListener('resize', sync)
  vv.addEventListener('scroll', sync)

  const pin = () => {
    if (window.scrollY !== 0) window.scrollTo(0, 0)
    if (document.documentElement.scrollTop !== 0) document.documentElement.scrollTop = 0
    if (document.body.scrollTop !== 0) document.body.scrollTop = 0
  }
  window.addEventListener('scroll', pin, { passive: false })

  document.addEventListener(
    'touchend',
    (e) => {
      const el = e.target
      const dominated =
        el.tagName === 'TEXTAREA' ||
        (el.tagName === 'INPUT' && /^(text|search|url|email|password|number|tel)$/.test(el.type))
      if (!dominated || document.activeElement === el) return
      e.preventDefault()
      el.focus({ preventScroll: true })
    },
    false,
  )

  sync()
})()

try { sessionStorage.removeItem('_pr') } catch { /* ignore */ }

window.addEventListener('beforeinstallprompt', (e) => e.preventDefault())

installEmbedShims()
installStorageNotice()

const SHELL_WORDS = {
  en: { updated: 'Updated — tap to refresh', dismiss: 'Dismiss', wrong: 'Something went wrong', reload: 'Reload', details: 'Details' },
  ar: { updated: 'تم التحديث — اضغط للتحديث', dismiss: 'إغلاق', wrong: 'حدث خطأ ما', reload: 'إعادة التحميل', details: 'التفاصيل' },
  pt: { updated: 'Atualizado — toque para recarregar', dismiss: 'Fechar', wrong: 'Algo deu errado', reload: 'Recarregar', details: 'Detalhes' },
  es: { updated: 'Actualizado — toca para recargar', dismiss: 'Cerrar', wrong: 'Algo salió mal', reload: 'Recargar', details: 'Detalles' },
}
const shellWords = (lang) => SHELL_WORDS[lang] || SHELL_WORDS.en

function showUpdatePill(onRefresh, onDismiss) {
  try {
    if (document.getElementById('_faheem_update_pill')) return
    const lang = resolveFaceLang()
    const words = shellWords(lang)
    const pill = document.createElement('div')
    pill.id = '_faheem_update_pill'
    pill.dir = lang === 'ar' ? 'rtl' : 'ltr'
    pill.style.cssText =
      'position:fixed;left:50%;transform:translateX(-50%);' +
      'bottom:max(16px, env(safe-area-inset-bottom, 16px));z-index:99999;' +
      'display:flex;align-items:center;max-width:calc(100vw - 32px);' +
      'background:rgba(0,0,0,0.72);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);' +
      'color:#fff;border-radius:20px;box-shadow:0 2px 12px rgba(0,0,0,0.18);' +
      'font-family:system-ui,-apple-system,sans-serif;font-size:12px;'
    const refresh = document.createElement('button')
    refresh.type = 'button'
    refresh.textContent = words.updated
    refresh.style.cssText =
      'background:none;border:none;color:inherit;font:inherit;cursor:pointer;' +
      'padding:9px 4px;padding-inline-start:14px;'
    refresh.addEventListener('click', onRefresh)
    const dismiss = document.createElement('button')
    dismiss.type = 'button'
    dismiss.setAttribute('aria-label', words.dismiss)
    dismiss.textContent = '✕'
    dismiss.style.cssText =
      'background:none;border:none;color:rgba(255,255,255,0.7);font:inherit;font-size:11px;' +
      'cursor:pointer;padding:9px 8px;padding-inline-end:13px;'
    dismiss.addEventListener('click', () => {
      pill.remove()
      if (typeof onDismiss === 'function') { try { onDismiss() } catch { /* ignore */ } }
    })
    pill.appendChild(refresh)
    pill.appendChild(dismiss)
    document.body.appendChild(pill)
  } catch { /* ignore */ }
}

const IS_NATIVE_SHELL = (() => {
  try { return !!window.Capacitor?.isNativePlatform?.() } catch { return false }
})()

try {
  if ('serviceWorker' in navigator && window.self === window.top && !IS_NATIVE_SHELL) {
    window.addEventListener('load', () => {
      let isFirstInstall = !navigator.serviceWorker.controller
      let refreshing = false
      const pageMark = pagePublish(document)
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (isFirstInstall) {
          isFirstInstall = false
          return
        }
        if (refreshing) return
        refreshing = true
        askWorkerPublish(navigator.serviceWorker.controller).then((served) => {
          if (isSamePublish(pageMark, served)) { refreshing = false; return }
          const reload = () => window.location.reload()
          if (document.visibilityState === 'hidden') { reload(); return }
          const onHidden = () => { if (document.visibilityState === 'hidden') reload() }
          document.addEventListener('visibilitychange', onHidden)
          showUpdatePill(reload, () => {
            document.removeEventListener('visibilitychange', onHidden)
            refreshing = false
          })
        })
      })

      navigator.serviceWorker.register('/sw.js').then((reg) => {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {})
          }
        })
      }).catch(() => {})
    })
  }
} catch { /* ignore */ }

class ErrorBoundary extends React.Component {
  state = { error: null }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error) {
    if (window.__previewReport) {
      window.__previewReport(error.message, 'react-error-boundary')
    }
  }
  render() {
    if (this.state.error) {
      const lang = resolveFaceLang()
      const words = shellWords(lang)
      return (
        <div
          dir={lang === 'ar' ? 'rtl' : 'ltr'}
          style={{
            minHeight: '100dvh',
            padding: 24,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            fontFamily: "system-ui, -apple-system, 'Noto Sans Arabic', sans-serif",
            background: '#fafafa',
            color: '#18181b',
          }}
        >
          <h2 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 700 }}>{words.wrong}</h2>
          <button
            onClick={() => window.location.reload()}
            style={{
              marginTop: 16,
              padding: '10px 24px',
              fontSize: 14,
              fontWeight: 600,
              borderRadius: 10,
              border: 'none',
              background: '#18181b',
              color: '#fff',
              cursor: 'pointer',
            }}
          >
            {words.reload}
          </button>
          <p style={{ marginTop: 12, maxWidth: 420, fontSize: 13, color: '#52525b', lineHeight: 1.6 }}>
            {toUserErrorMessage(this.state.error, words.wrong)}
          </p>
        </div>
      )
    }
    return this.props.children
  }
}

function dismissSplash() {
  const el = document.getElementById('app-splash')
  if (!el) return
  const hide = () => {
    el.classList.add('hide')
    setTimeout(() => el.remove(), 450)
  }
  requestAnimationFrame(() => requestAnimationFrame(hide))
}

function AccountBoundary({ children }) {
  const [k, setK] = React.useState(identityAccountEpoch)
  React.useEffect(() => {
    const off = onIdentityChange(({ accountEpoch }) => {
      setTimeout(() => setK(accountEpoch), 0)
    })
    setK(identityAccountEpoch())
    return off
  }, [])
  return <React.Fragment key={k}>{children}</React.Fragment>
}

void auth.initAuth()

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <AccountBoundary>
        <App />
      </AccountBoundary>
    </ErrorBoundary>
  </React.StrictMode>,
)
dismissSplash()
