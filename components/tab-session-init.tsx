'use client'

// Importing the module is the whole point: it patches fetch at module scope, which
// happens during import and therefore before any component's effects run. Mounted
// at the root so the login page is covered too.
import '@/lib/tab-session-client'

export default function TabSessionInit() {
  return null
}
