import { useEffect, useState } from 'react'
import { auth } from '../lib/auth'

export function useAuth() {
  const [user, setUser] = useState(() => auth.getCurrentUser())

  useEffect(() => {
    const off = auth.onAuthChange((u) => setUser(u))
    return () => { if (typeof off === 'function') off() }
  }, [])

  return {
    user,
    signedIn: !!user && auth.isAuthenticated(),
    signIn: () => auth.signIn(),
    openAccount: () => auth.signIn(),
  }
}
