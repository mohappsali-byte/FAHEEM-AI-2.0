// ─────────────────────────────────────────────
// Who the page acts as — one signal when it changes (delivery ledger P11, 2026-10-19)
// ─────────────────────────────────────────────

import { getAppUserId } from './user.js'
import { getMemoryIdentity } from './_session-store.js'
import { onSessionExpired } from './_session-expiry.js'

function readId() {
  try {
    const mem = getMemoryIdentity()
    if (mem?.id) {
      const kind = mem.kind === 'teacher' ? 'teacher' : 'student'
      return `${kind}:${mem.id}`
    }
    const guestId = getAppUserId()
    return guestId ? `anon:${guestId}` : null
  } catch {
    return null
  }
}

// Signed in with an account (not the device's own guest id).
function signedIn() {
  try { return !!getMemoryIdentity()?.id } catch { return false }
}

let current = readId()
let currentIsAccount = signedIn()
let leftId = null // the account that left since the app last started over
let epoch = 0
let accountEpoch = 0
const listeners = new Set()

/** Called after anything that may have changed who is signed in. Never throws. */
export function noteIdentityChange() {
  const next = readId()
  const nextIsAccount = signedIn()
  if (next === current && nextIsAccount === currentIsAccount) return
  if (currentIsAccount && leftId === null) leftId = current
  current = next
  currentIsAccount = nextIsAccount
  epoch++
  if (currentIsAccount && leftId !== null) {
    if (next !== leftId) accountEpoch++
    leftId = null
  }
  for (const fn of [...listeners]) {
    try { fn({ epoch, accountEpoch }) } catch { /* a follower never breaks sign-in */ }
  }
}

/** fn({ epoch, accountEpoch }) on every change; returns the unsubscribe. */
export function onIdentityChange(fn) {
  if (typeof fn === 'function') listeners.add(fn)
  return () => listeners.delete(fn)
}

export function identityEpoch() { return epoch }
export function identityAccountEpoch() { return accountEpoch }

// An expiry found before a request, or a seat the owner ended (SESSION_ENDED),
// is a sign-out like any other.
onSessionExpired(() => noteIdentityChange())
