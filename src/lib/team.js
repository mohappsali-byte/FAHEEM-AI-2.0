/**
 * Student & team account management helper for FAHEEM AI.
 * Routes all operations to the Express `/api/student-auth/*` endpoints.
 */

import { getHeaders } from './_headers'
import { getAnonymousId } from './user'
import { auth, adoptSession } from './auth'
import { signOutFirebase } from './firebase'
import { sdkFetch } from './_fetch'
import { throwFromResponse } from './_errors'

const API_BASE = import.meta.env.VITE_API_BASE || ''
const BULK_TIMEOUT_MS = 180_000

async function teamAction(action, params = {}, { timeoutMs } = {}) {
  const res = await sdkFetch(
    `${API_BASE}/api/student-auth/action`,
    {
      method: 'POST',
      headers: getHeaders(),
      credentials: 'include',
      body: JSON.stringify({ action, ...params }),
    },
    { timeoutMs, route: 'student-auth' },
  )
  if (!res.ok) {
    await throwFromResponse(res, 'Auth request failed', 'student-auth')
  }
  return res.json().catch(() => ({}))
}

async function applySession(data) {
  // Ensure any residual Firebase teacher session is cleared before adopting a student account
  await signOutFirebase()
  if (data?.token && data?.user) {
    data.user.token = data.token
    try {
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('__faheem_sess_token', data.token)
      }
    } catch {}
  }
  adoptSession(data?.user || null)
  return {
    user: data?.user,
    role: data?.member?.role ?? data?.user?.role ?? null,
    list: data?.member?.list ?? data?.user?.list ?? 'users',
  }
}

export const team = {
  async acceptInvite({ code, password, displayName, handle } = {}) {
    const anonymousId = getAnonymousId()
    const data = await teamAction('acceptInvite', { code, password, displayName, handle, anonymousId })
    return applySession(data)
  },

  async inviteInfo(code) {
    return teamAction('inviteInfo', { code })
  },

  async login({ handle, password } = {}) {
    const res = await sdkFetch(
      `${API_BASE}/api/student-auth/login`,
      {
        method: 'POST',
        headers: getHeaders(),
        credentials: 'include',
        body: JSON.stringify({ handle, password }),
      },
      { route: 'student-auth/login' },
    )
    if (!res.ok) {
      await throwFromResponse(res, 'Login failed', 'student-auth/login')
    }
    const data = await res.json()
    return applySession(data)
  },

  async requestAccess({ handle, password, displayName } = {}) {
    return teamAction('requestAccess', { handle, password, displayName })
  },

  async signUp({ handle, password, displayName, role } = {}) {
    const res = await sdkFetch(
      `${API_BASE}/api/student-auth/signup`,
      {
        method: 'POST',
        headers: getHeaders(),
        credentials: 'include',
        body: JSON.stringify({ handle, password, displayName, role }),
      },
      { route: 'student-auth/signup' },
    )
    if (!res.ok) {
      await throwFromResponse(res, 'Sign-up failed', 'student-auth/signup')
    }
    const data = await res.json()
    if (data.pending) return { pending: true }
    return applySession(data)
  },

  async config() {
    const res = await sdkFetch(
      `${API_BASE}/api/student-auth/config`,
      {
        method: 'GET',
        headers: getHeaders(),
        credentials: 'include',
      },
      { route: 'student-auth/config' },
    )
    if (!res.ok) {
      await throwFromResponse(res, 'Config request failed', 'student-auth/config')
    }
    return res.json()
  },

  async setSignup({ signup, signupRoles, defaultRole, keep } = {}) {
    return teamAction('setSignup', { signup, signupRoles, defaultRole, keep })
  },

  async usersGroupId() {
    const data = await teamAction('usersGroupId')
    return data.groupId
  },

  async seatUsage() {
    return teamAction('seatUsage')
  },

  async moveToList(userId, list, role) {
    return teamAction('moveToList', { userId, list, role })
  },

  async getUsersPowers() {
    const data = await teamAction('getRoleAccess', { list: 'users' })
    return data.teamPowers || {}
  },

  async setUsersPowers(role, powers) {
    return teamAction('setRolePowers', { list: 'users', role, powers })
  },

  async setLoginConfig({ pin, memberPicker, loginName } = {}) {
    return teamAction('setLoginConfig', { pin, memberPicker, loginName })
  },

  async loginRoster() {
    return teamAction('loginRoster')
  },

  logout() {
    return auth.signOut()
  },

  async signIn(options = {}) {
    const { openTeamLogin } = await import('../components/TeamLogin.jsx')
    return openTeamLogin(options)
  },

  async openAdmin(options) {
    const { openTeamAdmin } = await import('../components/TeamAdmin.jsx')
    const roles = Array.isArray(options?.roles) ? options.roles : undefined
    const userRoles = Array.isArray(options?.userRoles) ? options.userRoles : undefined
    const labels = options?.labels && typeof options.labels === 'object' ? options.labels : undefined
    return openTeamAdmin({ roles, userRoles, labels })
  },

  async canManage({ list } = {}) {
    const data = await teamAction('canManage', { list })
    return data.canManage === true
  },

  async groupId() {
    const data = await teamAction('teamGroupId')
    return data.groupId
  },

  async currentMember() {
    const data = await teamAction('currentMember')
    return data.member ?? null
  },

  async changePassword(currentPassword, newPassword) {
    return teamAction('changePassword', { currentPassword, newPassword })
  },

  async createInvite({ handle, role, label, expiresIn, list } = {}) {
    return teamAction('createInvite', { handle, role, label, expiresIn, list })
  },

  async createMember({ handle, password, role, displayName, list } = {}) {
    return teamAction('createMember', { handle, password, role, displayName, list })
  },

  async bulkCreateMembers(rows, { list } = {}) {
    return teamAction('bulkCreateMembers', { rows, list }, { timeoutMs: BULK_TIMEOUT_MS })
  },

  async setSelfSignup(enabled) {
    return teamAction('setSelfSignup', { enabled })
  },

  async listPending({ list } = {}) {
    const data = await teamAction('listPending', { list })
    return data.pending || []
  },

  async approveMember(userId, role, list) {
    return teamAction('approveMember', { userId, role, list })
  },

  async rejectMember(userId) {
    return teamAction('rejectMember', { userId })
  },

  async rejectAllPending({ list } = {}) {
    return teamAction('rejectAllPending', { list })
  },

  async listInvites() {
    const data = await teamAction('listInvites')
    return data.invites || []
  },

  async listInvitesPage({ pageSize, cursor, list } = {}) {
    const data = await teamAction('listInvites', { pageSize, cursor, list })
    return { invites: data.invites || [], hasMore: !!data.hasMore, nextCursor: data.nextCursor ?? null }
  },

  async revokeInvite(code) {
    return teamAction('revokeInvite', { code })
  },

  async listMembers({ list } = {}) {
    const data = await teamAction('listMembers', { list })
    return data.members || []
  },

  async listMembersPage({ pageSize, cursor, list } = {}) {
    const data = await teamAction('listMembers', { pageSize, cursor, list })
    return { members: data.members || [], hasMore: !!data.hasMore, nextCursor: data.nextCursor ?? null }
  },

  async setRole(userId, role) {
    return teamAction('setRole', { userId, role })
  },

  async getRoleAccess() {
    const data = await teamAction('getRoleAccess')
    return data.adminRoles || []
  },

  async setRoleAccess(role, admin) {
    return teamAction('setRoleAccess', { role, admin })
  },

  async getRolePowers() {
    const data = await teamAction('getRoleAccess')
    return { adminRoles: data.adminRoles || [], powers: data.powers || {}, codePowers: data.codePowers || {} }
  },

  async setRolePowers(role, powers) {
    return teamAction('setRolePowers', { role, powers })
  },

  async syncRoles(roles) {
    return teamAction('syncRoles', { roles })
  },

  async disableMember(userId) {
    return teamAction('setStatus', { userId, status: 'disabled' })
  },

  async enableMember(userId) {
    return teamAction('setStatus', { userId, status: 'active' })
  },

  async deleteMember(userId) {
    return teamAction('deleteMember', { userId })
  },

  async resetPassword(userId, newPassword) {
    return teamAction('resetPassword', { userId, newPassword })
  },
}
