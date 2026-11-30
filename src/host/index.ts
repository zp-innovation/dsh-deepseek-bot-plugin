import type { Context } from '@deepseek-ai/cordis'
import { BotControlStore } from './store.ts'
import { BotOrchestrator } from './orchestrator.ts'
import type { ProjectMemoryRecord, StartRunInput, UpsertBotInput } from '../shared/types.ts'

export const name = 'deepseek-bot'
export const inject = ['connection']

export type Config = Record<never, never>

const BASE_API = '/api/deepseek-bot'

function jsonOk<T>(value: T): Response {
  return Response.json({ ok: true, value })
}

function jsonErr(message: string, status = 400): Response {
  return Response.json({ ok: false, error: { message } }, { status })
}

async function readJsonBody<T>(request: Request): Promise<T> {
  const ct = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
  if (ct && ct !== 'application/json') {
    throw new Error('Content-Type must be application/json')
  }
  return (await request.json()) as T
}

export function apply(ctx: Context): void {
  const homePaths = ctx.get('homePaths' as never) as { home?: string } | undefined
  const store = new BotControlStore(homePaths?.home)
  const orchestrator = new BotOrchestrator(ctx, store)

  ctx.effect(() => orchestrator.startWatchdog(1000), 'deepseek-bot timeout watchdog')

  const snap = async () => store.snapshot(await orchestrator.getEngineStatus(), orchestrator.getLiveChats())

  const registerRoute = (
    routePath: string,
    methods: Array<'GET' | 'POST'>,
    handler: (req: Request) => Promise<Response> | Response,
  ): void => {
    ctx.effect(
      () =>
        (ctx as any).connection.fetch.register({
          path: routePath,
          methods,
          requestBody: 'buffered',
          fetch: async (req: Request) => {
            try {
              return await handler(req)
            } catch (error) {
              const msg = error instanceof Error ? error.message : String(error)
              return jsonErr(msg, 400)
            }
          },
        }),
      `deepseek-bot route ${routePath}`,
    )
  }

  registerRoute(`${BASE_API}/snapshot`, ['GET'], async () => {
    return jsonOk(await snap())
  })

  registerRoute(`${BASE_API}/bots/upsert`, ['POST'], async (req) => {
    const body = await readJsonBody<UpsertBotInput>(req)
    const bot = store.upsertBot(body)
    return jsonOk({ bot, snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/bots/delete`, ['POST'], async (req) => {
    const body = await readJsonBody<{ id: string }>(req)
    if (!body?.id) throw new Error('缺少 Bot id')
    store.deleteBot(body.id)
    return jsonOk({ snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/runs/start`, ['POST'], async (req) => {
    const body = await readJsonBody<StartRunInput>(req)
    const run = await orchestrator.startRun(body)
    return jsonOk({ run, snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/runs/cancel`, ['POST'], async (req) => {
    const body = await readJsonBody<{ runId: string }>(req)
    if (!body?.runId) throw new Error('缺少 runId')
    const run = orchestrator.cancelRun(body.runId)
    return jsonOk({ run, snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/tasks/retry`, ['POST'], async (req) => {
    const body = await readJsonBody<{ taskId: string }>(req)
    if (!body?.taskId) throw new Error('缺少 taskId')
    const task = await orchestrator.retryTask(body.taskId)
    return jsonOk({ task, snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/tasks/reassign`, ['POST'], async (req) => {
    const body = await readJsonBody<{ taskId: string; targetBotId: string }>(req)
    if (!body?.taskId || !body?.targetBotId) throw new Error('缺少 taskId 或 targetBotId')
    const task = await orchestrator.reassignTask(body.taskId, body.targetBotId)
    return jsonOk({ task, snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/tasks/approve`, ['POST'], async (req) => {
    const body = await readJsonBody<{ taskId: string }>(req)
    if (!body?.taskId) throw new Error('缺少 taskId')
    const task = await orchestrator.approveTask(body.taskId)
    return jsonOk({ task, snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/tasks/reject`, ['POST'], async (req) => {
    const body = await readJsonBody<{ taskId: string; feedback?: string }>(req)
    if (!body?.taskId) throw new Error('缺少 taskId')
    const task = await orchestrator.rejectTask(body.taskId, body.feedback)
    return jsonOk({ task, snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/tasks/merge-worktree`, ['POST'], async (req) => {
    const body = await readJsonBody<{ taskId: string }>(req)
    if (!body?.taskId) throw new Error('缺少 taskId')
    const res = orchestrator.mergeWorktree(body.taskId)
    return jsonOk({ ...res, snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/tasks/cleanup-worktree`, ['POST'], async (req) => {
    const body = await readJsonBody<{ taskId: string }>(req)
    if (!body?.taskId) throw new Error('缺少 taskId')
    const res = orchestrator.cleanupWorktree(body.taskId)
    return jsonOk({ ...res, snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/chat/send`, ['POST'], async (req) => {
    const body = await readJsonBody<{ botId: string; message: string; cwd?: string }>(req)
    if (!body?.botId || !body?.message) throw new Error('缺少 botId 或 message')
    const res = await orchestrator.chatWithBot(body.botId, body.message, body.cwd)
    return jsonOk({ reply: res.reply, ...(res.dispatchedRun ? { dispatchedRun: res.dispatchedRun } : {}), snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/chat/abort`, ['POST'], async (req) => {
    const body = await readJsonBody<{ botId: string }>(req)
    if (!body?.botId) throw new Error('缺少 botId')
    const aborted = orchestrator.abortBotChat(body.botId)
    return jsonOk({ aborted, snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/chat/clear`, ['POST'], async (req) => {
    const body = await readJsonBody<{ botId: string }>(req)
    if (!body?.botId) throw new Error('缺少 botId')
    store.clearBotChat(body.botId)
    return jsonOk({ snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/memory/upsert`, ['POST'], async (req) => {
    const body = await readJsonBody<{
      cwd: string
      architectureNotes?: string
      completedMilestones?: string[]
      openIssues?: string[]
    }>(req)
    if (!body?.cwd) throw new Error('缺少 cwd')
    const memory: ProjectMemoryRecord = store.upsertProjectMemory(body.cwd, {
      architectureNotes: body.architectureNotes,
      completedMilestones: body.completedMilestones,
      openIssues: body.openIssues,
    })
    return jsonOk({ memory, snapshot: await snap() })
  })

  registerRoute(`${BASE_API}/events/clear`, ['POST'], async () => {
    store.clearEvents()
    return jsonOk({ snapshot: await snap() })
  })
}
