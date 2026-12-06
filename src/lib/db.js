/**
 * Database client helper for FAHEEM AI.
 * - Verified teachers read and write directly to Cloud Firestore (source of truth)
 *   and synchronize SQLite as a local cache (no false-success reporting).
 * - Public active curriculum texts read from Cloud Firestore with SQLite fallback.
 * - PIN-authenticated students persist through Express (HttpOnly session cookie + RBAC)
 *   into SQLite, which reconciles into Firestore on teacher sync.
 * - Real-time SSE (/api/events) authenticates via HttpOnly cookies (no URL query tokens).
 */

import { getAppUserId } from './user'
import { getMemoryIdentity } from './_session-store'
import { getHeaders } from './_headers'
import { createReadLayer } from './_read-resilience'
import { emitResync } from './_realtime-share'
import { showReadLimitNotice, hideReadLimitNotice } from './_read-notice'
import { unsubscribeHandle } from './_unsubscribe'
import { showWriteLimitNotice } from './_write-notice'
import { sdkFetch } from './_fetch'
import { throwFromResponse } from './_errors'
import { onIdentityCacheClear } from './_identity-cache'
import { onIdentityChange } from './_identity-change'
import { LIST_DEFAULT_LIMIT } from './_list-limit'
import { insertShape, upsertShape, updateShape, groupIdArg, readShape, groupByAgg, expectArg, batchOpShape } from './_call-shape'
import { setCachedReadsDropper } from './_live-refresh'
import { includeOf, createLinkedMarks } from './_include'
import { notSavedYet } from './_hold-codes'
import {
  readCollectionFromFirestore,
  getDocFromFirestore,
} from './firebase'
import { auth } from './auth'

const API_BASE = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_API_BASE) || ''
const DATA_TIMEOUT_MS = 30_000

const TEXT_COLLECTIONS = new Set(['texts_easy', 'texts_medium', 'texts_hard'])

const _READ_ACTIONS = new Set([
  'select', 'selectShared', 'get', 'getShared', 'search', 'searchShared',
  'count', 'countShared', 'sum', 'sumShared', 'avg', 'avgShared',
  'groupBy', 'groupByShared', 'history',
])

function _cacheIdentity() {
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



// ── Pure JS Query/Aggregation Engine (for Cloud Firestore reads) ─────────────
function _getPath(obj, fieldPath) {
  if (!obj || !fieldPath) return undefined
  if (fieldPath in obj) return obj[fieldPath]
  const parts = String(fieldPath).split('.')
  let cur = obj
  for (const p of parts) {
    if (cur == null || typeof cur !== 'object') return undefined
    cur = cur[p]
  }
  return cur
}

function _matchesFilters(row, filters) {
  if (!filters || typeof filters !== 'object') return true
  for (const [field, cond] of Object.entries(filters)) {
    const val = _getPath(row, field)
    if (cond !== null && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('gte' in cond && (val == null || val < cond.gte)) return false
      if ('gt' in cond && (val == null || val <= cond.gt)) return false
      if ('lte' in cond && (val == null || val > cond.lte)) return false
      if ('lt' in cond && (val == null || val >= cond.lt)) return false
      if ('ne' in cond && val === cond.ne) return false
      if ('in' in cond && (!Array.isArray(cond.in) || !cond.in.includes(val))) return false
      if ('between' in cond) {
        const b = cond.between
        if (!Array.isArray(b) || b.length < 2 || val == null || val < b[0] || val > b[1]) return false
      }
    } else if (cond === null) {
      if (val !== null && val !== undefined) return false
    } else if (val !== cond) {
      return false
    }
  }
  return true
}

function _sortRows(rows, order) {
  if (!order) return rows
  const desc = String(order).startsWith('-')
  const field = desc ? String(order).slice(1) : String(order)
  return rows.slice().sort((a, b) => {
    const va = _getPath(a, field)
    const vb = _getPath(b, field)
    if (va == null && vb == null) return 0
    if (va == null) return 1
    if (vb == null) return -1
    const cmp = typeof va === 'number' && typeof vb === 'number'
      ? va - vb
      : String(va).localeCompare(String(vb))
    return desc ? -cmp : cmp
  })
}

function _formatDateInTz(val, tz) {
  if (!val) return null
  const dt = new Date(String(val))
  if (Number.isNaN(dt.getTime())) return null
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(dt)
    const map = {}
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value
    }
    return { y: Number(map.year), m: Number(map.month), d: Number(map.day) }
  } catch {
    return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() }
  }
}

function _dateBucket(val, kind, tz, weekStart = 1) {
  const parts = _formatDateInTz(val, tz)
  if (!parts) return null
  const pad = (n) => String(n).padStart(2, '0')
  if (kind === 'month') return `${parts.y}-${pad(parts.m)}`
  if (kind === 'day') return `${parts.y}-${pad(parts.m)}-${pad(parts.d)}`
  const utc = new Date(Date.UTC(parts.y, parts.m - 1, parts.d))
  const dow = utc.getUTCDay()
  const diff = (dow - weekStart + 7) % 7
  utc.setUTCDate(utc.getUTCDate() - diff)
  return `${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`
}

function _groupTermValue(row, term, tz, weekStart = 1) {
  if (typeof term === 'string') return _getPath(row, term) ?? null
  if (term && typeof term === 'object') {
    if ('day' in term) return _dateBucket(_getPath(row, term.day), 'day', tz, weekStart)
    if ('week' in term) return _dateBucket(_getPath(row, term.week), 'week', tz, weekStart)
    if ('month' in term) return _dateBucket(_getPath(row, term.month), 'month', tz, weekStart)
  }
  return null
}

function _handleGroupBy(rows, params) {
  const groupField = params.groupField
  const agg = params.agg
  const field = typeof params.field === 'string' ? params.field : undefined
  const tz = typeof params.tz === 'string' ? params.tz : 'UTC'
  const weekStart = typeof params.weekStart === 'number' ? params.weekStart : 1
  const order = typeof params.order === 'string' ? params.order : '-count'
  const limit = Math.max(1, Math.min(20_000, Math.floor(Number(params.limit) || 100)))
  const offset = Math.max(0, Math.floor(Number(params.offset) || 0))

  const groups = new Map()
  for (const row of rows) {
    const keyVal = Array.isArray(groupField)
      ? groupField.map((t) => _groupTermValue(row, t, tz, weekStart))
      : _groupTermValue(row, groupField, tz, weekStart)
    if (keyVal == null || (Array.isArray(keyVal) && keyVal.some((v) => v == null))) continue
    const kStr = JSON.stringify(keyVal)
    let bucket = groups.get(kStr)
    if (!bucket) {
      bucket = { key: keyVal, count: 0, values: [] }
      groups.set(kStr, bucket)
    }
    bucket.count += 1
    if (agg && field) {
      const v = _getPath(row, field)
      if (v !== undefined && v !== null) bucket.values.push(v)
    }
  }

  const result = Array.from(groups.values()).map((g) => {
    const item = { key: g.key, count: g.count }
    if (agg && field) {
      if (!g.values.length) {
        item.value = null
      } else if (agg === 'sum' || agg === 'avg') {
        const nums = g.values.map(Number).filter(Number.isFinite)
        if (!nums.length) item.value = null
        else {
          const s = nums.reduce((a, b) => a + b, 0)
          item.value = agg === 'avg' ? s / nums.length : s
        }
      } else if (agg === 'min' || agg === 'max') {
        const allNum = g.values.every((v) => typeof v === 'number' && Number.isFinite(v))
        if (allNum) {
          item.value = agg === 'min' ? Math.min(...g.values) : Math.max(...g.values)
        } else {
          const strs = g.values.map(String).sort()
          item.value = agg === 'min' ? strs[0] : strs[strs.length - 1]
        }
      }
    }
    return item
  })

  result.sort((a, b) => {
    if (order === 'count') return a.count - b.count
    if (order === '-count') return b.count - a.count
    if (order === 'value') return Number(a.value ?? 0) - Number(b.value ?? 0)
    if (order === '-value') return Number(b.value ?? 0) - Number(a.value ?? 0)
    if (order === 'key') return String(a.key).localeCompare(String(b.key))
    if (order === '-key') return String(b.key).localeCompare(String(a.key))
    return b.count - a.count
  })

  return result.slice(offset, offset + limit)
}

function _applyQuery(rows, action, params) {
  if (action === 'select' || action === 'selectShared') {
    const filtered = rows.filter((r) => _matchesFilters(r, params.filters))
    const sorted = _sortRows(filtered, typeof params.order === 'string' ? params.order : undefined)
    const limit = Math.max(1, Math.min(1000, Math.floor(Number(params.limit) || 1000)))
    const offset = Math.max(0, Math.floor(Number(params.offset) || 0))
    const sliced = sorted.slice(offset, offset + limit)
    if (params.after && typeof params.after === 'object') {
      const last = sliced[sliced.length - 1]
      return {
        rows: sliced,
        nextCursor: sliced.length === limit && last ? { createdAt: last.createdAt, id: last.id } : null,
      }
    }
    return sliced
  }

  if (action === 'count' || action === 'countShared') {
    const count = rows.filter((r) => _matchesFilters(r, params.filters)).length
    return { count }
  }

  if (action === 'sum' || action === 'sumShared' || action === 'avg' || action === 'avgShared') {
    const field = typeof params.field === 'string' ? params.field : ''
    const filtered = rows.filter((r) => _matchesFilters(r, params.filters))
    const nums = filtered.map((r) => Number(_getPath(r, field))).filter(Number.isFinite)
    const isAvg = action === 'avg' || action === 'avgShared'
    if (!nums.length) return { value: isAvg ? null : 0 }
    const total = nums.reduce((a, b) => a + b, 0)
    return { value: isAvg ? total / nums.length : total }
  }

  if (action === 'groupBy' || action === 'groupByShared') {
    const filtered = rows.filter((r) => _matchesFilters(r, params.filters))
    return _handleGroupBy(filtered, params)
  }

  if (action === 'search' || action === 'searchShared') {
    const q = String(params.query || '').trim().toLowerCase()
    if (!q) return rows.slice(0, Math.max(1, Math.min(1000, Number(params.limit) || 100)))
    const fields = Array.isArray(params.fields) ? params.fields.map(String) : null
    const hits = rows.filter((row) => {
      if (fields && fields.length) {
        return fields.some((f) => String(_getPath(row, f) ?? '').toLowerCase().includes(q))
      }
      return JSON.stringify(row).toLowerCase().includes(q)
    })
    const sorted = _sortRows(hits, typeof params.order === 'string' ? params.order : undefined)
    const limit = Math.max(1, Math.min(1000, Number(params.limit) || 100))
    const offset = Math.max(0, Number(params.offset) || 0)
    return sorted.slice(offset, offset + limit)
  }

  return rows
}

let _sessionAbortCtrl = typeof AbortController === 'function' ? new AbortController() : null

function _abortSessionReads() {
  if (_sessionAbortCtrl) {
    try { _sessionAbortCtrl.abort() } catch { /* ignore */ }
  }
  _sessionAbortCtrl = typeof AbortController === 'function' ? new AbortController() : null
}

// ── Transport & Storage Routing ──────────────────────────────────────────────
async function _rawApiCall(action, params, reqInit) {
  const signal = reqInit?.signal || (!_READ_ACTIONS.has(action) ? undefined : _sessionAbortCtrl?.signal)
  const res = await sdkFetch(
    `${API_BASE}/api/data`,
    {
      method: 'POST',
      headers: getHeaders(),
      credentials: 'include',
      body: JSON.stringify({ action, ...params }),
      ...(reqInit && reqInit.keepalive ? { keepalive: true } : {}),
      ...(signal ? { signal } : {}),
    },
    { timeoutMs: DATA_TIMEOUT_MS, route: 'data' },
  )

  if (!res.ok) {
    await throwFromResponse(res, 'Data request failed', 'data')
  }

  return res.json()
}

async function _executeRead(action, params, reqInit) {
  const col = params?.collection

  if (action === 'history') {
    const entries = []
    entries.next = null
    return entries
  }

  // Public/student reads on curriculum texts: prefer active Cloud Firestore texts,
  // with safe SQLite fallback if Firestore has not yet been seeded or is unreachable.
  // Teachers always read from Express so edits and hidden texts appear immediately.
  if (TEXT_COLLECTIONS.has(col) && !auth.isTeacher()) {
    try {
      if (action === 'get' || action === 'getShared') {
        const docItem = await getDocFromFirestore(col, String(params.id || ''))
        if (docItem && docItem.active !== false) return docItem
      } else {
        const fsRows = await readCollectionFromFirestore(col, { onlyActive: true })
        if (fsRows.length > 0) {
          return _applyQuery(fsRows, action, params)
        }
      }
    } catch {
      /* fallback to server active curriculum cache */
    }
  }

  return _rawApiCall(action, params, reqInit)
}

const _readLayer = createReadLayer({
  rawCall: _executeRead,
  identity: _cacheIdentity,
  onRateLimited: (info) => showReadLimitNotice(info),
  onRecovered: () => hideReadLimitNotice(),
})

onIdentityCacheClear((uid) => _readLayer.forget(uid))
setCachedReadsDropper((collection, noticeAt) => _readLayer.invalidate(collection, noticeAt))

const _linked = createLinkedMarks()

async function _readWith(action, params, collection, options) {
  const include = includeOf(options)
  if (include) params.include = include
  const res = await apiCall(action, params)
  return include ? _linked.mark(res, collection, include) : res
}

function _noExpect(method, options) {
  if (expectArg(options) === undefined) return
  const e = new Error(`db.${method} takes no "expect".`)
  e.code = 'BAD_REQUEST'
  throw e
}

async function apiCall(action, params, reqInit) {
  if (_READ_ACTIONS.has(action)) return _readLayer.read(action, params)

  let result
  try {
    result = await _rawApiCall(action, params, reqInit)
  } catch (e) {
    if (e && e.status === 429 && e.code !== 'SECRET_ATTEMPTS' && action !== 'checkSecret' && action !== 'readSecret') {
      showWriteLimitNotice({ kind: e.code === 'QUOTA_EXCEEDED' ? 'saveFull' : 'save' })
    }
    if (e && e.status === 503 && notSavedYet(e.code) && action !== 'checkSecret' && action !== 'readSecret') {
      const notice = setTimeout(() => showWriteLimitNotice({ kind: 'saveBusy' }), 0)
      e.queued = () => clearTimeout(notice)
    }
    throw e
  }

  _readLayer.invalidate(params && params.collection)
  return result
}

const _SELECT_ALL_PAGE = 1000
const _SELECT_ALL_MAX = 20000
async function _selectAllLoop(action, tableName, filters, options) {
  const max = (options && options.max) || _SELECT_ALL_MAX
  const out = []
  let after = { createdAt: '1970-01-01T00:00:00.000Z', id: '' }
  for (;;) {
    const res = await _readWith(
      action,
      {
        collection: tableName,
        filters,
        limit: _SELECT_ALL_PAGE,
        after,
      },
      tableName,
      options,
    )
    const page = Array.isArray(res) ? res : (res && res.rows) || []
    out.push(...page)
    if (out.length > max) {
      throw new Error(`db.${action}('${tableName}') exceeded ${max} rows.`)
    }
    const next = Array.isArray(res) ? null : res && res.nextCursor
    if (page.length < _SELECT_ALL_PAGE || !next) return out
    after = next
  }
}

const _GROUPS_MAX = 20000
const _isDateTerm = (t) => !!t && typeof t === 'object' && !Array.isArray(t) && ('day' in t || 'week' in t || 'month' in t)
function _deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

async function _groupBy(action, tableName, groupField, options) {
  const opts = options || {}
  const params = {
    collection: tableName,
    groupField,
    agg: groupByAgg(opts.agg),
    field: opts.field,
    filters: opts.filters || {},
    order: opts.order,
    limit: opts.limit,
  }
  if (opts.offset !== undefined) params.offset = opts.offset
  else if (typeof opts.limit === 'number' && opts.limit > 1000) params.offset = 0
  const dated = Array.isArray(groupField) ? groupField.some(_isDateTerm) : _isDateTerm(groupField)
  if (dated || opts.tz !== undefined) params.tz = opts.tz || _deviceTimeZone()
  if (opts.weekStart !== undefined) params.weekStart = opts.weekStart
  const res = await apiCall(action, params)
  if (params.offset === undefined || !Array.isArray(res)) return res
  const limit = Math.min(Math.max(Math.floor(typeof opts.limit === 'number' ? opts.limit : 100), 1), _GROUPS_MAX)
  const groups = res.slice()
  groups.next = res.length >= limit ? params.offset + res.length : null
  return groups
}

// ── Shared SSE live-event stream (HttpOnly cookie authenticated) ─────────────
const _sseSubscribers = new Set()
let _eventSource = null
let _wasConnected = false
let _reconnectTimer = null

function _closeSse() {
  if (_reconnectTimer) {
    clearTimeout(_reconnectTimer)
    _reconnectTimer = null
  }
  if (_eventSource) {
    try {
      _eventSource.close()
    } catch {
      /* ignore */
    }
    _eventSource = null
  }
}

function _ensureSse() {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') return
  if (_sseSubscribers.size === 0) return
  if (_eventSource) return

  const es = new EventSource(`${API_BASE}/api/events`, { withCredentials: true })
  _eventSource = es

  es.onopen = () => {
    if (_wasConnected) {
      emitResync()
    }
    _wasConnected = true
  }

  es.addEventListener('db', (event) => {
    try {
      const payload = JSON.parse(event.data || '{}')
      const col = payload.collection
      if (!col) return
      _readLayer.invalidate(col)
      if (col === 'reports' && typeof window !== 'undefined') {
        try {
          window.dispatchEvent(new CustomEvent('faheem:reports-updated', { detail: payload.data || {} }))
        } catch { /* ignore */ }
      }
      for (const sub of [..._sseSubscribers]) {
        if (sub.tableName === col) {
          try {
            sub.callback({ type: payload.type || 'UPDATE', data: payload.data || {} })
          } catch (err) {
            console.error('[db] SSE subscriber error:', err)
          }
        }
      }
    } catch {
      /* malformed event */
    }
  })

  es.onerror = () => {
    if (_eventSource === es) {
      try {
        es.close()
      } catch {
        /* ignore */
      }
      _eventSource = null
      if (_sseSubscribers.size > 0 && !_reconnectTimer) {
        _reconnectTimer = setTimeout(() => {
          _reconnectTimer = null
          _ensureSse()
        }, 4000)
      }
    }
  }
}

let _sseRestartTimer = null

onIdentityChange(() => {
  _abortSessionReads()
  _closeSse()
  _wasConnected = false
  if (_sseRestartTimer) {
    clearTimeout(_sseRestartTimer)
    _sseRestartTimer = null
  }
  if (_sseSubscribers.size > 0) {
    _sseRestartTimer = setTimeout(() => {
      _sseRestartTimer = null
      if (_sseSubscribers.size > 0) {
        _ensureSse()
      }
    }, 0)
  }
})

function _subscribeAppData(tableName, callback) {
  const sub = { tableName, callback }
  _sseSubscribers.add(sub)
  _ensureSse()
  return unsubscribeHandle(() => {
    _sseSubscribers.delete(sub)
    if (_sseSubscribers.size === 0) _closeSse()
  })
}

export const db = {
  async insert(tableName, data, id, options) {
    const shaped = insertShape(data, id, options)
    data = shaped.data
    id = shaped.id
    options = shaped.options
    _noExpect('insert', options)
    const params = { collection: tableName, data: _linked.strip(tableName, data) }
    if (id !== undefined) params.id = id
    if (options?.expiresAt) params.expiresAt = options.expiresAt
    return apiCall('insert', params)
  },

  async insertMany(tableName, rows, options) {
    _noExpect('insertMany', options)
    const params = { collection: tableName, rows: Array.isArray(rows) ? rows.map((r) => _linked.strip(tableName, r)) : rows }
    if (options?.idField) params.idField = options.idField
    if (options?.expiresAt) params.expiresAt = options.expiresAt
    return apiCall('insertMany', params)
  },

  async select(tableName, filters = {}, options) {
    const shaped = readShape(filters, options)
    filters = shaped.filters
    options = shaped.options || {}
    return _readWith(
      'select',
      {
        collection: tableName,
        filters,
        limit: options.limit ?? LIST_DEFAULT_LIMIT,
        order: options.order,
        offset: options.offset,
      },
      tableName,
      options,
    )
  },

  async get(tableName, id, options) {
    return _readWith('get', { collection: tableName, id }, tableName, options)
  },

  async update(tableName, id, data, options) {
    const shaped = updateShape(id, data)
    id = shaped.id
    data = shaped.data
    _noExpect('update', options)
    return apiCall('update', { collection: tableName, id, data: _linked.strip(tableName, data) })
  },

  async delete(tableName, id, options) {
    _noExpect('delete', options)
    const res = await apiCall('delete', { collection: tableName, id })
    return !(res && res.deleted === false)
  },

  async upsert(tableName, data, id, options) {
    const shaped = upsertShape(data, id)
    data = shaped.data
    id = shaped.id
    if (shaped.options && options === undefined) options = shaped.options
    _noExpect('upsert', options)
    if (!id) throw new Error('db.upsert() requires an id')
    const params = { collection: tableName, data: _linked.strip(tableName, data), id }
    if (options?.expiresAt) params.expiresAt = options.expiresAt
    return apiCall('upsert', params)
  },

  async insertShared(tableName, data, id, options) {
    const shaped = insertShape(data, id, options)
    data = shaped.data
    id = shaped.id
    options = shaped.options
    _noExpect('insertShared', options)
    const params = { collection: tableName, data: _linked.strip(tableName, data) }
    if (id !== undefined) params.id = id
    if (options?.expiresAt) params.expiresAt = options.expiresAt
    if (options?.groupId) params.groupId = options.groupId
    if (options?.visibleTo) params.visibleTo = options.visibleTo
    if (options?.writableBy) params.writableBy = options.writableBy
    if (options?.writableFields) params.writableFields = options.writableFields
    return apiCall('insertShared', params, options?.keepalive ? { keepalive: true } : undefined)
  },

  async insertManyShared(tableName, rows, options) {
    _noExpect('insertManyShared', options)
    const params = { collection: tableName, rows: Array.isArray(rows) ? rows.map((r) => _linked.strip(tableName, r)) : rows }
    if (options?.idField) {
      params.idField = options.idField
      params.updateOthers = true
    }
    if (options?.expiresAt) params.expiresAt = options.expiresAt
    if (options?.groupId) params.groupId = options.groupId
    if (options?.visibleTo) params.visibleTo = options.visibleTo
    if (options?.writableBy) params.writableBy = options.writableBy
    if (options?.writableFields) params.writableFields = options.writableFields
    return apiCall('insertManyShared', params)
  },

  async selectShared(tableName, filters = {}, options) {
    const shaped = readShape(filters, options)
    filters = shaped.filters
    options = shaped.options || {}
    return _readWith(
      'selectShared',
      {
        collection: tableName,
        filters,
        limit: options.limit ?? LIST_DEFAULT_LIMIT,
        order: options.order,
        offset: options.offset,
      },
      tableName,
      options,
    )
  },

  async selectAll(tableName, filters = {}, options) {
    const shaped = readShape(filters, options)
    return _selectAllLoop('select', tableName, shaped.filters, shaped.options || {})
  },

  async selectAllShared(tableName, filters = {}, options) {
    const shaped = readShape(filters, options)
    return _selectAllLoop('selectShared', tableName, shaped.filters, shaped.options || {})
  },

  async getShared(tableName, id, options) {
    return _readWith('getShared', { collection: tableName, id }, tableName, options)
  },

  async history() {
    const entries = []
    entries.next = null
    return entries
  },

  async updateShared(tableName, id, data, groupIdOrOptions, options) {
    const shaped = updateShape(id, data)
    id = shaped.id
    data = shaped.data
    const groupId = groupIdArg(groupIdOrOptions)
    const params = { collection: tableName, id, data: _linked.strip(tableName, data) }
    if (groupId) params.groupId = groupId
    const expect = expectArg(groupIdOrOptions) ?? expectArg(options)
    if (expect !== undefined) params.expect = expect
    return apiCall('updateShared', params)
  },

  async deleteShared(tableName, id, groupIdOrOptions, options) {
    const groupId = groupIdArg(groupIdOrOptions)
    const params = { collection: tableName, id }
    if (groupId) params.groupId = groupId
    const expect = expectArg(groupIdOrOptions) ?? expectArg(options)
    if (expect !== undefined) params.expect = expect
    const res = await apiCall('deleteShared', params)
    return !(res && res.deleted === false)
  },

  async batch(ops) {
    const list = Array.isArray(ops)
      ? ops.map(batchOpShape).map((op) =>
          op && typeof op === 'object' && op.data && typeof op.collection === 'string'
            ? (() => {
                const data = _linked.strip(op.collection, op.data)
                return data === op.data ? op : { ...op, data }
              })()
            : op,
        )
      : ops
    const res = await apiCall('batch', { collection: '*', ops: list })
    if (Array.isArray(list)) {
      for (const op of list) {
        if (op && typeof op.collection === 'string') _readLayer.invalidate(op.collection)
      }
    }
    return res && Array.isArray(res.results) ? res.results : res
  },

  async setSecret(tableName, id, secret, value, options) {
    const opts = options || {}
    const params = { collection: tableName, id, secret, value }
    if (opts.current !== undefined) params.current = opts.current
    if (opts.ownerCanRead) params.ownerCanRead = true
    if (opts.groupId) params.groupId = opts.groupId
    const res = await apiCall('setSecret', params)
    return !!(res && res.set)
  },

  async checkSecret(tableName, where, secret, value) {
    return apiCall('checkSecret', { collection: tableName, where, secret, value })
  },

  async readSecret(tableName, id, secret) {
    const res = await apiCall('readSecret', { collection: tableName, id, secret })
    return res && res.value != null ? res.value : null
  },

  async clearSecret(tableName, id, secret, options) {
    const opts = options || {}
    const params = { collection: tableName, id, secret }
    if (opts.current !== undefined) params.current = opts.current
    const res = await apiCall('clearSecret', params)
    return !!(res && res.cleared)
  },

  async upsertShared(tableName, data, id, groupIdOrOptions, legacyOptions) {
    const shaped = upsertShape(data, id)
    data = shaped.data
    id = shaped.id
    if (shaped.options && groupIdOrOptions === undefined) groupIdOrOptions = shaped.options
    _noExpect('upsertShared', groupIdOrOptions)
    _noExpect('upsertShared', legacyOptions)
    if (!id) throw new Error('db.upsertShared() requires an id')
    const opts = groupIdOrOptions && typeof groupIdOrOptions === 'object' ? groupIdOrOptions : legacyOptions || {}
    const groupId = typeof groupIdOrOptions === 'string' && groupIdOrOptions ? groupIdOrOptions : opts.groupId
    const params = { collection: tableName, data: _linked.strip(tableName, data), id }
    if (groupId) params.groupId = groupId
    if (opts.expiresAt) params.expiresAt = opts.expiresAt
    if (opts.visibleTo) params.visibleTo = opts.visibleTo
    if (opts.writableBy) params.writableBy = opts.writableBy
    if (opts.writableFields) params.writableFields = opts.writableFields
    return apiCall('upsertShared', params)
  },

  async count(tableName, filters = {}) {
    filters = readShape(filters).filters
    const { count } = await apiCall('count', { collection: tableName, filters })
    return count
  },

  async countShared(tableName, filters = {}) {
    filters = readShape(filters).filters
    const { count } = await apiCall('countShared', { collection: tableName, filters })
    return count
  },

  async sum(tableName, field, filters = {}) {
    filters = readShape(filters).filters
    const { value } = await apiCall('sum', { collection: tableName, field, filters })
    return value
  },

  async sumShared(tableName, field, filters = {}) {
    filters = readShape(filters).filters
    const { value } = await apiCall('sumShared', { collection: tableName, field, filters })
    return value
  },

  async avg(tableName, field, filters = {}) {
    filters = readShape(filters).filters
    const { value } = await apiCall('avg', { collection: tableName, field, filters })
    return value
  },

  async avgShared(tableName, field, filters = {}) {
    filters = readShape(filters).filters
    const { value } = await apiCall('avgShared', { collection: tableName, field, filters })
    return value
  },

  async groupBy(tableName, groupField, options = {}) {
    return _groupBy('groupBy', tableName, groupField, options)
  },

  async groupByShared(tableName, groupField, options = {}) {
    return _groupBy('groupByShared', tableName, groupField, options)
  },

  async search(tableName, query, options = {}) {
    return apiCall('search', {
      collection: tableName,
      query,
      fields: options.fields,
      limit: options.limit,
      offset: options.offset,
      order: options.order,
    })
  },

  async searchShared(tableName, query, options = {}) {
    return apiCall('searchShared', {
      collection: tableName,
      query,
      fields: options.fields,
      limit: options.limit,
      offset: options.offset,
      order: options.order,
    })
  },

  async increment(tableName, id, field, by = 1, options) {
    _noExpect('increment', by)
    _noExpect('increment', options)
    return apiCall('increment', { collection: tableName, id, field, by })
  },

  async incrementShared(tableName, id, field, by = 1, options) {
    if (expectArg(by) !== undefined && options === undefined) {
      options = by
      by = typeof options.by === 'number' ? options.by : 1
    }
    const params = { collection: tableName, id, field, by }
    const expect = expectArg(options)
    if (expect !== undefined) params.expect = expect
    return apiCall('incrementShared', params)
  },

  async migrateSharedToGroup() {
    return { results: [] }
  },

  subscribe(tableName, callback) {
    return _subscribeAppData(tableName, callback)
  },

  subscribeShared(tableName, callback) {
    return _subscribeAppData(tableName, callback)
  },
}
