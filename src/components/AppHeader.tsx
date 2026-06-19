import {
  Header,
  HeaderContainer,
  HeaderName,
  HeaderNavigation,
  HeaderMenuItem,
  SkipToContent,
} from '@carbon/react'
import { useBench, type Page } from '../state/store'

const NAV: Array<[string, Page]> = [
  ['Configure', 'configure'],
  ['Run', 'run'],
  ['Dashboard', 'dashboard'],
  ['Saved runs', 'history'],
]

export default function AppHeader() {
  const { page, setPage } = useBench()
  return (
    <HeaderContainer
      render={() => (
        <Header aria-label="ModelBench — LLM benchmarking">
          <SkipToContent />
          <HeaderName prefix="IBM" href="#" onClick={(e) => e.preventDefault()}>
            ModelBench
          </HeaderName>
          <HeaderNavigation aria-label="ModelBench sections">
            {NAV.map(([label, p]) => (
              <HeaderMenuItem
                key={p}
                isActive={page === p}
                aria-current={page === p ? 'page' : undefined}
                href="#"
                onClick={(e) => {
                  e.preventDefault()
                  setPage(p)
                }}
              >
                {label}
              </HeaderMenuItem>
            ))}
          </HeaderNavigation>
        </Header>
      )}
    />
  )
}
