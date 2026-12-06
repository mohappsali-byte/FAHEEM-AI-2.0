import { storeGet, storeSet, getMemoryIdentity } from './_session-store.js'
import { randomUuid } from './_uuid.js'

const STORAGE_KEY = '__faheem_user_id'

/**
 * Get the current authenticated user ID (teacher or student) from memory
 * for local cache scoping, or fall back to an ephemeral anonymous browser UUID.
 */
export function getAppUserId() {
  const memUser = getMemoryIdentity()
  if (memUser?.id) return String(memUser.id)

  let id = storeGet(STORAGE_KEY)
  if (!id) {
    id = randomUuid()
    storeSet(STORAGE_KEY, id)
  }
  return id
}

export function startFreshAnonymousId() {
  const id = randomUuid()
  storeSet(STORAGE_KEY, id)
  return id
}

export function getAnonymousId() {
  return storeGet(STORAGE_KEY) || null
}
