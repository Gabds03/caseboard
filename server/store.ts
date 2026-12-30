import { DatabaseSync } from 'node:sqlite'
import {
  caseRow, detail, status, transitions,
  type Change, type Detail, type NewCase, type Page, type Query, type Status,
} from '../shared/cases.ts'

type Outcome =
  | { ok: true; item: Detail }
  | { ok: false; code: 404 | 409; message: string }

export function openStore(path: string) {
  const db = new DatabaseSync(path)
  db.exec(`
    PRAGMA busy_timeout = 3000;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS cases (
      id INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      requester TEXT NOT NULL,
      description TEXT NOT NULL,
      priority TEXT NOT NULL,
      status TEXT NOT NULL,
      version INTEGER NOT NULL CHECK (version > 0),
      created TEXT NOT NULL,
      updated TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS events (
      case_id INTEGER NOT NULL REFERENCES cases(id),
      version INTEGER NOT NULL,
      status TEXT NOT NULL,
      at TEXT NOT NULL,
      PRIMARY KEY (case_id, version)
    ) STRICT;
    CREATE INDEX IF NOT EXISTS by_recency ON cases(updated DESC, id DESC);
  `)

  function transaction<T>(mode: 'read' | 'write', action: () => T): T {
    db.exec(mode === 'write' ? 'BEGIN IMMEDIATE' : 'BEGIN')
    try {
      const result = action()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  const find = db.prepare('SELECT * FROM cases WHERE id = ?')
  const history = db.prepare('SELECT status, at FROM events WHERE case_id = ? ORDER BY version')
  const log = db.prepare('INSERT INTO events (case_id, version, status, at) VALUES (?, ?, ?, ?)')
  const insert = db.prepare(`
    INSERT INTO cases (title, requester, description, priority, status, version, created, updated)
    VALUES (?, ?, ?, ?, 'New', 1, ?, ?)
  `)
  const update = db.prepare('UPDATE cases SET status = ?, updated = ?, version = version + 1 WHERE id = ?')

  function read(id: number): Detail | undefined {
    const row = find.get(id)
    if (row) return detail.parse({ ...row, history: history.all(id) })
  }

  function add(draft: NewCase, at: string): number {
    const result = insert.run(draft.title, draft.requester, draft.description, draft.priority, at, at)
    const id = Number(result.lastInsertRowid)
    log.run(id, 1, 'New', at)
    return id
  }

  function move(id: number, version: number, next: Status, at: string) {
    update.run(next, at, id)
    log.run(id, version + 1, next, at)
  }

  // Status counts share the search and priority filters, so switching tabs is predictable.
  const filter = `
    WHERE (? IS NULL OR priority = ?)
      AND (instr(lower(title), lower(?)) > 0 OR instr(lower(requester), lower(?)) > 0)
  `
  const count = db.prepare(`SELECT status, count(*) AS n FROM cases ${filter} GROUP BY status`)
  const select = db.prepare(`
    SELECT * FROM cases ${filter} AND (? IS NULL OR status = ?)
    ORDER BY updated DESC, id DESC LIMIT ? OFFSET ?
  `)

  return {
    close() { db.close() },
    get(id: number) { return transaction('read', () => read(id)) },
    list(query: Query): Page {
      return transaction('read', () => {
        const priority = query.priority ?? null
        const args = [priority, priority, query.q, query.q]
        const counts: Page['counts'] = { New: 0, 'In progress': 0, Waiting: 0, Resolved: 0 }
        for (const row of count.all(...args)) {
          counts[status.parse(row['status'])] = Number(row['n'])
        }
        const selected = query.status ?? null
        const total = selected ? counts[selected] : Object.values(counts).reduce((sum, n) => sum + n, 0)
        const rows = select.all(...args, selected, selected, query.size, (query.page - 1) * query.size)
        return { items: rows.map(row => caseRow.parse(row)), counts, total }
      })
    },
    create(draft: NewCase): Detail {
      return transaction('write', () => {
        const id = add(draft, new Date().toISOString())
        return detail.parse(read(id))
      })
    },
    change(id: number, change: Change): Outcome {
      return transaction('write', () => {
        const current = find.get(id)
        if (!current) return { ok: false, code: 404, message: 'Case not found.' }
        const item = caseRow.parse(current)
        if (item.version !== change.version) {
          return { ok: false, code: 409, message: 'This case changed elsewhere. Reload it before trying again.' }
        }
        if (!transitions[item.status].includes(change.status)) {
          return { ok: false, code: 409, message: `Cannot move from ${item.status} to ${change.status}.` }
        }
        move(id, item.version, change.status, new Date().toISOString())
        return { ok: true, item: detail.parse(read(id)) }
      })
    },
    seed(fixtures: readonly { draft: NewCase; steps: readonly Status[] }[]) {
      transaction('write', () => {
        if (db.prepare('SELECT 1 FROM cases LIMIT 1').get()) return
        const now = Date.now()
        fixtures.forEach(({ draft, steps }, index) => {
          const updated = now - (index + 1) * 18 * 60_000
          const date = (hours: number) => new Date(updated - hours * 3_600_000).toISOString()
          const id = add(draft, date(steps.length))
          let current: Status = 'New'
          steps.forEach((next, version) => {
            if (!transitions[current].includes(next)) throw new Error('Invalid fixture transition')
            move(id, version + 1, next, date(steps.length - version - 1))
            current = next
          })
        })
      })
    },
  }
}
