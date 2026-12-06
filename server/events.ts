import type { Request, Response } from 'express'
import { resolveActor, type ActorUser } from './auth.js'

interface SseClient {
  id: number
  res: Response
  actor: ActorUser | null
}

let nextClientId = 1
const clients = new Set<SseClient>()

const PUBLIC_COLLECTIONS = new Set(['texts_easy', 'texts_medium', 'texts_hard'])

function canReceiveEvent(
  actor: ActorUser | null,
  collection: string,
  ownerId?: string | null,
  isPrivatePractice?: boolean,
): boolean {
  if (PUBLIC_COLLECTIONS.has(collection)) return true
  if (!actor) return false
  if (isPrivatePractice) {
    return !!ownerId && ownerId === actor.id && actor.kind !== 'teacher'
  }
  if (actor.kind === 'teacher') return true
  if (collection === 'students') return false
  if (collection === 'enrollments' || collection === 'attempts' || collection === 'assignments' || collection === 'reports') {
    return !!ownerId && ownerId === actor.id
  }
  return false
}

export function emitDbEvent(payload: {
  collection: string
  type: 'INSERT' | 'UPDATE' | 'DELETE'
  data: Record<string, unknown>
  ownerId?: string | null
  isPrivatePractice?: boolean
}): void {
  const isPrivate = Boolean(payload.isPrivatePractice || payload.data?.mode === 'practice')
  const frame = `event: db\ndata: ${JSON.stringify({
    collection: payload.collection,
    type: payload.type,
    data: payload.data,
  })}\n\n`

  for (const client of [...clients]) {
    if (!canReceiveEvent(client.actor, payload.collection, payload.ownerId, isPrivate)) continue
    try {
      client.res.write(frame)
    } catch {
      clients.delete(client)
    }
  }
}

export async function sseEventsHandler(req: Request, res: Response): Promise<void> {
  const actor = await resolveActor(req)

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
  res.setHeader('Cache-Control', 'no-cache, no-transform')
  res.setHeader('Connection', 'keep-alive')
  res.setHeader('X-Accel-Buffering', 'no')
  res.flushHeaders?.()

  const client: SseClient = { id: nextClientId++, res, actor }
  clients.add(client)

  res.write(': connected\n\n')

  const keepAlive = setInterval(() => {
    try {
      res.write(': ping\n\n')
    } catch {
      clearInterval(keepAlive)
      clients.delete(client)
    }
  }, 25_000)

  req.on('close', () => {
    clearInterval(keepAlive)
    clients.delete(client)
  })
}
