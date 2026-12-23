'use client'

import { signIn } from 'next-auth/react'

/**
 * The browser's list of signed-in accounts.
 *
 * Held in localStorage so every tab sees the same set - switching is browser-wide
 * by design. Only one account is ever active; switching re-signs-in through Auth.js
 * and replaces the session cookie, so the UI and the server never disagree about
 * who is acting.
 *
 * The tokens here are as powerful as a password, and localStorage is readable by
 * JavaScript, so each one is revocable server-side and expires after 30 days.
 */

const KEY = 'ap.accounts'

export interface StoredAccount {
  userId:   string
  email:    string
  name:     string
  username: string | null
  image:    string | null
  token:    string
}

export function listAccounts(): StoredAccount[] {
  try {
    const raw = localStorage.getItem(KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed : []
  } catch { return [] }
}

function save(accounts: StoredAccount[]) {
  try { localStorage.setItem(KEY, JSON.stringify(accounts)) } catch {}
}

/**
 * Record the account that just signed in. Called after every sign-in, so the list
 * builds up naturally rather than needing a separate "add account" step.
 */
export async function rememberCurrentAccount(): Promise<void> {
  try {
    const res = await fetch('/api/auth/switch-token', { method: 'POST' })
    if (!res.ok) return
    const { token, account } = await res.json()
    if (!token || !account?.userId) return

    // Replace any existing entry for this user: the newest token wins, and an
    // account cannot appear twice in the list.
    const rest = listAccounts().filter((a) => a.userId !== account.userId)
    save([...rest, { ...account, token }])
  } catch { /* the switcher is a convenience; never block a sign-in for it */ }
}

/** Sign in as a stored account. Resolves false if its token has been revoked. */
export async function switchToAccount(userId: string): Promise<boolean> {
  const account = listAccounts().find((a) => a.userId === userId)
  if (!account) return false

  const res = await signIn('switch', { token: account.token, redirect: false })
  if (res?.error) {
    // Expired or revoked server-side - drop it so the list stays honest.
    forgetAccount(userId)
    return false
  }
  return true
}

/** Remove an account from the switcher and revoke its token server-side. */
export function forgetAccount(userId: string): void {
  const account = listAccounts().find((a) => a.userId === userId)
  save(listAccounts().filter((a) => a.userId !== userId))
  if (account?.token) {
    fetch('/api/auth/switch-token', {
      method:  'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ token: account.token }),
    }).catch(() => {})
  }
}
