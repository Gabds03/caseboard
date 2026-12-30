import { z } from 'zod'

export const status = z.enum(['New', 'In progress', 'Waiting', 'Resolved'])
export const priority = z.enum(['Low', 'Normal', 'High', 'Urgent'])
export type Status = z.infer<typeof status>
export type Priority = z.infer<typeof priority>

export const transitions: Record<Status, readonly Status[]> = {
  New: ['In progress'],
  'In progress': ['Waiting', 'Resolved'],
  Waiting: ['In progress', 'Resolved'],
  Resolved: ['In progress'],
}

const positiveId = z.int().positive()
const text = (max: number) => z.string().trim().min(1).max(max)
export const createCase = z.strictObject({
  title: text(100),
  requester: text(60),
  description: text(2000),
  priority,
})
export type NewCase = z.infer<typeof createCase>

export const changeStatus = z.strictObject({ status, version: positiveId })
export type Change = z.infer<typeof changeStatus>

const numeric = z.string().regex(/^[1-9]\d*$/).pipe(z.coerce.number())
export const caseId = numeric.pipe(positiveId)
export const listQuery = z.strictObject({
  q: z.string().trim().max(100).default(''),
  status: status.optional(),
  priority: priority.optional(),
  page: numeric.pipe(z.int().min(1).max(1_000_000)).default(1),
  size: numeric.pipe(z.int().min(1).max(50)).default(6),
})
export type Query = z.infer<typeof listQuery>

const timestamp = z.iso.datetime()
export const caseRow = createCase.extend({
  id: positiveId,
  status,
  version: positiveId,
  created: timestamp,
  updated: timestamp,
})
export type Case = z.infer<typeof caseRow>
export const event = z.strictObject({ status, at: timestamp })
export const detail = caseRow.extend({ history: z.array(event).min(1) })
export type Detail = z.infer<typeof detail>
export const page = z.strictObject({
  items: z.array(caseRow),
  total: z.int().nonnegative(),
  counts: z.record(status, z.int().nonnegative()),
})
export type Page = z.infer<typeof page>
export const failure = z.object({ message: z.string() })
