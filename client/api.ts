import type { z } from 'zod'
import { detail, failure, page, type Change, type NewCase } from '../shared/cases.ts'

async function request<T>(schema: z.ZodType<T>, path: string, init: RequestInit): Promise<T> {
  const response = await fetch('/api/cases' + path, init)
  const body: unknown = await response.json()
  if (!response.ok) throw new Error(failure.parse(body).message)
  return schema.parse(body)
}

function write(path: string, method: 'POST' | 'PATCH', data: NewCase | Change) {
  return request(detail, path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
}

export const api = {
  list(query: string, signal: AbortSignal) {
    return request(page, '?' + query, { signal })
  },
  get(id: number, signal: AbortSignal) {
    return request(detail, '/' + id, { signal })
  },
  create: (draft: NewCase) => write('', 'POST', draft),
  change: (id: number, change: Change) => write('/' + id, 'PATCH', change),
}

export function errorMessage(error: unknown): string {
  if (error instanceof TypeError) return 'Cannot reach the server. Check your connection and try again.'
  if (error instanceof SyntaxError || !(error instanceof Error) || error.name === 'ZodError') {
    return 'Unexpected server response. Try again.'
  }
  return error.message
}
