import { BenchProvider, useBench } from './state/store'
import AppHeader from './components/AppHeader'
import ConfigurePage from './pages/ConfigurePage'
import RunPage from './pages/RunPage'
import DashboardPage from './pages/DashboardPage'
import HistoryPage from './pages/HistoryPage'

function Shell() {
  const { page } = useBench()
  return (
    <>
      <AppHeader />
      <main className="app-main">
        {page === 'configure' && <ConfigurePage />}
        {page === 'run' && <RunPage />}
        {page === 'dashboard' && <DashboardPage />}
        {page === 'history' && <HistoryPage />}
      </main>
    </>
  )
}

export default function App() {
  return (
    <BenchProvider>
      <Shell />
    </BenchProvider>
  )
}
