import express, { type ErrorRequestHandler } from 'express'
import { caseId, changeStatus, createCase, listQuery } from '../shared/cases.ts'
import type { openStore } from './store.ts'

export function createApp(store: ReturnType<typeof openStore>) {
  const app = express()
  app.use('/api', express.json({ limit: '16kb' }))
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store')
    next()
  })

  app.get('/api/cases', (req, res) => {
    const query = listQuery.safeParse(req.query)
    if (!query.success) return res.status(400).json({ message: 'Invalid search, filter or page.' })
    res.json(store.list(query.data))
  })

  app.post('/api/cases', (req, res) => {
    const draft = createCase.safeParse(req.body)
    if (!draft.success) return res.status(400).json({ message: 'Check the case title, requester, description and priority.' })
    const item = store.create(draft.data)
    res.location(`/api/cases/${item.id}`).status(201).json(item)
  })

  app.get('/api/cases/:id', (req, res) => {
    const id = caseId.safeParse(req.params.id)
    if (!id.success) return res.status(400).json({ message: 'Invalid case number.' })
    const item = store.get(id.data)
    if (!item) return res.status(404).json({ message: 'Case not found.' })
    res.json(item)
  })

  app.patch('/api/cases/:id', (req, res) => {
    const id = caseId.safeParse(req.params.id)
    const change = changeStatus.safeParse(req.body)
    if (!id.success || !change.success) return res.status(400).json({ message: 'Invalid case number, status or version.' })
    const result = store.change(id.data, change.data)
    if (!result.ok) return res.status(result.code).json({ message: result.message })
    res.json(result.item)
  })

  app.use('/api', (_req, res) => res.status(404).json({ message: 'Endpoint not found.' }))
  const handleError: ErrorRequestHandler = (error: unknown, _req, res, _next) => {
    if (error instanceof URIError || (error instanceof SyntaxError && 'body' in error)) {
      return res.status(400).json({ message: 'Malformed request.' })
    }
    if (error instanceof Error && 'status' in error && error.status === 413) {
      return res.status(413).json({ message: 'Request too large.' })
    }
    console.error(error)
    res.status(500).json({ message: 'Could not process this request.' })
  }
  app.use(handleError)
  return app
}
