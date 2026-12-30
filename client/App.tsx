import { useLayoutEffect, useState } from 'react'
import {
  CheckCircle2, ChevronLeft, ChevronRight, Circle, CircleDashed, Clock3, Inbox,
  Layers, Plus, RefreshCw, Search, X,
} from 'lucide-react'
import { listQuery, priority, status, type Page, type Query, type Status } from '../shared/cases.ts'
import { api, errorMessage } from './api.ts'
import { CaseDetails, CaseRow, NewCaseDialog } from './CaseViews.tsx'

const initial = listQuery.parse({})
const icons = { New: Circle, 'In progress': CircleDashed, Waiting: Clock3, Resolved: CheckCircle2 }

function Navigation({ query, counts, select }: {
  query: Query
  counts: Page['counts'] | undefined
  select: (status: Status | undefined) => void
}) {
  const total = counts && Object.values(counts).reduce((sum, count) => sum + count, 0)
  return <nav aria-label="Case status">
    <button aria-pressed={!query.status} onClick={() => select(undefined)}>
      <Inbox /> All cases <span>{total}</span>
    </button>
    <h2>Status</h2>
    {status.options.map(value => {
      const Icon = icons[value]
      return <button key={value} aria-pressed={query.status === value} onClick={() => select(value)}>
        <Icon className={value.replace(' ', '-')} /> {value} <span>{counts?.[value]}</span>
      </button>
    })}
  </nav>
}

function Filters({ query, update }: { query: Query; update: (filters: Partial<Query>) => void }) {
  return <div className="filters">
    <label className="search">
      <Search />
      <input aria-label="Search cases" type="search" placeholder="Search cases" maxLength={100}
        value={query.q} onChange={e => update({ q: e.target.value })} />
    </label>
    <select aria-label="Filter by priority" value={query.priority ?? ''}
      onChange={e => update({ priority: priority.safeParse(e.target.value).data })}>
      <option value="">All priorities</option>
      {priority.options.map(value => <option key={value}>{value}</option>)}
    </select>
  </div>
}

function Pagination({ query, total, pending, go }: {
  query: Query
  total: number
  pending: boolean
  go: (page: number) => void
}) {
  const offset = (query.page - 1) * query.size
  return <div className="pagination">
    <span>{offset + 1}–{Math.min(offset + query.size, total)} of {total}</span>
    <button aria-label="Previous page" disabled={pending || query.page === 1} onClick={() => go(query.page - 1)}>
      <ChevronLeft />
    </button>
    <button aria-label="Next page" disabled={pending || offset + query.size >= total} onClick={() => go(query.page + 1)}>
      <ChevronRight />
    </button>
  </div>
}

export function App() {
  const [request, setRequest] = useState({ query: initial, delay: 0 })
  const { query } = request
  // Keep the page label and counts tied to the rows currently on screen.
  const [data, setData] = useState<Page & { query: Query }>()
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<number>()
  const [mobileDetail, setMobileDetail] = useState(false)
  const [creating, setCreating] = useState(false)
  const [revision, setRevision] = useState(0)
  const [saving, setSaving] = useState(false)

  function reload() {
    setError('')
    setRequest({ query, delay: 0 })
    setRevision(n => n + 1)
  }

  function update(filters?: Partial<Query>) {
    setRequest({
      query: filters ? { ...query, ...filters, page: 1 } : { ...initial },
      delay: filters?.q !== undefined ? 250 : 0,
    })
    setError('')
  }

  // Cancel the previous timer or fetch as soon as the new input is committed.
  useLayoutEffect(() => {
    const controller = new AbortController()
    async function load() {
      const params = new URLSearchParams({ q: query.q, page: String(query.page), size: String(query.size) })
      if (query.status) params.set('status', query.status)
      if (query.priority) params.set('priority', query.priority)
      try {
        const result = await api.list(params.toString(), controller.signal)
        if (controller.signal.aborted) return
        const lastPage = Math.max(1, Math.ceil(result.total / query.size))
        if (query.page > lastPage) {
          setRequest({ query: { ...query, page: lastPage }, delay: 0 })
          return
        }
        setData({ ...result, query })
        setSelected(id => result.items.some(item => item.id === id) ? id : result.items[0]?.id)
        setError('')
      } catch (err) {
        if (!controller.signal.aborted) setError(errorMessage(err))
      }
    }
    const timer = window.setTimeout(load, request.delay)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query, request])

  return <div className={mobileDetail && selected && !error ? 'workspace viewing' : 'workspace'}>
    <header>
      <div className="brand"><span><Layers /></span>Caseboard</div>
      <button className="refresh" aria-label="Refresh cases" title="Refresh cases" onClick={reload} disabled={saving}>
        <RefreshCw />
      </button>
      <button className="primary" onClick={() => setCreating(true)} disabled={saving}><Plus />New case</button>
    </header>
    <fieldset className="controls" disabled={saving} aria-label="Queue controls">
      <Navigation query={query} counts={data?.counts} select={value => update({ status: value })} />
      <section className="queue" aria-label="Case list">
        <div className="queue-heading">
          <h1>{query.status ?? 'All cases'}</h1>
          <Filters query={query} update={update} />
        </div>
        {error && <div role="alert" className="empty">{error}<button onClick={reload}>Retry</button></div>}
        {!data ? !error && <div role="status" className="empty">Loading cases…</div>
          : !data.total ? !error && <div className="empty"><Inbox />No matching cases
            <button onClick={() => update()}><X />Clear filters</button>
          </div>
          : <>
            <div className="rows">
              {data.items.map(item => <CaseRow key={item.id} item={item} selected={selected === item.id}
                open={() => { setSelected(item.id); setMobileDetail(true) }} />)}
            </div>
            <Pagination query={data.query} total={data.total} pending={data.query !== query || !!error}
              go={page => setRequest({ query: { ...query, page }, delay: 0 })} />
          </>}
      </section>
    </fieldset>
    <main>
      <button className="back" onClick={() => setMobileDetail(false)} disabled={saving}>
        <ChevronLeft />Back to cases
      </button>
      {selected && <CaseDetails key={selected} id={selected} revision={revision}
        reload={reload} saving={saving} setSaving={setSaving} />}
    </main>
    {creating && <NewCaseDialog close={() => setCreating(false)}
      created={id => {
        setCreating(false)
        update()
        setSelected(id)
        setMobileDetail(true)
      }} />}
  </div>
}
