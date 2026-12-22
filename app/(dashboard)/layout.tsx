import Nav from '@/components/nav'
import { AppStateProvider } from '@/context/app-state-context'
import { BusinessProvider } from '@/context/business-context'

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppStateProvider>
      {/* Without this, every useBusiness() consumer silently received the context's
          default value - an empty list and a no-op setSelectedId - so selecting a
          business did nothing anywhere in the dashboard. */}
      <BusinessProvider>
        <div className="flex min-h-screen flex-col md:flex-row" data-scope="dashboard">
          <Nav />
          <main className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8" style={{ backgroundColor: 'var(--ap-main)', transition: 'background-color 0.25s ease' }}>{children}</main>
        </div>
      </BusinessProvider>
    </AppStateProvider>
  )
}
