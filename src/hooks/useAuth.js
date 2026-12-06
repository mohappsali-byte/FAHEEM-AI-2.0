import { useEffect, useState } from 'react'
import { auth } from '../lib/auth'

export function useAuth() {
  const [user, setUser] = useState(() => auth.getCurrentUser())
  const [loading, setLoading] = useState(() => !auth.isAuthReady())

  useEffect(() => {
    const off = auth.onAuthChange((u) => {
      setUser(u)
      setLoading(!auth.isAuthReady())
    })
    void auth.initAuth().then(() => {
      setUser(auth.getCurrentUser())
      setLoading(false)
    })
    return () => {
      if (typeof off === 'function') off()
    }
  }, [])

  return {
    user,
    loading,
    signedIn: !!user && auth.isAuthenticated(),
    isTeacher: auth.isTeacher(),
    isAdminOwner: auth.isAdminOwner(),
    isOwner: auth.isAppOwner(),
    signIn: (opts) => auth.signIn(opts),
    signInTeacher: (code) => auth.signInTeacher(code),
    signOut: () => auth.signOut(),
    openAccount: () => auth.signIn(),
  }
}
