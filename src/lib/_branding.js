/**
 * Branding provider for FAHEEM AI (standalone — no external Whacka badge API calls).
 */

const FAHEEM_BRAND = Object.freeze({ name: 'فهيم · FAHEEM AI', icon: null })

export function brandingHidden() {
  return true
}

export function brandIdentity() {
  return FAHEEM_BRAND
}

export function brandingKnown() {
  return true
}

export function onBrandingChange() {
  return () => {}
}

export function refreshBranding() {
  return Promise.resolve(true)
}

export function brandingSettled() {
  return Promise.resolve(true)
}
