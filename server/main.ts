import { mkdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import express from 'express'
import { createApp } from './app.ts'
import { openStore } from './store.ts'
import { fixtures } from './fixtures.ts'

const root = resolve(import.meta.dirname, '..')
const data = resolve(root, 'data')
mkdirSync(data, { recursive: true })
const store = openStore(resolve(data, 'caseboard.sqlite'))
store.seed(fixtures)

const app = createApp(store)
const dist = resolve(root, 'dist')
if (existsSync(resolve(dist, 'index.html'))) {
  app.use(express.static(dist))
} else {
  app.get('/', (_req, res) => res.send('Run npm run build for the client or npm run dev for Vite.'))
}

const port = 3070
const server = app.listen(port, '127.0.0.1', () => {
  console.log(`Caseboard listening at http://127.0.0.1:${port}`)
})
server.on('close', () => store.close())
process.once('SIGINT', () => server.close())
process.once('SIGTERM', () => server.close())
