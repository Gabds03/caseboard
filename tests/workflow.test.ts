import test from 'node:test'
import assert from 'node:assert/strict'
import { changeStatus, createCase, listQuery, status, transitions } from '../shared/cases.ts'

test('only the supported moves are offered, including reopening', () => {
  assert.deepEqual(transitions.New, ['In progress'])
  assert.deepEqual(transitions['In progress'], ['Waiting', 'Resolved'])
  assert.deepEqual(transitions.Waiting, ['In progress', 'Resolved'])
  assert.deepEqual(transitions.Resolved, ['In progress'])
  for (const current of status.options) {
    assert.ok(!transitions[current].includes(current))
  }
})

test('input contracts trim text and reject extra fields and unsafe coercions', () => {
  const draft = { title: '  Login  ', requester: 'Jo', description: 'Help', priority: 'High' }
  assert.equal(createCase.parse(draft).title, 'Login')
  assert.throws(() => createCase.parse({ ...draft, title: '   ' }))
  assert.throws(() => createCase.parse({ ...draft, status: 'Resolved' }))
  assert.throws(() => changeStatus.parse({ status: 'Waiting', version: '2' }))
  for (const page of ['0', '1e2', '3.5', ['2'], '9999999999999999999']) {
    assert.throws(() => listQuery.parse({ page }))
  }
  assert.throws(() => listQuery.parse({ size: '51' }))
})
