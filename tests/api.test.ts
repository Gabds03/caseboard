import { test, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { Server } from 'node:http'
import { createApp } from '../server/app.ts'
import { openStore } from '../server/store.ts'
import { fixtures } from '../server/fixtures.ts'
import { detail, page, failure } from '../shared/cases.ts'

let dir: string
let store: ReturnType<typeof openStore>
let server: Server
let url: string

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'caseboard-'))
  store = openStore(join(dir, 'test.db'))
  server = createApp(store).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  url = `http://127.0.0.1:${address.port}/api/cases`
})

afterEach(async () => {
  server.close()
  await once(server, 'close')
  store.close()
  rmSync(dir, { recursive: true, force: true })
})

const draft = { title: 'Export 100% complete?', requester: 'Mia', description: 'Missing rows', priority: 'High' }
async function send(path: string, method: 'PATCH' | 'POST', body: unknown) {
  return fetch(url + path, {
    method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
}

async function create(title = draft.title) {
  const response = await send('', 'POST', { ...draft, title })
  assert.equal(response.status, 201)
  return detail.parse(await response.json())
}

async function list(query: string) {
  const response = await fetch(url + query)
  assert.equal(response.status, 200)
  return page.parse(await response.json())
}

test('creation, transition and history survive reopening a file-backed database', async () => {
  const item = await create()
  assert.equal(item.status, 'New')
  assert.equal(item.version, 1)
  const response = await send('/1', 'PATCH', { status: 'In progress', version: 1 })
  assert.equal(response.status, 200)
  const saved = detail.parse(await response.json())
  assert.equal(saved.version, 2)
  assert.deepEqual(saved.history.map(e => e.status), ['New', 'In progress'])
  store.close()
  store = openStore(join(dir, 'test.db'))
  assert.deepEqual(store.get(item.id), saved)
})

test('illegal and stale moves leave history untouched', async () => {
  await create()
  const move = (status: string, version: number) => send('/1', 'PATCH', { status, version })
  assert.equal((await move('Resolved', 1)).status, 409)
  assert.equal((await move('In progress', 1)).status, 200)
  assert.equal((await move('Waiting', 1)).status, 409)
  const item = detail.parse(await (await fetch(url + '/1')).json())
  assert.equal(item.history.length, 2)
  assert.equal(item.status, 'In progress')
})

test('one of two competing writes wins', async () => {
  await create()
  await send('/1', 'PATCH', { status: 'In progress', version: 1 })
  const responses = await Promise.all(['Waiting', 'Resolved'].map(status =>
    send('/1', 'PATCH', { status, version: 2 })))
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 409])
  assert.equal(store.get(1)?.history.length, 3)
})

test('a failed history insert rolls back both status and version', async () => {
  const item = await create()
  const db = new DatabaseSync(join(dir, 'test.db'))
  try {
    db.exec(`
      CREATE TRIGGER reject_event BEFORE INSERT ON events
      BEGIN SELECT RAISE(ABORT, 'simulated history failure'); END;
    `)
    assert.throws(() => store.change(item.id, { status: 'In progress', version: 1 }),
      /simulated history failure/)
    assert.deepEqual(store.get(item.id), item)
  } finally {
    db.close()
  }
})

test('seeding is idempotent and preserves later user changes', async () => {
  store.seed(fixtures)
  const initial = await list('')
  assert.equal(initial.total, 18)
  const created = await create()
  store.seed(fixtures)
  assert.equal((await list('')).total, 19)
  assert.deepEqual(store.get(created.id), created)
})

test('filters compose, search treats % literally and pages have stable ordering', async () => {
  const first = await create()
  const second = await create('Export failed')
  await create('Export delayed')
  await send('/3', 'PATCH', { status: 'In progress', version: 1 })
  const query = '?status=New&priority=High&q=export&size=1'
  const one = await list(query)
  assert.equal(one.total, 2)
  assert.equal(one.counts['In progress'], 1)
  assert.equal(one.items[0]?.id, second.id)
  assert.equal((await list(query + '&page=2')).items[0]?.id, first.id)
  assert.equal((await list(query + '&page=3')).items.length, 0)
  assert.equal((await list('?q=%25')).total, 1)
  assert.equal((await list('?priority=Low')).total, 0)
})

test('bad payloads, query and IDs return structured errors without writes', async () => {
  const responses = [
    await send('', 'POST', { ...draft, priority: 'Critical' }),
    await send('', 'POST', { ...draft, id: 7 }),
    await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' }),
    await fetch(url + '?page=1&page=2'),
    await fetch(url + '/-1'),
    await send('/1', 'PATCH', { status: 'Waiting', version: 0 }),
  ]
  for (const response of responses) {
    assert.equal(response.status, 400)
    failure.parse(await response.json())
  }
  assert.equal((await fetch(url + '/12')).status, 404)
  assert.equal((await send('/12', 'PATCH', { status: 'In progress', version: 1 })).status, 404)
  assert.equal((await list('')).total, 0)
})

test('oversized bodies are rejected before a write', async () => {
  const response = await send('', 'POST', { ...draft, description: 'x'.repeat(16_384) })
  assert.equal(response.status, 413)
  failure.parse(await response.json())
  assert.equal((await list('')).total, 0)
})
