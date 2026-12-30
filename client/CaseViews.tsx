import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CalendarDays, Check, ChevronDown, X } from 'lucide-react'
import {
  createCase, priority, transitions, type Case, type Detail, type Status, type Priority,
} from '../shared/cases.ts'
import { api, errorMessage } from './api.ts'

const date = new Intl.DateTimeFormat('en', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const relative = new Intl.RelativeTimeFormat('en', { style: 'narrow' })

function elapsed(timestamp: string) {
  const minutes = Math.floor((Date.now() - Date.parse(timestamp)) / 60_000)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return relative.format(-minutes, 'minute')
  if (minutes < 1440) return relative.format(-Math.floor(minutes / 60), 'hour')
  return relative.format(-Math.floor(minutes / 1440), 'day')
}

function Avatar({ name }: { name: string }) {
  const initials = name.split(/\s+/).slice(0, 2).map(part => part.charAt(0)).join('')
  return <span aria-hidden="true" className="avatar" data-tone={name.charCodeAt(0) % 5}>{initials}</span>
}

function PriorityLabel({ value }: { value: Priority }) {
  return <span className={`priority ${value}`}>
    <span aria-hidden="true"><i /><i /><i /><i /></span>{value}
  </span>
}

function StatusLabel({ value }: { value: Status }) {
  return <span className={`badge ${value.replace(' ', '-')}`}>{value}</span>
}

export function CaseRow({ item, selected, open }: { item: Case; selected: boolean; open: () => void }) {
  return <button className="row" aria-pressed={selected} onClick={open}>
    <span className="row-meta">
      <span>#{item.id}</span>
      <time dateTime={item.updated} title={date.format(new Date(item.updated))}>{elapsed(item.updated)}</time>
    </span>
    <strong>{item.title}</strong>
    <span className="row-meta">
      <span className="person"><Avatar name={item.requester} />{item.requester}</span>
      <PriorityLabel value={item.priority} />
      <StatusLabel value={item.status} />
    </span>
  </button>
}

export function CaseDetails({ id, revision, reload, saving, setSaving }: {
  id: number
  revision: number
  reload: () => void
  saving: boolean
  setSaving: (saving: boolean) => void
}) {
  const [item, setItem] = useState<Detail>()
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setError('')
    api.get(id, controller.signal).then(result => {
      if (!controller.signal.aborted) setItem(result)
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(err))
    })
    return () => controller.abort()
  }, [id, revision])

  async function move(current: Detail, status: Status) {
    setSaving(true)
    setError('')
    try {
      const updated = await api.change(current.id, { status, version: current.version })
      setItem(updated)
      reload()
    } catch (err) {
      setError(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (error) return <div className="empty" role="alert">{error}<button onClick={reload}>Reload case</button></div>
  if (!item) return <div className="empty" role="status">Loading case…</div>

  return <article>
    <div className="detail-top">
      <span>Case #{item.id}</span>
      <label className="change">
        <StatusLabel value={item.status} /><ChevronDown />
        <select aria-label="Change status" value={item.status} disabled={saving}
          onChange={e => {
            const next = transitions[item.status].find(s => s === e.target.value)
            if (next) void move(item, next)
          }}>
          <option disabled>{item.status}</option>
          {transitions[item.status].map(next => <option key={next}>{next}</option>)}
        </select>
      </label>
    </div>
    <h2>{item.title}</h2>
    <div className="metadata">
      <span className="person"><Avatar name={item.requester} />{item.requester}</span>
      <span><CalendarDays />{date.format(new Date(item.created))}</span>
      <PriorityLabel value={item.priority} />
    </div>
    <section className="description">
      <h3>Description</h3>
      <p>{item.description}</p>
    </section>
    <section className="history">
      <h3>Activity</h3>
      <ol>
        {item.history.map((entry, index) => <li key={index}>
          <span className={`marker ${entry.status.replace(' ', '-')}`}>
            {entry.status === 'Resolved' ? <Check /> : <span />}
          </span>
          <span>{index === 0 ? 'Case created' : <>Status changed to <b>{entry.status}</b></>}</span>
          <time dateTime={entry.at}>{date.format(new Date(entry.at))}</time>
        </li>)}
      </ol>
    </section>
  </article>
}

export function NewCaseDialog({ close, created }: { close: () => void; created: (id: number) => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const draft = createCase.safeParse(Object.fromEntries(new FormData(event.currentTarget)))
    if (!draft.success) {
      setError('Enter a title, requester and description. Spaces alone are invalid.')
      return
    }
    setSaving(true)
    setError('')
    try {
      const item = await api.create(draft.data)
      created(item.id)
    } catch (err) {
      setError(errorMessage(err))
      setSaving(false)
    }
  }

  return <dialog ref={dialog} aria-labelledby="new-title" onCancel={e => {
    e.preventDefault()
    if (!saving) close()
  }}>
    <form onSubmit={submit}>
      <div className="detail-top">
        <h2 id="new-title">New case</h2>
        <button type="button" aria-label="Close" disabled={saving} onClick={close}><X /></button>
      </div>
      <label>Title<input name="title" required maxLength={100} autoFocus /></label>
      <label>Requester<input name="requester" required maxLength={60} /></label>
      <label>Priority<select name="priority" defaultValue="Normal">
        {priority.options.map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>Description<textarea name="description" required maxLength={2000} rows={4} /></label>
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={saving}>{saving ? 'Creating…' : 'Create case'}</button>
    </form>
  </dialog>
}
