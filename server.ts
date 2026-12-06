import fs from 'node:fs'
import path from 'node:path'

// Ensure local environment variables (.env, .env.local) are loaded into process.env
function loadLocalEnv() {
  for (const file of ['.env', '.env.local']) {
    const fullPath = path.join(process.cwd(), file)
    if (fs.existsSync(fullPath)) {
      try {
        if (typeof process.loadEnvFile === 'function') {
          process.loadEnvFile(fullPath)
        }
      } catch {
        try {
          const content = fs.readFileSync(fullPath, 'utf8')
          for (const line of content.split('\n')) {
            const trimmed = line.trim()
            if (!trimmed || trimmed.startsWith('#')) continue
            const eqIdx = trimmed.indexOf('=')
            if (eqIdx > 0) {
              const k = trimmed.slice(0, eqIdx).trim()
              const v = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '')
              if (process.env[k] === undefined) process.env[k] = v
            }
          }
        } catch { /* ignore fallback error */ }
      }
    }
  }
}
loadLocalEnv()

import express from 'express'
import cookieParser from 'cookie-parser'
import { getDb } from './server/db.js'
import { ensureInitialTeacherFromEnv } from './server/teacher-codes.js'
import { createAuthRouter } from './server/routes/auth.js'
import { createDataRouter } from './server/routes/data.js'
import { createEvaluateRouter } from './server/routes/evaluate.js'
import { createAudioRouter } from './server/routes/audio.js'
import { createReportsRouter } from './server/routes/reports.js'
import { sseEventsHandler } from './server/events.js'

const PORT = Number(process.env.PORT || 3000)
const IS_PROD = process.env.NODE_ENV === 'production'

async function startServer() {
  getDb()
  ensureInitialTeacherFromEnv()

  const app = express()
  app.set('trust proxy', 1)
  app.use(cookieParser())
  app.use(express.json({ limit: '10mb' }))

  app.use('/api', createAuthRouter())
  app.use('/api', createDataRouter())
  app.use('/api', createEvaluateRouter())
  app.use('/api', createAudioRouter())
  app.use('/api', createReportsRouter())
  app.get('/api/events', sseEventsHandler)

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found', code: 'NOT_FOUND' })
  })

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  } else {
    const distDir = path.join(process.cwd(), 'dist')
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir))
      app.use((_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'))
      })
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[server] FAHEEM AI listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`)
  })
}

startServer().catch((err) => {
  console.error('[server] Fatal startup error:', err)
  process.exit(1)
})
