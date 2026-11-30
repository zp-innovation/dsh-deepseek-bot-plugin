import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type {
  BotChatMessage,
  BotProfile,
  EngineStatus,
  LiveChatStream,
  ModelProviderGroup,
  RunRecord,
  StartRunInput,
  TaskRecord,
  TokenUsage,
  WorkspaceOption,
} from '../shared/types.ts'
import {
  DISPATCHER_BOT_ID,
  MASTER_BOT_ID,
  REVIEWER_BOT_ID,
  type BotControlStore,
  type CreateTaskBlueprint,
} from './store.ts'
import { TaskDispatcher } from './dispatcher.ts'
import {
  cleanupTaskWorktree,
  createTaskWorktree,
  detectGitRoot,
  mergeTaskWorktree,
  summarizeWorktreeChanges,
} from './worktree.ts'

type ContentBlock = { type: string; text?: string }

interface ActiveRunControllers {
  masterAbort: AbortController
  taskAborts: Map<string, AbortController>
  preferredBotId?: string
  prePlannedTasks?: CreateTaskBlueprint[]
}

interface ActiveChatController {
  abort: AbortController
  agent?: any
  startedAt: number
}

function deepFreezeValue<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.freeze(v)
    for (const val of Object.values(v as Record<string, unknown>)) deepFreezeValue(val)
  }
  return v
}

function makeUserMessage(text: string) {
  return deepFreezeValue({
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  })
}

function extractStreamText(stream: unknown): string {
  if (!Array.isArray(stream)) return ''
  const parts: string[] = []
  for (const rec of stream) {
    if (!rec || typeof rec !== 'object') continue
    const r = rec as { type?: string; texts?: unknown[]; chunk?: { type?: string; text?: string } }
    if (r.type === 'text-chunks' && Array.isArray(r.texts)) {
      parts.push(r.texts.filter((x): x is string => typeof x === 'string').join(''))
    } else if (r.type === 'chunk' && r.chunk?.type === 'text-delta' && typeof r.chunk.text === 'string') {
      parts.push(r.chunk.text)
    }
  }
  return parts.join('')
}

function extractFinalAssistantBlocks(events: readonly unknown[]): readonly ContentBlock[] | undefined {
  let message: readonly ContentBlock[] | undefined
  const partial: string[] = []
  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue
    const e = ev as { type?: string; data?: { message?: { content?: ContentBlock[] }; stream?: unknown } }
    if (e.type === 'assistant/message') {
      const content = e.data?.message?.content
      if (Array.isArray(content) && content.length > 0) message = content
    }
    if (e.type === 'assistant/message' || e.type === 'assistant/attempt') {
      const text = extractStreamText(e.data?.stream)
      if (text.length > 0) partial.push(text)
    }
  }
  if (message !== undefined) return message
  const joined = partial.join('')
  return joined.length > 0 ? [{ type: 'text', text: joined }] : undefined
}

function extractLiveProgress(
  events: readonly unknown[],
  startOffset = 0,
): { text: string; activity: string; steps: string[] } {
  const slice = events.slice(startOffset)
  const text = blocksToText(extractFinalAssistantBlocks(slice))
  let currentStep = 0
  const steps: string[] = []
  let activeTool: string | undefined
  const callNames = new Map<string, string>()

  for (const ev of slice) {
    if (!ev || typeof ev !== 'object') continue
    const e = ev as { type?: string; data?: Record<string, unknown> }
    if (e.type === 'step/start') {
      const n = Number(e.data?.step)
      if (Number.isFinite(n)) currentStep = n
    } else if (e.type === 'tool/call') {
      const toolName = String(e.data?.name || 'tool')
      const callId = String(e.data?.callId || '')
      if (callId) callNames.set(callId, toolName)
      activeTool = toolName
      steps.push(`执行工具：${toolName}`)
    } else if (e.type === 'tool/result') {
      const msg = e.data?.message as { toolCallId?: string; isError?: boolean } | undefined
      const callId = String(msg?.toolCallId || '')
      const doneName = callNames.get(callId)
      if (doneName && activeTool === doneName) activeTool = undefined
    }
  }

  let activity = ''
  if (activeTool) {
    activity = currentStep > 0
      ? `第 ${currentStep} 步 · 正在调用工具 ${activeTool}...`
      : `正在调用工具 ${activeTool}...`
  } else if (text) {
    activity = currentStep > 0 ? `第 ${currentStep} 步 · 正在生成回复...` : '正在生成回复...'
  } else if (currentStep > 0) {
    activity = `第 ${currentStep} 步 · 正在思考规划...`
  } else {
    activity = '正在连接模型思考...'
  }

  return {
    text,
    activity,
    steps: steps.slice(-6),
  }
}

function extractTokenUsage(events: readonly unknown[], startOffset = 0): TokenUsage {
  let inputTokens = 0
  let outputTokens = 0
  for (const ev of events.slice(startOffset)) {
    if (!ev || typeof ev !== 'object') continue
    const data = (ev as { data?: Record<string, unknown> }).data
    const usage = (data?.usage ?? (data?.message as Record<string, unknown> | undefined)?.usage) as
      | Record<string, unknown>
      | undefined
    if (!usage || typeof usage !== 'object') continue
    const inp = Number(usage.inputTokens ?? usage.input_tokens ?? usage.prompt_tokens ?? 0)
    const out = Number(usage.outputTokens ?? usage.output_tokens ?? usage.completion_tokens ?? 0)
    if (Number.isFinite(inp) && inp > 0) inputTokens += inp
    if (Number.isFinite(out) && out > 0) outputTokens += out
  }
  return { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens }
}

function blocksToText(blocks: readonly ContentBlock[] | undefined): string {
  if (!blocks || blocks.length === 0) return ''
  return blocks
    .map((b) => (b.type === 'text' && typeof b.text === 'string' ? b.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim()
}

function isUpstreamFilterBlocked(text: string): boolean {
  const t = text.trim()
  return /^This request was blocked by Gemini's filters/i.test(t) || /blocked by Gemini's filters\./i.test(t)
}

function normalizeFsPath(p: string): string {
  const resolved = path.resolve(p)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function inferWorkspaceFromChat(
  messages: BotChatMessage[],
  workspaces: WorkspaceOption[],
  currentCwd: string,
): string | undefined {
  if (messages.length === 0) return undefined
  const normCurrent = normalizeFsPath(currentCwd)
  const recentText = messages.map((m) => m.text).join('\n')
  const normRecent = process.platform === 'win32' ? recentText.toLowerCase() : recentText

  // If currentCwd is explicitly referenced in recent chat, keep it
  if (normRecent.includes(normCurrent)) return undefined

  // Search newest messages first for registered workspaces or existing directory paths
  const ordered = [...messages].reverse()
  for (const msg of ordered) {
    const text = msg.text || ''
    const normText = process.platform === 'win32' ? text.toLowerCase() : text
    for (const ws of workspaces) {
      if (!ws.path) continue
      const normWs = normalizeFsPath(ws.path)
      if (normWs !== normCurrent && normText.includes(normWs) && fs.existsSync(ws.path)) {
        return ws.path
      }
    }
    const pathMatches = text.match(/[A-Za-z]:\\[^\s`"'*?|<>()\[\]{}]+/g) ?? []
    for (const rawCandidate of pathMatches) {
      const cleaned = rawCandidate.replace(/[.,;:!?。，；：！？]+$/, '')
      let probe = cleaned
      for (let i = 0; i < 4; i++) {
        try {
          if (fs.existsSync(probe) && fs.statSync(probe).isDirectory()) {
            const hasProjectMarker =
              fs.existsSync(path.join(probe, '.git')) ||
              fs.existsSync(path.join(probe, 'package.json')) ||
              fs.existsSync(path.join(probe, 'backend')) ||
              fs.existsSync(path.join(probe, 'frontend'))
            if (hasProjectMarker && normalizeFsPath(probe) !== normCurrent) {
              return probe
            }
          }
        } catch {
          // Ignore invalid paths
        }
        const parent = path.dirname(probe)
        if (parent === probe) break
        probe = parent
      }
    }
  }
  return undefined
}

function formatChatContextForPrompt(messages: BotChatMessage[], maxChars = 3200): string {
  if (messages.length === 0) return ''
  const lines = messages.map((m) => {
    const role = m.sender === 'user' ? '用户' : 'Bot'
    const body = (m.text || '').trim().slice(0, 900)
    return `[${role}] ${body}`
  })
  const joined = lines.join('\n\n')
  return joined.length > maxChars ? joined.slice(-maxChars) : joined
}

interface DispatchDirective {
  goal?: string
  cwd?: string
  isolateWorktree?: boolean
  autoVerify?: boolean
  requireApproval?: boolean
  tasks?: CreateTaskBlueprint[]
}

function normalizeBlueprintArray(arr: unknown[]): CreateTaskBlueprint[] | undefined {
  const normalized: CreateTaskBlueprint[] = []
  for (const item of arr.slice(0, 12)) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const title = typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : '执行子任务'
    const description =
      typeof rec.description === 'string' && rec.description.trim()
        ? rec.description.trim()
        : title
    const capsRaw = Array.isArray(rec.requiredCapabilities)
      ? rec.requiredCapabilities
      : Array.isArray(rec.capabilities)
        ? rec.capabilities
        : []
    const requiredCapabilities = capsRaw
      .filter((c): c is string => typeof c === 'string')
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean)
    const depsRaw = Array.isArray(rec.dependsOn) ? rec.dependsOn : Array.isArray(rec.dependsOnIndices) ? rec.dependsOnIndices : []
    const dependsOnIndices = depsRaw.filter((x): x is number => Number.isInteger(x))
    const verifyCommand =
      typeof rec.verifyCommand === 'string' && rec.verifyCommand.trim()
        ? rec.verifyCommand.trim()
        : undefined
    const requiresReview = Boolean(rec.requiresReview)
    const requiresApproval = typeof rec.requiresApproval === 'boolean' ? rec.requiresApproval : undefined
    normalized.push({
      title,
      description,
      requiredCapabilities,
      dependsOnIndices,
      verifyCommand,
      requiresReview,
      requiresApproval,
    })
  }
  return normalized.length > 0 ? normalized : undefined
}

function extractDispatchDirective(rawText: string): { directive: DispatchDirective; cleanedText: string } | undefined {
  const marker = '[[DISPATCH_RUN:'
  const idx = rawText.indexOf(marker)
  if (idx < 0) return undefined
  const jsonStart = rawText.indexOf('{', idx + marker.length)
  if (jsonStart < 0) return undefined

  let depth = 0
  let inStr = false
  let escaped = false
  let jsonEnd = -1
  for (let i = jsonStart; i < rawText.length; i++) {
    const ch = rawText[i]
    if (escaped) {
      escaped = false
      continue
    }
    if (ch === '\\' && inStr) {
      escaped = true
      continue
    }
    if (ch === '"') {
      inStr = !inStr
      continue
    }
    if (inStr) continue
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        jsonEnd = i
        break
      }
    }
  }
  if (jsonEnd < 0) return undefined
  const jsonStr = rawText.slice(jsonStart, jsonEnd + 1)
  let closeEnd = rawText.indexOf(']]', jsonEnd + 1)
  if (closeEnd < 0) closeEnd = jsonEnd + 1
  else closeEnd += 2

  try {
    const parsed = JSON.parse(jsonStr) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object') return undefined
    const tasks = Array.isArray(parsed.tasks) ? normalizeBlueprintArray(parsed.tasks) : undefined
    const directive: DispatchDirective = {
      goal: typeof parsed.goal === 'string' && parsed.goal.trim() ? parsed.goal.trim() : undefined,
      cwd: typeof parsed.cwd === 'string' && parsed.cwd.trim() ? parsed.cwd.trim() : undefined,
      isolateWorktree: typeof parsed.isolateWorktree === 'boolean' ? parsed.isolateWorktree : undefined,
      autoVerify: typeof parsed.autoVerify === 'boolean' ? parsed.autoVerify : undefined,
      requireApproval: typeof parsed.requireApproval === 'boolean' ? parsed.requireApproval : undefined,
      tasks,
    }
    const before = rawText.slice(0, idx).replace(/\s+$/, '')
    const after = rawText.slice(closeEnd).replace(/^\s+/, '')
    const cleanedText = [before, after].filter(Boolean).join('\n\n').trim()
    return { directive, cleanedText }
  } catch {
    return undefined
  }
}

function looksLikeExecutionIntent(text: string): boolean {
  const t = text.trim()
  if (!t) return false
  if (/[？?]$/.test(t) || /^(为什么|怎么回事|解释|介绍|分析|研究|审核|审计|查看|检查|看看|他们都在)/.test(t)) {
    return false
  }
  return /(执行|实施|动手|开始做|开始修|开始改|帮我改|帮我修|修复|重构|优化|实现|开发|生成|落地|推进|派兵|派单|派给|阶段[一二三四五六七八九十1-9])/.test(t)
}

function sanitizeSubagentName(botId: string, attempt: number, seq: number): string {
  const slug = botId
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
  const candidate = `bot-${slug || 'worker'}-${seq}-${attempt}`.slice(0, 32).replace(/-+$/g, '')
  if (/^[a-z][a-z0-9-]{0,31}$/.test(candidate) && candidate !== 'lead') {
    return candidate
  }
  return `worker-${seq}-${attempt}`
}

function parsePlannedTasks(rawText: string, fallbackGoal: string): CreateTaskBlueprint[] {
  const tryParseArray = (candidate: string): CreateTaskBlueprint[] | undefined => {
    try {
      const parsed = JSON.parse(candidate) as unknown
      const arr = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { tasks?: unknown }).tasks)
          ? (parsed as { tasks: unknown[] }).tasks
          : undefined
      if (!arr || arr.length === 0) return undefined
      const normalized: CreateTaskBlueprint[] = []
      for (const item of arr.slice(0, 12)) {
        if (!item || typeof item !== 'object') continue
        const rec = item as Record<string, unknown>
        const title = typeof rec.title === 'string' && rec.title.trim() ? rec.title.trim() : '执行子任务'
        const description =
          typeof rec.description === 'string' && rec.description.trim()
            ? rec.description.trim()
            : title
        const capsRaw = Array.isArray(rec.requiredCapabilities)
          ? rec.requiredCapabilities
          : Array.isArray(rec.capabilities)
            ? rec.capabilities
            : []
        const requiredCapabilities = capsRaw
          .filter((c): c is string => typeof c === 'string')
          .map((c) => c.trim().toLowerCase())
          .filter(Boolean)
        const depsRaw = Array.isArray(rec.dependsOn) ? rec.dependsOn : Array.isArray(rec.dependsOnIndices) ? rec.dependsOnIndices : []
        const dependsOnIndices = depsRaw.filter((x): x is number => Number.isInteger(x))
        const verifyCommand =
          typeof rec.verifyCommand === 'string' && rec.verifyCommand.trim()
            ? rec.verifyCommand.trim()
            : undefined
        const requiresReview = Boolean(rec.requiresReview)
        const requiresApproval = typeof rec.requiresApproval === 'boolean' ? rec.requiresApproval : undefined
        normalized.push({
          title,
          description,
          requiredCapabilities,
          dependsOnIndices,
          verifyCommand,
          requiresReview,
          requiresApproval,
        })
      }
      return normalized.length > 0 ? normalized : undefined
    } catch {
      return undefined
    }
  }

  const fenceMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenceMatch) {
    const parsed = tryParseArray(fenceMatch[1].trim())
    if (parsed) return parsed
  }

  const firstBracket = rawText.indexOf('[')
  const lastBracket = rawText.lastIndexOf(']')
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    const parsed = tryParseArray(rawText.slice(firstBracket, lastBracket + 1))
    if (parsed) return parsed
  }

  return [
    {
      title: '执行用户目标',
      description: `目标：${fallbackGoal}\n\n总 Bot 规划上下文：\n${rawText.slice(0, 1200)}`,
      requiredCapabilities: ['general'],
    },
  ]
}

function runVerifyShellCommand(
  command: string,
  cwd: string,
  signal: AbortSignal,
  timeoutMs = 60_000,
): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      windowsHide: true,
    })
    const chunks: string[] = []
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        child.kill()
        resolve({ ok: false, output: `验证命令超时（>${timeoutMs}ms）：${command}` })
      }
    }, timeoutMs)

    const onAbort = () => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        child.kill()
        resolve({ ok: false, output: '验证命令已终止' })
      }
    }
    signal.addEventListener('abort', onAbort, { once: true })

    child.stdout?.on('data', (d) => chunks.push(String(d)))
    child.stderr?.on('data', (d) => chunks.push(String(d)))
    child.on('error', (err) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
        resolve({ ok: false, output: err.message })
      }
    })
    child.on('close', (code) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
        const text = chunks.join('').trim()
        resolve({ ok: code === 0, output: text || `exit code ${code}` })
      }
    })
  })
}

export class BotOrchestrator {
  private readonly dispatcher: TaskDispatcher
  private readonly activeRuns = new Map<string, ActiveRunControllers>()
  private readonly activeChats = new Map<string, ActiveChatController>()
  private readonly liveChats = new Map<string, LiveChatStream>()
  private readonly lastChatCwdByBot = new Map<string, string>()
  private readonly masterProtocolInjectedSessions = new Set<string>()
  private taskSeq = 0
  private watchdogTimer: ReturnType<typeof setInterval> | undefined

  constructor(
    private readonly ctx: Context,
    private readonly store: BotControlStore,
  ) {
    this.dispatcher = new TaskDispatcher(store)
  }

  getLiveChats(): Record<string, LiveChatStream> {
    return Object.fromEntries(this.liveChats.entries())
  }

  startWatchdog(intervalMs = 1000): () => void {
    if (this.watchdogTimer) clearInterval(this.watchdogTimer)
    this.watchdogTimer = setInterval(() => {
      void this.sweepTimedOutTasks()
    }, intervalMs)
    if (typeof this.watchdogTimer.unref === 'function') {
      this.watchdogTimer.unref()
    }
    return () => {
      if (this.watchdogTimer) {
        clearInterval(this.watchdogTimer)
        this.watchdogTimer = undefined
      }
    }
  }

  async sweepTimedOutTasks(): Promise<void> {
    const now = Date.now()
    const running = this.store.listRunningTasks()
    for (const task of running) {
      const startedAt = task.startedAt ?? task.updatedAt
      if (now - startedAt <= task.timeoutMs) continue

      const ctrl = this.activeRuns.get(task.runId)
      const abort = ctrl?.taskAborts.get(task.id)
      const failedBotId = task.assignedToBotId
      const failedBotName = failedBotId ? (this.store.getBot(failedBotId)?.name ?? failedBotId) : '未知 Bot'

      abort?.abort()
      ctrl?.taskAborts.delete(task.id)

      const latest = this.store.getTask(task.id)
      if (!latest || latest.status !== 'RUNNING') continue

      if (failedBotId) this.store.bumpBotStat(failedBotId, 'failed')
      const nextFailedIds = failedBotId
        ? Array.from(new Set([...(latest.failedBotIds ?? []), failedBotId]))
        : latest.failedBotIds ?? []

      this.store.recordEvent({
        runId: latest.runId,
        taskId: latest.id,
        actorBotId: DISPATCHER_BOT_ID,
        actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? '分配 Bot',
        actorRole: 'dispatcher',
        targetBotId: failedBotId ?? undefined,
        targetBotName: failedBotName,
        type: 'TASK_TIMEOUT',
        message: `看门狗告警：「${latest.title}」在「${failedBotName}」执行超时（>${Math.round(latest.timeoutMs / 1000)}s）`,
      })

      if (latest.attempt < latest.maxAttempts) {
        this.store.updateTaskCas(latest.id, latest.revision, {
          status: 'QUEUED',
          assignedToBotId: null,
          liveOutput: undefined,
          failedBotIds: nextFailedIds,
          reworkFeedback: `前次执行在「${failedBotName}」超时，请更高效地直接完成任务。`,
          dispatchReason: `超时自动故障转移：避开「${failedBotName}」重新派单`,
        })
        await this.scheduleReadyTasks(latest.runId)
      } else {
        this.store.updateTaskCas(latest.id, latest.revision, {
          status: 'FAILED',
          liveOutput: undefined,
          failedBotIds: nextFailedIds,
          error: `任务执行超时（已重试 ${latest.attempt} 次）`,
          finishedAt: Date.now(),
        })
        await this.scheduleReadyTasks(latest.runId)
      }
    }
  }

  async getEngineStatus(): Promise<EngineStatus> {
    const sc = this.ctx.get('sessionController' as never) as unknown
    const subagents = this.ctx.get('subagents' as never) as unknown
    const wsReg = this.ctx.get('workspaceRegistry' as never) as
      | { list?: () => Array<{ id: string; title: string; path: string }> }
      | undefined
    const workspaces: WorkspaceOption[] = []
    if (wsReg && typeof wsReg.list === 'function') {
      try {
        for (const ws of wsReg.list()) {
          if (ws && typeof ws.path === 'string') {
            workspaces.push({ id: String(ws.id), title: String(ws.title || ws.path), path: ws.path })
          }
        }
      } catch {
        // Ignore
      }
    }

    const llm = this.ctx.get('llm' as never) as
      | {
          listProviders?: () => Array<{ id: string; name?: string }>
          listModels?: (providerId: string) => Promise<Array<{ id: string; name?: string }>>
          resolveModelInfo?: (providerId: string, modelId: string) => Promise<{ reasoning?: { efforts?: Array<{ id: string }> } }>
        }
      | undefined
    const defaultModelSvc = this.ctx.get('agentDefaultModel' as never) as
      | { currentSelection?: () => { provider: string; model: string; reasoningEffort?: string } }
      | undefined

    let defaultModel: { provider: string; model: string; reasoningEffort?: string } | undefined
    try {
      const sel = defaultModelSvc?.currentSelection?.()
      if (sel?.provider && sel?.model) {
        defaultModel = {
          provider: String(sel.provider),
          model: String(sel.model),
          ...(sel.reasoningEffort ? { reasoningEffort: String(sel.reasoningEffort) } : {}),
        }
      }
    } catch {
      // Ignore
    }

    const modelCatalog: ModelProviderGroup[] = []
    if (llm && typeof llm.listProviders === 'function' && typeof llm.listModels === 'function') {
      try {
        const providers = llm.listProviders()
        for (const p of providers) {
          try {
            const models = await llm.listModels(p.id)
            if (!Array.isArray(models) || models.length === 0) continue
            const entries = await Promise.all(
              models.map(async (m) => {
                let efforts: string[] | undefined
                try {
                  const info = await llm.resolveModelInfo?.(p.id, m.id)
                  const raw = info?.reasoning?.efforts
                  if (Array.isArray(raw) && raw.length > 0) {
                    efforts = raw.map((e) => String(e.id))
                  }
                } catch {
                  // Ignore
                }
                return {
                  id: String(m.id),
                  name: String(m.name || m.id),
                  ...(efforts ? { efforts } : {}),
                }
              }),
            )
            modelCatalog.push({
              providerId: String(p.id),
              providerName: String(p.name || p.id),
              models: entries,
            })
          } catch {
            // Skip
          }
        }
      } catch {
        // Ignore
      }
    }

    const defaultCwd = workspaces[0]?.path || process.cwd() || os.homedir()
    return {
      dshEngineReady: Boolean(sc && subagents),
      hasSessionController: Boolean(sc),
      hasSubagents: Boolean(subagents),
      defaultCwd,
      workspaces,
      defaultModel,
      modelCatalog,
    }
  }

  private getDshServices(): {
    sessionController: {
      create: (req: { cwd?: string }) => Promise<{ sessionId: string }>
      resolveAgent: (sessionId: string) => Promise<{ agent?: any; error?: unknown }>
    }
    subagents: {
      startActivation: (spec: Record<string, unknown>) => Promise<{
        childId: string
        name: string
        result: Promise<{ output: readonly ContentBlock[]; diagnostic?: string; stopReason?: string }>
        dispose: () => Promise<void>
      }>
    }
    sessions?: { flush?: (session: unknown) => Promise<boolean>; get?: (id: string) => any }
  } {
    const sessionController = this.ctx.get('sessionController' as never) as any
    const subagents = this.ctx.get('subagents' as never) as any
    const sessions = this.ctx.get('sessions' as never) as any
    if (!sessionController || !subagents) {
      throw new Error('DSH 会话或 Subagent 引擎尚未就绪，请确认当前 Profile 已启用 dsh-base / dsh-subagent')
    }
    return { sessionController, subagents, sessions }
  }

  async startRun(input: StartRunInput): Promise<RunRecord> {
    const goal = input.goal.trim()
    if (!goal) throw new Error('目标内容不能为空')

    const engine = await this.getEngineStatus()
    const requestedCwd = input.cwd?.trim() || engine.defaultCwd
    const sourceChatBotId = input.sourceChatBotId?.trim() || undefined
    let cwd = requestedCwd
    let alignedFromCwd: string | undefined

    if (sourceChatBotId && normalizeFsPath(requestedCwd) === normalizeFsPath(engine.defaultCwd)) {
      const recentChat = this.store.getChatMessages(sourceChatBotId, 8)
      const inferred = inferWorkspaceFromChat(recentChat, engine.workspaces, requestedCwd)
      if (inferred) {
        alignedFromCwd = requestedCwd
        cwd = inferred
      }
    }

    const run = this.store.createRun(goal, cwd, {
      isolateWorktree: input.isolateWorktree,
      autoVerify: input.autoVerify,
      requireApproval: input.requireApproval,
      taskTimeoutMs: input.taskTimeoutMs,
      tokenBudget: input.tokenBudget,
      sourceChatBotId,
    })

    if (alignedFromCwd && sourceChatBotId) {
      const botName = this.store.getBot(sourceChatBotId)?.name ?? sourceChatBotId
      this.store.recordEvent({
        runId: run.id,
        actorBotId: DISPATCHER_BOT_ID,
        actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? '分配 Bot',
        actorRole: 'dispatcher',
        type: 'SYSTEM_RECOVERY',
        message: `已根据「${botName}」近期对话上下文自动对齐工作目录：${cwd}（原默认目录：${alignedFromCwd}）`,
      })
    }

    const prePlannedTasks =
      Array.isArray(input.prePlannedTasks) && input.prePlannedTasks.length > 0
        ? normalizeBlueprintArray(input.prePlannedTasks)
        : undefined
    const ctrl: ActiveRunControllers = {
      masterAbort: new AbortController(),
      taskAborts: new Map(),
      preferredBotId: input.preferredBotId?.trim() || undefined,
      ...(prePlannedTasks ? { prePlannedTasks } : {}),
    }
    this.activeRuns.set(run.id, ctrl)

    void this.driveRunLifecycle(run.id, ctrl).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err)
      this.failRun(run.id, msg)
    })

    return run
  }

  private async resolveLiveMasterAgent(run: RunRecord): Promise<any> {
    const { sessionController } = this.getDshServices()
    let sessionId = run.masterSessionId
    if (!sessionId) {
      const created = await sessionController.create({ cwd: run.cwd })
      sessionId = String(created.sessionId)
      this.store.updateRun(run.id, { masterSessionId: sessionId })
    }
    const resolved = await sessionController.resolveAgent(sessionId)
    if (!resolved || ('error' in resolved && resolved.error) || !resolved.agent) {
      throw new Error(`无法恢复总 Bot 会话 (${sessionId})`)
    }
    const masterBot = this.store.getBot(MASTER_BOT_ID)
    if (masterBot?.provider && masterBot?.model && typeof resolved.agent.model?.select === 'function') {
      try {
        const selected = {
          provider: masterBot.provider,
          model: masterBot.model,
          ...(masterBot.reasoningEffort ? { reasoningEffort: masterBot.reasoningEffort } : {}),
        }
        const llm = this.ctx.get('llm' as never) as { resolveCallConfig?: (s: unknown) => Promise<unknown> } | undefined
        if (typeof llm?.resolveCallConfig === 'function') {
          await llm.resolveCallConfig(selected)
        }
        resolved.agent.model.select(selected)
      } catch (err) {
        this.store.recordEvent({
          runId: run.id,
          actorBotId: MASTER_BOT_ID,
          actorBotName: masterBot.name,
          actorRole: 'master',
          type: 'SYSTEM_RECOVERY',
          message: `总 Bot 指定模型 ${masterBot.provider}/${masterBot.model} 不可用，已回退默认模型：${err instanceof Error ? err.message : String(err)}`,
        })
      }
    }
    return resolved.agent
  }

  private async driveRunLifecycle(runId: string, ctrl: ActiveRunControllers): Promise<void> {
    const run = this.store.getRun(runId)
    if (!run || ctrl.masterAbort.signal.aborted) return

    const masterBot = this.store.getBot(MASTER_BOT_ID)
    if (ctrl.prePlannedTasks && ctrl.prePlannedTasks.length > 0) {
      const tasks = this.store.createTasks(run.id, ctrl.prePlannedTasks, run.taskTimeoutMs, Boolean(run.requireApproval))
      this.store.updateRun(run.id, { status: 'running' })
      const blockedCount = tasks.filter((t) => t.status === 'BLOCKED').length
      this.store.recordEvent({
        runId: run.id,
        actorBotId: MASTER_BOT_ID,
        actorBotName: masterBot?.name ?? '总 Bot',
        actorRole: 'master',
        type: 'PLAN_READY',
        message: `总 Bot 完成 DAG 拆解（直通派单）：共 ${tasks.length} 个任务（其中 ${blockedCount} 个依赖前置解锁），已移交分配 Bot 调度`,
      })
      await this.scheduleReadyTasks(run.id)
      return
    }
    const workerRoster = this.store
      .listBots()
      .filter((b) => b.role === 'worker' && b.enabled)
      .map((b) => `- ${b.name} (id=${b.id}, 能力=[${b.capabilities.join(', ')}], 并发=${b.maxConcurrency}): ${b.description}`)
      .join('\n')

    const memory = this.store.getProjectMemory(run.cwd)
    const memoryContext = [
      memory.architectureNotes ? `[架构约定]\n${memory.architectureNotes}` : '',
      memory.completedMilestones.length > 0
        ? `[已完成里程碑（请勿重复开发）]\n${memory.completedMilestones.slice(-10).map((m) => '- ' + m).join('\n')}`
        : '',
      memory.openIssues.length > 0
        ? `[待解决事项]\n${memory.openIssues.map((i) => '- ' + i).join('\n')}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n')

    const sourceChatHistory = run.sourceChatBotId ? this.store.getChatMessages(run.sourceChatBotId, 6) : []
    const sourceChatBlock = formatChatContextForPrompt(sourceChatHistory, 3200)
    const sourceBotName = run.sourceChatBotId ? (this.store.getBot(run.sourceChatBotId)?.name ?? run.sourceChatBotId) : ''

    const masterAgent = await this.resolveLiveMasterAgent(run)
    const { sessions } = this.getDshServices()
    const startOffset =
      typeof masterAgent.session?.snapshotEvents === 'function' ? masterAgent.session.snapshotEvents().length : 0

    const planningPrompt = [
      masterBot?.systemPrompt ?? '你是总 Bot。',
      '',
      '当前你统管且可由「分配 Bot」调度的任务 Bot 名册如下：',
      workerRoster || '- （暂无启用中的任务 Bot）',
      memoryContext ? `\n当前项目长期记忆账本：\n${memoryContext}` : '',
      sourceChatBlock
        ? [
            `\n[来源对话上下文（用户从「${sourceBotName}」对话窗口直接点击「派发给团队执行」）]`,
            sourceChatBlock,
            '注意：用户本次指令紧接上述对话。如果总目标使用了指代性表述（如「执行阶段二」「继续」「按上面方案做」），必须严格承接上述对话里确定的目标项目、模块与阶段方案，禁止忽略对话上下文去猜测工作目录中无关的历史文件。',
          ].join('\n')
        : '',
      '',
      `用户下达的总目标：${run.goal}`,
      `工作目录：${run.cwd}`,
      '',
      '请你作为总 Bot，将这个目标拆解为 1 到 6 个边界清晰的 DAG 子任务。',
      '请严格只输出一个 JSON 数组（可用 ```json ... ``` 包裹），每个元素包含：',
      '- "title": 简短中文任务标题',
      '- "description": 详细执行指令与验收标准',
      '- "requiredCapabilities": 字符串数组（从上述 Bot 能力标签中挑选）',
      '- "dependsOn": 可选，整数数组（0-based 前置任务下标）',
      '- "verifyCommand": 可选，任务完成后用于自动验收的命令（无则省略）',
      '- "requiresReview": 可选布尔值，是否需要测试审查 Bot 介入复核',
      '- "requiresApproval": 可选布尔值，完成后是否需要人工审批确认再解锁下游',
    ].join('\n')

    this.store.updateRun(run.id, { liveActivity: '总 Bot 正在读取上下文并拆解 DAG 任务...' })
    masterAgent.followup(makeUserMessage(planningPrompt))
    await sessions?.flush?.(masterAgent.session).catch(() => false)
    const planPoll = setInterval(() => {
      try {
        if (typeof masterAgent.session?.snapshotEvents === 'function') {
          const prog = extractLiveProgress(masterAgent.session.snapshotEvents(), startOffset)
          this.store.updateRun(run.id, { liveActivity: `规划中 · ${prog.activity}` })
        }
      } catch {}
    }, 450)
    if (typeof planPoll.unref === 'function') planPoll.unref()
    try {
      await masterAgent.whenIdle()
    } finally {
      clearInterval(planPoll)
    }
    this.store.updateRun(run.id, { liveActivity: undefined })

    if (ctrl.masterAbort.signal.aborted) return

    const events = typeof masterAgent.session?.snapshotEvents === 'function'
      ? masterAgent.session.snapshotEvents()
      : []
    const planUsage = extractTokenUsage(events, startOffset)
    if (planUsage.totalTokens > 0) this.store.addRunTokens(run.id, planUsage)

    const planText = blocksToText(extractFinalAssistantBlocks(events))
    if (isUpstreamFilterBlocked(planText)) {
      throw new Error('总 Bot 任务拆解请求被上游模型安全过滤拦截（blocked by filters），未生成子任务；请更换模型或补全具体描述后重试。')
    }
    const planned = parsePlannedTasks(planText, run.goal)

    const tasks = this.store.createTasks(run.id, planned, run.taskTimeoutMs, Boolean(run.requireApproval))
    this.store.updateRun(run.id, { status: 'running' })
    const blockedCount = tasks.filter((t) => t.status === 'BLOCKED').length
    this.store.recordEvent({
      runId: run.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: masterBot?.name ?? '总 Bot',
      actorRole: 'master',
      type: 'PLAN_READY',
      message: `总 Bot 完成 DAG 拆解：共 ${tasks.length} 个任务（其中 ${blockedCount} 个依赖前置解锁），已移交分配 Bot 调度`,
    })

    await this.scheduleReadyTasks(run.id)
  }

  async scheduleReadyTasks(runId: string): Promise<void> {
    const run = this.store.getRun(runId)
    if (!run || run.status === 'cancelled' || run.status === 'completed' || run.status === 'failed') return

    const ctrl = this.activeRuns.get(runId)
    if (!ctrl || ctrl.masterAbort.signal.aborted) return

    // Token budget guard
    if (run.tokenBudget && (run.tokenUsage?.totalTokens ?? 0) >= run.tokenBudget) {
      const queuedOrBlocked = this.store
        .listTasksForRun(runId)
        .filter((t) => t.status === 'BLOCKED' || t.status === 'QUEUED')
      for (const t of queuedOrBlocked) {
        this.store.updateTaskCas(t.id, t.revision, {
          status: 'CANCELLED',
          error: `已达到单次运行 Token 预算上限 (${run.tokenBudget})`,
          finishedAt: Date.now(),
        })
      }
      if (queuedOrBlocked.length > 0) {
        this.store.recordEvent({
          runId,
          actorBotId: MASTER_BOT_ID,
          actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
          actorRole: 'master',
          type: 'BUDGET_EXCEEDED',
          message: `达到 Token 预算上限 (${run.tokenUsage?.totalTokens}/${run.tokenBudget})，已熔断未派发任务`,
        })
      }
      await this.checkRunCompletion(runId)
      return
    }

    const allTasks = this.store.listTasksForRun(runId)
    const taskById = new Map(allTasks.map((t) => [t.id, t]))

    for (const task of allTasks) {
      if (task.status !== 'BLOCKED') continue
      const deps = task.dependsOn.map((id) => taskById.get(id)).filter((d): d is TaskRecord => Boolean(d))
      const failedDep = deps.find((d) => d.status === 'FAILED' || d.status === 'CANCELLED')
      if (failedDep) {
        const failed = this.store.updateTaskCas(task.id, task.revision, {
          status: 'FAILED',
          error: `前置任务「${failedDep.title}」未能成功完成，已级联阻断`,
          finishedAt: Date.now(),
        })
        taskById.set(failed.id, failed)
        this.store.recordEvent({
          runId,
          taskId: failed.id,
          actorBotId: DISPATCHER_BOT_ID,
          actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? '分配 Bot',
          actorRole: 'dispatcher',
          type: 'TASK_FAILED',
          message: `因前置依赖「${failedDep.title}」失败，级联阻断「${failed.title}」`,
        })
        continue
      }

      const allDone = deps.every((d) => d.status === 'SUCCEEDED')
      if (allDone) {
        const unlocked = this.store.updateTaskCas(task.id, task.revision, {
          status: 'QUEUED',
          dispatchReason: '前置依赖已全部满足，等待分配 Bot 派单',
        })
        taskById.set(unlocked.id, unlocked)
        this.store.recordEvent({
          runId,
          taskId: unlocked.id,
          actorBotId: DISPATCHER_BOT_ID,
          actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? '分配 Bot',
          actorRole: 'dispatcher',
          type: 'TASK_UNLOCKED',
          message: `前置依赖全部就绪，解锁任务「${unlocked.title}」进入派单队列`,
        })
      }
    }

    const refreshedTasks = this.store.listTasksForRun(runId)
    const queued = refreshedTasks.filter((t) => t.status === 'QUEUED')

    for (const task of queued) {
      const decision = this.dispatcher.selectWorker(task, ctrl.preferredBotId)
      if ('queuedReason' in decision) {
        if (task.dispatchReason !== decision.queuedReason) {
          this.store.updateTaskCas(task.id, task.revision, { dispatchReason: decision.queuedReason })
        }
        continue
      }

      const dispatched = this.store.updateTaskCas(task.id, task.revision, {
        status: 'DISPATCHED',
        assignedByBotId: DISPATCHER_BOT_ID,
        assignedToBotId: decision.bot.id,
        dispatchReason: decision.reason,
        attempt: task.attempt + 1,
      })
      this.store.bumpBotStat(decision.bot.id, 'assigned')
      this.store.recordEvent({
        runId,
        taskId: dispatched.id,
        actorBotId: DISPATCHER_BOT_ID,
        actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? '分配 Bot',
        actorRole: 'dispatcher',
        targetBotId: decision.bot.id,
        targetBotName: decision.bot.name,
        type: 'TASK_DISPATCHED',
        message: `分配 Bot 将「${dispatched.title}」派给「${decision.bot.name}」：${decision.reason}`,
      })

      void this.executeTask(dispatched.id, decision.bot)
    }

    await this.checkRunCompletion(runId)
  }

  private async executeTask(taskId: string, workerBot: BotProfile): Promise<void> {
    const current = this.store.getTask(taskId)
    if (!current) return
    const run = this.store.getRun(current.runId)
    if (!run || run.status === 'cancelled') return

    const ctrl = this.activeRuns.get(run.id)
    if (!ctrl) return

    const taskAbort = new AbortController()
    ctrl.taskAborts.set(taskId, taskAbort)
    let progressTimer: ReturnType<typeof setInterval> | undefined

    try {
      let execCwd = current.worktreePath || run.cwd
      let worktreePath = current.worktreePath
      let worktreeBranch = current.worktreeBranch

      if (run.isolateWorktree && !worktreePath) {
        const gitRoot = detectGitRoot(run.cwd)
        if (gitRoot) {
          const wt = createTaskWorktree(gitRoot, run.id, current.id)
          if (wt) {
            worktreePath = wt.worktreePath
            worktreeBranch = wt.branch
            execCwd = wt.worktreePath
            this.store.recordEvent({
              runId: run.id,
              taskId: current.id,
              actorBotId: workerBot.id,
              actorBotName: workerBot.name,
              actorRole: workerBot.role,
              type: 'WORKTREE_CREATED',
              message: `已为「${current.title}」分配隔离 Git Worktree（分支 ${wt.branch}）`,
            })
          }
        }
      }

      const runningTask = this.store.updateTaskCas(current.id, current.revision, {
        status: 'RUNNING',
        startedAt: Date.now(),
        liveOutput: undefined,
        worktreePath,
        worktreeBranch,
        error: undefined,
      })

      this.store.recordEvent({
        runId: run.id,
        taskId: runningTask.id,
        actorBotId: workerBot.id,
        actorBotName: workerBot.name,
        actorRole: workerBot.role,
        type: 'TASK_STARTED',
        message: `「${workerBot.name}」已接单开始执行：${runningTask.title}（第 ${runningTask.attempt} 次尝试，返工 ${runningTask.reworkCount} 次）`,
      })

      const masterAgent = await this.resolveLiveMasterAgent(run)
      const { subagents, sessions } = this.getDshServices()

      const allRunTasks = this.store.listTasksForRun(run.id)
      const upstreamContext = runningTask.dependsOn
        .map((depId) => allRunTasks.find((t) => t.id === depId))
        .filter((d): d is TaskRecord => Boolean(d))
        .map((d) => `- 前置任务「${d.title}」交付结果：\n${d.resultSummary || '（无摘要）'}`)
        .join('\n\n')

      this.taskSeq += 1
      const safeName = sanitizeSubagentName(workerBot.id, runningTask.attempt, this.taskSeq)
      const workerChatSnippet = run.sourceChatBotId
        ? formatChatContextForPrompt(this.store.getChatMessages(run.sourceChatBotId, 4), 1200)
        : ''
      const workerPrompt = [
        `[角色身份] 你是「${workerBot.name}」，隶属于总 Bot（${MASTER_BOT_ID}）管理，当前由分配 Bot 派单给你执行子任务。`,
        workerBot.systemPrompt ? `[角色规范] ${workerBot.systemPrompt}` : '',
        `[工作目录] ${execCwd}${worktreeBranch ? `（隔离分支：${worktreeBranch}）` : ''}`,
        `[总目标] ${run.goal}`,
        workerChatSnippet ? `[来源对话背景摘要]\n${workerChatSnippet}` : '',
        `[当前子任务] ${runningTask.title}`,
        `[执行要求]\n${runningTask.description}`,
        upstreamContext ? `[上游依赖交付产物]\n${upstreamContext}` : '',
        runningTask.reworkFeedback ? `[上轮验收/审批未通过，请重点修复以下问题]\n${runningTask.reworkFeedback}` : '',
        '',
        '请直接专注于完成该子任务，最后给出清晰、可核验的执行结果摘要。',
      ]
        .filter(Boolean)
        .join('\n')

      const agentOptions =
        workerBot.provider && workerBot.model
          ? {
              provider: workerBot.provider,
              model: workerBot.model,
              ...(workerBot.reasoningEffort ? { reasoningEffort: workerBot.reasoningEffort } : {}),
            }
          : undefined

      const activation = await subagents.startActivation({
        provider: 'spawn',
        label: `${workerBot.name}: ${runningTask.title.slice(0, 40)}`,
        name: safeName,
        cwd: execCwd,
        prompt: [{ type: 'text', text: workerPrompt }],
        parent: masterAgent,
        signal: taskAbort.signal,
        delivery: 'caller',
        ...(agentOptions ? { agentOptions } : {}),
      })

      const childSessionId = String(activation.childId)
      const latestBeforeChild = this.store.getTask(taskId)
      if (latestBeforeChild && latestBeforeChild.status === 'RUNNING') {
        this.store.updateTaskCas(latestBeforeChild.id, latestBeforeChild.revision, {
          childSessionId,
        })
      }

      // Stream live progress (tool calls + steps + partial text) from child session events
      progressTimer = setInterval(() => {
        try {
          const sess = sessions?.get?.(childSessionId)
          if (sess && typeof sess.snapshotEvents === 'function') {
            const prog = extractLiveProgress(sess.snapshotEvents(), 0)
            this.store.setTaskLiveProgress(taskId, {
              output: prog.text || undefined,
              activity: prog.activity,
              steps: prog.steps,
            })
          }
        } catch {
          // Ignore stream polling failures
        }
      }, 400)
      if (typeof progressTimer.unref === 'function') progressTimer.unref()

      const subResult = await activation.result
      clearInterval(progressTimer)
      progressTimer = undefined

      // Capture token usage if child session is readable
      try {
        const childSess = sessions?.get?.(childSessionId)
        if (childSess && typeof childSess.snapshotEvents === 'function') {
          const usage = extractTokenUsage(childSess.snapshotEvents(), 0)
          if (usage.totalTokens > 0) {
            this.store.addRunTokens(run.id, usage)
            const tNow = this.store.getTask(taskId)
            if (tNow && tNow.status === 'RUNNING') {
              this.store.updateTaskCas(tNow.id, tNow.revision, { tokenUsage: usage })
            }
          }
        }
      } catch {
        // Ignore usage extraction failures
      }

      let summary = blocksToText(subResult.output) || subResult.diagnostic || '任务已执行完成（无文本输出）'
      if (worktreePath) {
        const wtDiff = summarizeWorktreeChanges(worktreePath)
        if (wtDiff) summary += `\n\n[Worktree 变更]\n${wtDiff}`
      }

      const afterChild = this.store.getTask(taskId)
      if (!afterChild || afterChild.status === 'CANCELLED' || taskAbort.signal.aborted) return
      if (afterChild.status !== 'RUNNING') return

      if (isUpstreamFilterBlocked(summary)) {
        throw new Error('上游模型拦截了本次子任务请求（blocked by filters）')
      }
      if (subResult.stopReason && subResult.stopReason !== 'completed' && subResult.stopReason !== 'end_turn') {
        throw new Error(subResult.diagnostic || `子任务以状态 ${subResult.stopReason} 结束`)
      }

      // ===== Verify-Fix Quality Gate =====
      const needsVerify = Boolean(
        afterChild.verifyCommand || ((run.autoVerify || afterChild.requiresReview) && workerBot.id !== REVIEWER_BOT_ID),
      )
      if (needsVerify) {
        const verifyingTask = this.store.updateTaskCas(afterChild.id, afterChild.revision, {
          status: 'VERIFYING',
          liveOutput: undefined,
          resultSummary: summary.slice(0, 4000),
        })

        let verifyPassed = true
        let verifyFailureMsg = ''

        if (verifyingTask.verifyCommand) {
          const cmdRes = await runVerifyShellCommand(verifyingTask.verifyCommand, execCwd, taskAbort.signal)
          if (!cmdRes.ok) {
            verifyPassed = false
            verifyFailureMsg = `验证命令失败（${verifyingTask.verifyCommand}）：\n${cmdRes.output.slice(0, 1200)}`
          }
        }

        if (verifyPassed && (run.autoVerify || verifyingTask.requiresReview) && workerBot.id !== REVIEWER_BOT_ID) {
          const reviewerBot = this.store.getBot(REVIEWER_BOT_ID)
          if (reviewerBot && reviewerBot.enabled) {
            try {
              this.taskSeq += 1
              const reviewActivation = await subagents.startActivation({
                provider: 'spawn',
                label: `验收审查: ${verifyingTask.title.slice(0, 32)}`,
                name: sanitizeSubagentName(REVIEWER_BOT_ID, verifyingTask.attempt, this.taskSeq),
                cwd: execCwd,
                prompt: [
                  {
                    type: 'text',
                    text: [
                      `你是「${reviewerBot.name}」，请对任务「${verifyingTask.title}」的交付成果做质量验收。`,
                      `执行要求：${verifyingTask.description}`,
                      `任务 Bot 输出摘要：\n${summary.slice(0, 2000)}`,
                      '',
                      '请第一行严格以 "VERDICT: PASS" 或 "VERDICT: FAIL: <具体原因>" 开头。',
                    ].join('\n'),
                  },
                ],
                parent: masterAgent,
                signal: taskAbort.signal,
                delivery: 'caller',
                ...(reviewerBot.provider && reviewerBot.model
                  ? {
                      agentOptions: {
                        provider: reviewerBot.provider,
                        model: reviewerBot.model,
                        ...(reviewerBot.reasoningEffort ? { reasoningEffort: reviewerBot.reasoningEffort } : {}),
                      },
                    }
                  : {}),
              })
              const revRes = await reviewActivation.result
              const revText = blocksToText(revRes.output)
              if (/^VERDICT:\s*FAIL/i.test(revText.trim())) {
                verifyPassed = false
                verifyFailureMsg = revText.trim()
              }
            } catch {
              // Reviewer unavailable: keep command verification verdict
            }
          }
        }

        const latestAfterVerify = this.store.getTask(taskId)
        if (!latestAfterVerify || latestAfterVerify.status !== 'VERIFYING') return

        if (!verifyPassed) {
          this.store.recordEvent({
            runId: run.id,
            taskId: latestAfterVerify.id,
            actorBotId: REVIEWER_BOT_ID,
            actorBotName: this.store.getBot(REVIEWER_BOT_ID)?.name ?? '验收门禁',
            actorRole: 'worker',
            targetBotId: workerBot.id,
            targetBotName: workerBot.name,
            type: 'TASK_VERIFY_FAILED',
            message: `「${latestAfterVerify.title}」未通过质量验收门禁：${verifyFailureMsg.slice(0, 180)}`,
          })

          if (latestAfterVerify.reworkCount < latestAfterVerify.maxRework) {
            this.store.updateTaskCas(latestAfterVerify.id, latestAfterVerify.revision, {
              status: 'QUEUED',
              assignedToBotId: null,
              reworkCount: latestAfterVerify.reworkCount + 1,
              reworkFeedback: verifyFailureMsg,
              dispatchReason: `验收未通过，触发第 ${latestAfterVerify.reworkCount + 1} 次自动返工`,
            })
            this.store.recordEvent({
              runId: run.id,
              taskId: latestAfterVerify.id,
              actorBotId: DISPATCHER_BOT_ID,
              actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? '分配 Bot',
              actorRole: 'dispatcher',
              type: 'TASK_REWORK',
              message: `「${latestAfterVerify.title}」进入第 ${latestAfterVerify.reworkCount + 1} 次自动返工队列`,
            })
            return
          }

          throw new Error(`质量验收未通过（已达最大返工次数 ${latestAfterVerify.maxRework}）：${verifyFailureMsg}`)
        }
      }

      const finalTarget = this.store.getTask(taskId)
      if (!finalTarget || (finalTarget.status !== 'RUNNING' && finalTarget.status !== 'VERIFYING')) return

      // ===== HITL Approval Gate =====
      if (finalTarget.requiresApproval) {
        this.store.updateTaskCas(finalTarget.id, finalTarget.revision, {
          status: 'WAIT_APPROVAL',
          liveOutput: undefined,
          resultSummary: summary.slice(0, 4000),
        })
        this.store.recordEvent({
          runId: run.id,
          taskId: finalTarget.id,
          actorBotId: workerBot.id,
          actorBotName: workerBot.name,
          actorRole: workerBot.role,
          targetBotId: MASTER_BOT_ID,
          targetBotName: '人工审批',
          type: 'TASK_WAIT_APPROVAL',
          message: `「${finalTarget.title}」已完成执行与校验，等待人工审批确认（批准后解锁下游）`,
        })
        return
      }

      this.store.updateTaskCas(finalTarget.id, finalTarget.revision, {
        status: 'SUCCEEDED',
        liveOutput: undefined,
        resultSummary: summary.slice(0, 4000),
        finishedAt: Date.now(),
      })
      this.store.bumpBotStat(workerBot.id, 'succeeded')
      this.store.recordEvent({
        runId: run.id,
        taskId: finalTarget.id,
        actorBotId: workerBot.id,
        actorBotName: workerBot.name,
        actorRole: workerBot.role,
        targetBotId: MASTER_BOT_ID,
        targetBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
        type: 'TASK_SUCCEEDED',
        message: `「${workerBot.name}」完成任务「${finalTarget.title}」并通过验收，已解锁下游依赖`,
      })
    } catch (error) {
      const latest = this.store.getTask(taskId)
      if (latest && (latest.status === 'RUNNING' || latest.status === 'VERIFYING')) {
        const msg = error instanceof Error ? error.message : String(error)
        const nextFailedIds = Array.from(new Set([...(latest.failedBotIds ?? []), workerBot.id]))
        this.store.bumpBotStat(workerBot.id, 'failed')

        if (!taskAbort.signal.aborted && latest.attempt < latest.maxAttempts && !msg.includes('最大返工次数')) {
          this.store.updateTaskCas(latest.id, latest.revision, {
            status: 'QUEUED',
            assignedToBotId: null,
            liveOutput: undefined,
            failedBotIds: nextFailedIds,
            reworkFeedback: `前次在「${workerBot.name}」执行失败：${msg.slice(0, 400)}`,
            dispatchReason: `失败自动故障转移：避开「${workerBot.name}」重新派单`,
          })
          this.store.recordEvent({
            runId: run.id,
            taskId: latest.id,
            actorBotId: DISPATCHER_BOT_ID,
            actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? '分配 Bot',
            actorRole: 'dispatcher',
            type: 'TASK_FAILED',
            message: `「${workerBot.name}」执行失败，分配 Bot 将自动改派重跑：${msg.slice(0, 140)}`,
          })
        } else {
          this.store.updateTaskCas(latest.id, latest.revision, {
            status: 'FAILED',
            liveOutput: undefined,
            failedBotIds: nextFailedIds,
            error: msg.slice(0, 1000),
            finishedAt: Date.now(),
          })
          this.store.recordEvent({
            runId: run.id,
            taskId: latest.id,
            actorBotId: workerBot.id,
            actorBotName: workerBot.name,
            actorRole: workerBot.role,
            targetBotId: DISPATCHER_BOT_ID,
            targetBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? '分配 Bot',
            type: 'TASK_FAILED',
            message: `「${workerBot.name}」执行「${latest.title}」失败：${msg.slice(0, 160)}`,
          })
        }
      }
    } finally {
      if (progressTimer) clearInterval(progressTimer)
      ctrl.taskAborts.delete(taskId)
      await this.scheduleReadyTasks(run.id)
    }
  }

  async approveTask(taskId: string): Promise<TaskRecord> {
    const task = this.store.getTask(taskId)
    if (!task) throw new Error(`未找到任务: ${taskId}`)
    if (task.status !== 'WAIT_APPROVAL') {
      throw new Error('仅处于 WAIT_APPROVAL 状态的任务可审批')
    }
    const updated = this.store.updateTaskCas(task.id, task.revision, {
      status: 'SUCCEEDED',
      finishedAt: Date.now(),
    })
    if (task.assignedToBotId) this.store.bumpBotStat(task.assignedToBotId, 'succeeded')
    this.store.recordEvent({
      runId: task.runId,
      taskId: updated.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: '人工审批',
      actorRole: 'system',
      type: 'TASK_APPROVED',
      message: `人工已批准「${updated.title}」，任务正式验收通过`,
    })
    if (!this.activeRuns.has(task.runId)) {
      this.activeRuns.set(task.runId, { masterAbort: new AbortController(), taskAborts: new Map() })
    }
    await this.scheduleReadyTasks(task.runId)
    return this.store.getTask(updated.id) ?? updated
  }

  async rejectTask(taskId: string, feedback?: string): Promise<TaskRecord> {
    const task = this.store.getTask(taskId)
    if (!task) throw new Error(`未找到任务: ${taskId}`)
    if (task.status !== 'WAIT_APPROVAL') {
      throw new Error('仅处于 WAIT_APPROVAL 状态的任务可驳回')
    }
    const reason = feedback?.trim() || '人工审批驳回，请重新检查并完善交付产物'
    const updated = this.store.updateTaskCas(task.id, task.revision, {
      status: 'QUEUED',
      assignedToBotId: null,
      reworkCount: task.reworkCount + 1,
      reworkFeedback: reason,
      dispatchReason: `人工审批驳回返工：${reason.slice(0, 80)}`,
    })
    this.store.recordEvent({
      runId: task.runId,
      taskId: updated.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: '人工审批',
      actorRole: 'system',
      type: 'TASK_REJECTED',
      message: `人工驳回「${updated.title}」进入返工：${reason}`,
    })
    if (!this.activeRuns.has(task.runId)) {
      this.activeRuns.set(task.runId, { masterAbort: new AbortController(), taskAborts: new Map() })
    }
    await this.scheduleReadyTasks(task.runId)
    return this.store.getTask(updated.id) ?? updated
  }

  mergeWorktree(taskId: string): { ok: boolean; message: string; task: TaskRecord } {
    const task = this.store.getTask(taskId)
    if (!task) throw new Error(`未找到任务: ${taskId}`)
    if (!task.worktreePath || !task.worktreeBranch) {
      throw new Error('该任务未启用 Git Worktree 隔离分支')
    }
    const run = this.store.getRun(task.runId)
    if (!run) throw new Error('未找到所属 Run')

    const res = mergeTaskWorktree(run.cwd, task.worktreePath, task.worktreeBranch, task.title)
    if (!res.ok) {
      throw new Error(res.message)
    }

    const updated = this.store.updateTaskCas(task.id, task.revision, {
      worktreeMerged: true,
    })
    this.store.recordEvent({
      runId: run.id,
      taskId: task.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
      actorRole: 'master',
      type: 'WORKTREE_MERGED',
      message: res.message,
    })
    return { ok: true, message: res.message, task: updated }
  }

  cleanupWorktree(taskId: string): { ok: boolean; message: string; task: TaskRecord } {
    const task = this.store.getTask(taskId)
    if (!task) throw new Error(`未找到任务: ${taskId}`)
    if (!task.worktreePath) {
      throw new Error('该任务没有需要清理的 Worktree 目录')
    }
    const run = this.store.getRun(task.runId)
    if (!run) throw new Error('未找到所属 Run')

    const res = cleanupTaskWorktree(run.cwd, task.worktreePath, task.worktreeBranch)
    if (!res.ok) throw new Error(res.message)

    const updated = this.store.updateTaskCas(task.id, task.revision, {
      worktreeCleaned: true,
    })
    this.store.recordEvent({
      runId: run.id,
      taskId: task.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
      actorRole: 'master',
      type: 'WORKTREE_CLEANED',
      message: res.message,
    })
    return { ok: true, message: res.message, task: updated }
  }

  private async checkRunCompletion(runId: string): Promise<void> {
    const run = this.store.getRun(runId)
    if (!run || run.status === 'cancelled' || run.status === 'completed' || run.status === 'failed') return

    const tasks = this.store.listTasksForRun(runId)
    if (tasks.length === 0) return

    const pending = tasks.some(
      (t) =>
        t.status === 'CREATED' ||
        t.status === 'BLOCKED' ||
        t.status === 'QUEUED' ||
        t.status === 'DISPATCHED' ||
        t.status === 'RUNNING' ||
        t.status === 'VERIFYING' ||
        t.status === 'WAIT_APPROVAL',
    )
    if (pending) return

    const failedTasks = tasks.filter((t) => t.status === 'FAILED')
    this.store.updateRun(runId, { status: 'aggregating' })

    try {
      const masterAgent = await this.resolveLiveMasterAgent(run)
      const { sessions } = this.getDshServices()
      const startOffset =
        typeof masterAgent.session?.snapshotEvents === 'function' ? masterAgent.session.snapshotEvents().length : 0

      const digest = tasks
        .map((t, idx) => {
          const botName = t.assignedToBotId ? (this.store.getBot(t.assignedToBotId)?.name ?? t.assignedToBotId) : '未分配'
          return `${idx + 1}. [${t.status}] ${t.title}（执行 Bot: ${botName}，返工 ${t.reworkCount} 次）\n结果/错误: ${t.resultSummary || t.error || '无'}`
        })
        .join('\n\n')

      const summaryPrompt = [
        '所有下属任务 Bot 已完成汇报。请你作为总 Bot 对本次总目标做最终验收与汇总：',
        `总目标：${run.goal}`,
        '',
        '各任务执行结果：',
        digest,
        '',
        '请输出简明清晰的最终交付总结（列出已完成成果、未完成风险项及下一步建议）。',
      ].join('\n')

      this.store.updateRun(runId, { liveActivity: '总 Bot 正在验收各任务产物并生成最终汇报...' })
      masterAgent.followup(makeUserMessage(summaryPrompt))
      await sessions?.flush?.(masterAgent.session).catch(() => false)
      const aggPoll = setInterval(() => {
        try {
          if (typeof masterAgent.session?.snapshotEvents === 'function') {
            const prog = extractLiveProgress(masterAgent.session.snapshotEvents(), startOffset)
            this.store.updateRun(runId, { liveActivity: `汇总中 · ${prog.activity}` })
          }
        } catch {}
      }, 450)
      if (typeof aggPoll.unref === 'function') aggPoll.unref()
      try {
        await masterAgent.whenIdle()
      } finally {
        clearInterval(aggPoll)
      }

      const events = typeof masterAgent.session?.snapshotEvents === 'function'
        ? masterAgent.session.snapshotEvents()
        : []
      const sumUsage = extractTokenUsage(events, startOffset)
      if (sumUsage.totalTokens > 0) this.store.addRunTokens(runId, sumUsage)

      const finalReport = blocksToText(extractFinalAssistantBlocks(events)) || digest

      const finalStatus = failedTasks.length === tasks.length ? 'failed' : 'completed'
      this.store.updateRun(runId, {
        status: finalStatus,
        liveActivity: undefined,
        finalReport,
        finishedAt: Date.now(),
      })

      if (finalStatus === 'completed') {
        const memory = this.store.getProjectMemory(run.cwd)
        const succeededTitles = tasks.filter((t) => t.status === 'SUCCEEDED').map((t) => t.title).join('、')
        const milestone = `[${new Date().toISOString().slice(0, 16).replace('T', ' ')}] ${run.goal.slice(0, 60)}（完成：${succeededTitles}）`
        this.store.upsertProjectMemory(run.cwd, {
          completedMilestones: [...memory.completedMilestones, milestone],
          openIssues: failedTasks.map((f) => `${f.title}: ${f.error || '失败'}`).slice(0, 10),
        })
      }

      this.store.recordEvent({
        runId,
        actorBotId: MASTER_BOT_ID,
        actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
        actorRole: 'master',
        type: finalStatus === 'completed' ? 'RUN_COMPLETED' : 'RUN_FAILED',
        message:
          finalStatus === 'completed'
            ? `总 Bot 完成汇总验收并更新项目长期记忆（成功 ${tasks.length - failedTasks.length}/${tasks.length}）`
            : `本次运行全部子任务失败（${failedTasks.length}/${tasks.length}）`,
      })

      if (run.sourceChatBotId) {
        const icon = finalStatus === 'completed' ? '✅' : '❌'
        this.store.appendChatMessage(run.sourceChatBotId, {
          sender: 'bot',
          dispatchedRunId: run.id,
          text: [
            `${icon} **团队任务已完成验收**（Run: \`${run.id}\`，成功 ${tasks.length - failedTasks.length}/${tasks.length}）`,
            '',
            finalReport,
          ].join('\n'),
        })
      }
      if (run.sourceChatBotId) {
        const header =
          finalStatus === 'completed'
            ? `📋 **团队任务已完成验收**（Run: \`${run.id}\` · 成功 ${tasks.length - failedTasks.length}/${tasks.length}）`
            : `⚠️ **团队任务执行未全部成功**（Run: \`${run.id}\` · 失败 ${failedTasks.length}/${tasks.length}）`
        this.store.appendChatMessage(run.sourceChatBotId, {
          sender: 'bot',
          dispatchedRunId: run.id,
          text: `${header}\n\n${finalReport.slice(0, 2800)}`,
        })
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      this.store.updateRun(runId, {
        status: failedTasks.length > 0 ? 'failed' : 'completed',
        finalReport: tasks.map((t) => `- [${t.status}] ${t.title}: ${t.resultSummary || t.error || ''}`).join('\n'),
        error: msg,
        finishedAt: Date.now(),
      })
    } finally {
      this.activeRuns.delete(runId)
    }
  }

  private failRun(runId: string, message: string): void {
    const run = this.store.getRun(runId)
    if (!run || run.status === 'completed' || run.status === 'cancelled') return
    this.store.updateRun(runId, {
      status: 'failed',
      error: message,
      finishedAt: Date.now(),
    })
    this.store.recordEvent({
      runId,
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
      actorRole: 'master',
      type: 'RUN_FAILED',
      message: `总 Bot 执行异常：${message}`,
    })
    this.activeRuns.delete(runId)
  }

  async retryTask(taskId: string): Promise<TaskRecord> {
    const task = this.store.getTask(taskId)
    if (!task) throw new Error(`未找到任务: ${taskId}`)
    const run = this.store.getRun(task.runId)
    if (!run) throw new Error(`未找到所属 Run: ${task.runId}`)

    const updated = this.store.updateTaskCas(task.id, task.revision, {
      status: 'QUEUED',
      assignedToBotId: null,
      liveOutput: undefined,
      failedBotIds: [],
      attempt: 0,
      reworkCount: 0,
      error: undefined,
      finishedAt: undefined,
      dispatchReason: '人工触发重试，等待分配 Bot 重新派单',
    })

    if (!this.activeRuns.has(run.id)) {
      this.activeRuns.set(run.id, {
        masterAbort: new AbortController(),
        taskAborts: new Map(),
      })
    }
    this.store.updateRun(run.id, { status: 'running', finishedAt: undefined, error: undefined })
    await this.scheduleReadyTasks(run.id)
    return this.store.getTask(updated.id) ?? updated
  }

  async reassignTask(taskId: string, targetBotId: string): Promise<TaskRecord> {
    const task = this.store.getTask(taskId)
    if (!task) throw new Error(`未找到任务: ${taskId}`)
    const targetBot = this.store.getBot(targetBotId)
    if (!targetBot || targetBot.role !== 'worker' || !targetBot.enabled) {
      throw new Error('目标 Bot 不存在、未启用或不是任务 Bot')
    }
    const run = this.store.getRun(task.runId)
    if (!run) throw new Error(`未找到所属 Run: ${task.runId}`)

    let ctrl = this.activeRuns.get(run.id)
    if (!ctrl) {
      ctrl = { masterAbort: new AbortController(), taskAborts: new Map() }
      this.activeRuns.set(run.id, ctrl)
    }
    ctrl.taskAborts.get(task.id)?.abort()

    const latest = this.store.getTask(task.id) ?? task
    const dispatched = this.store.updateTaskCas(latest.id, latest.revision, {
      status: 'DISPATCHED',
      assignedByBotId: DISPATCHER_BOT_ID,
      assignedToBotId: targetBot.id,
      liveOutput: undefined,
      attempt: latest.attempt + 1,
      error: undefined,
      finishedAt: undefined,
      dispatchReason: `人工改派：由「${targetBot.name}」接手执行`,
    })
    this.store.updateRun(run.id, { status: 'running', finishedAt: undefined, error: undefined })
    this.store.bumpBotStat(targetBot.id, 'assigned')
    this.store.recordEvent({
      runId: run.id,
      taskId: dispatched.id,
      actorBotId: DISPATCHER_BOT_ID,
      actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? '分配 Bot',
      actorRole: 'dispatcher',
      targetBotId: targetBot.id,
      targetBotName: targetBot.name,
      type: 'TASK_REASSIGNED',
      message: `任务「${dispatched.title}」已改派给「${targetBot.name}」`,
    })

    void this.executeTask(dispatched.id, targetBot)
    return dispatched
  }

  private buildMasterDispatchProtocol(cwd: string): string {
    const workerRoster = this.store
      .listBots()
      .filter((b) => b.role === 'worker' && b.enabled)
      .map((b) => `- ${b.name} (id=${b.id}, 能力=[${b.capabilities.join(', ')}], 并发=${b.maxConcurrency}): ${b.description}`)
      .join('\n')
    return [
      '[总 Bot · Commander 指挥官铁律（必须严格遵守）]',
      '1. 职责隔离（禁止越权写代码）：你是团队总指挥与规划者，不是一线开发。只允许使用只读方式查看仓库、分析架构、回答问题。严禁在对话中亲自调用编辑/写入/命令行工具去修改业务代码或替任务 Bot 执行开发！',
      '2. 何时直接回复：当用户在提问、调研、代码审计或探讨方案时，只做只读分析并给出结论，不要输出派单指令块。',
      '3. 何时必须派兵（真派单协议）：只要用户下达了任何实施/执行/修改/修复/重构/优化/开发指令（例如「执行阶段二」「开始修复」「帮我改掉」「把这些落地」），你绝对不能自己动手改文件，必须立刻拆解为子任务并在回复末尾输出以下格式的派单指令块（宿主会拦截该指令块并真正启动分配 Bot 调度团队执行）：',
      '[[DISPATCH_RUN:{"goal":"总目标","cwd":"目标仓库绝对路径","isolateWorktree":false,"autoVerify":true,"tasks":[{"title":"子任务标题","description":"具体改动文件、技术细节与验收标准","requiredCapabilities":["code","python","implementation"],"dependsOn":[],"requiresReview":true}]}]]',
      '4. 派单参数要求：',
      `   - cwd 填当前讨论的目标项目根目录（当前默认工作区：${cwd}；若此前对话在分析其他目录如 D:\\Development\\erp_zp，务必填该实际项目路径）。`,
      '   - 若目标仓库存在他人未提交协同改动，isolateWorktree 设为 false；否则可设为 true。',
      '   - requiredCapabilities 请从当前可用任务 Bot 能力标签中挑选：',
      workerRoster || '   - （暂无可用任务 Bot）',
    ].join('\n')
  }

  async chatWithBot(
    botId: string,
    messageText: string,
    cwdInput?: string,
  ): Promise<{ reply: BotChatMessage; dispatchedRun?: RunRecord }> {
    const text = messageText.trim()
    if (!text) throw new Error('消息内容不能为空')
    const bot = this.store.getBot(botId)
    if (!bot) throw new Error(`未找到 Bot: ${botId}`)

    if (this.activeChats.has(bot.id)) {
      throw new Error(`「${bot.name}」正在回复上一条消息，请等待完成或点击「停止生成」`)
    }

    const modelLabel =
      bot.provider && bot.model
        ? `${bot.provider}/${bot.model}${bot.reasoningEffort ? ` (${bot.reasoningEffort})` : ''}`
        : undefined

    this.store.appendChatMessage(bot.id, {
      sender: 'user',
      text,
    })

    const chatCtrl: ActiveChatController = {
      abort: new AbortController(),
      startedAt: Date.now(),
    }
    this.activeChats.set(bot.id, chatCtrl)
    this.liveChats.set(bot.id, { botId: bot.id, text: '', activity: '正在连接模型思考...', steps: [], startedAt: chatCtrl.startedAt })

    try {
      const { sessionController, sessions } = this.getDshServices()
      const engine = await this.getEngineStatus()
      const cwd = cwdInput?.trim() || engine.defaultCwd

      let sessionId = bot.chatSessionId
      let isFirstTurn = false
      if (!sessionId) {
        const created = await sessionController.create({ cwd })
        sessionId = String(created.sessionId)
        this.store.setBotChatSession(bot.id, sessionId)
        isFirstTurn = true
      }

      let resolved = await sessionController.resolveAgent(sessionId)
      if (!resolved || ('error' in resolved && resolved.error) || !resolved.agent) {
        const created = await sessionController.create({ cwd })
        sessionId = String(created.sessionId)
        this.store.setBotChatSession(bot.id, sessionId)
        isFirstTurn = true
        resolved = await sessionController.resolveAgent(sessionId)
        if (!resolved || !resolved.agent) {
          throw new Error(`无法启动 ${bot.name} 的对话会话`)
        }
      }

      const prevChatCwd = this.lastChatCwdByBot.get(bot.id)
      this.lastChatCwdByBot.set(bot.id, cwd)
      const turnText =
        !isFirstTurn && cwdInput?.trim() && prevChatCwd && normalizeFsPath(prevChatCwd) !== normalizeFsPath(cwd)
          ? `[工作目录切换提示] 用户当前在工作台选择的工作目录已切换为：${cwd}\n\n${text}`
          : text
      chatCtrl.agent = resolved.agent
      return await this.runBotChatTurn(
        bot,
        resolved.agent,
        sessions,
        text,
        turnText,
        sessionId,
        cwd,
        isFirstTurn,
        chatCtrl,
        modelLabel,
      )
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      const errReply = this.store.appendChatMessage(bot.id, {
        sender: 'bot',
        text: `对话失败：${msg}`,
        error: msg,
        modelLabel,
      })
      return { reply: errReply }
    } finally {
      this.activeChats.delete(bot.id)
      this.liveChats.delete(bot.id)
    }
  }

  abortBotChat(botId: string): boolean {
    const ctrl = this.activeChats.get(botId)
    if (!ctrl) return false
    ctrl.abort.abort()
    try {
      ctrl.agent?.abort?.()
      ctrl.agent?.cancel?.()
    } catch {
      // Ignore optional cancel hooks
    }
    return true
  }

  private async runBotChatTurn(
    bot: BotProfile,
    agent: any,
    sessions: { flush?: (session: unknown) => Promise<boolean> } | undefined,
    rawUserText: string,
    userText: string,
    sessionId: string,
    currentCwd: string,
    isFirstTurn: boolean,
    chatCtrl: ActiveChatController,
    modelLabel?: string,
  ): Promise<{ reply: BotChatMessage; dispatchedRun?: RunRecord }> {
    if (bot.provider && bot.model && typeof agent.model?.select === 'function') {
      const selected = {
        provider: bot.provider,
        model: bot.model,
        ...(bot.reasoningEffort ? { reasoningEffort: bot.reasoningEffort } : {}),
      }
      const llm = this.ctx.get('llm' as never) as { resolveCallConfig?: (s: unknown) => Promise<unknown> } | undefined
      if (typeof llm?.resolveCallConfig === 'function') {
        await llm.resolveCallConfig(selected)
      }
      agent.model.select(selected)
    }

    const baseOffset = typeof agent.session?.snapshotEvents === 'function' ? agent.session.snapshotEvents().length : 0

    let promptText = userText
    if (isFirstTurn) {
      const dispatchHint =
        bot.role === 'master'
          ? '\n当用户明确要求你“去执行/派给团队做/拆解并开始干活”时，可在回复末尾附带一行 [[DISPATCH_RUN:{"goal":"...","cwd":"...","tasks":[{"title":"...","description":"...","requiredCapabilities":["code"]}]}]]，系统会自动启动真实团队调度。'
          : ''
      const rosterSummary =
        bot.role === 'master'
          ? '\n当前你管辖的下属 Bot：' +
            this.store
              .listBots()
              .filter((b) => b.id !== bot.id)
              .map((b) => `${b.name}(${b.role}, 能力: ${b.capabilities.join(',')})`)
              .join('；') +
            dispatchHint
          : `\n你的直属上级是：${this.store.getBot(MASTER_BOT_ID)?.name ?? '总 Bot'}。`

      const masterProtocol = bot.role === 'master' ? this.buildMasterDispatchProtocol(currentCwd) : ''
      if (bot.role === 'master') this.masterProtocolInjectedSessions.add(sessionId)

      promptText = [
        `[系统身份] 你是「${bot.name}」（角色：${bot.role}）。`,
        bot.description ? `[职责] ${bot.description}` : '',
        bot.systemPrompt ? `[规范] ${bot.systemPrompt}` : '',
        rosterSummary,
        masterProtocol ? `\n${masterProtocol}` : '',
        '',
        `用户消息：${userText}`,
      ]
        .filter(Boolean)
        .join('\n')
    } else if (bot.role === 'master') {
      const prefixes: string[] = []
      if (!this.masterProtocolInjectedSessions.has(sessionId)) {
        this.masterProtocolInjectedSessions.add(sessionId)
        prefixes.push(this.buildMasterDispatchProtocol(currentCwd))
      }
      if (looksLikeExecutionIntent(rawUserText)) {
        prefixes.push(
          '[Commander 调度硬约束] 用户正在下达执行/修改指令。严禁你在本对话里直接调用写文件或改代码工具自己完成开发！请只输出简短拆解说明，并在末尾严格附上 [[DISPATCH_RUN:{...}]] 指令块，由调度器真正派兵给任务 Bot 执行。',
        )
      }
      if (prefixes.length > 0) {
        promptText = `${prefixes.join('\n\n')}\n\n用户消息：${userText}`
      }
    }

    agent.followup(makeUserMessage(promptText))
    await sessions?.flush?.(agent.session).catch(() => false)

    // Poll partial stream chunks + tool calls + step activity for real-time UI feedback
    const streamPoll = setInterval(() => {
      try {
        if (typeof agent.session?.snapshotEvents === 'function') {
          const prog = extractLiveProgress(agent.session.snapshotEvents(), baseOffset)
          this.liveChats.set(bot.id, {
            botId: bot.id,
            text: prog.text,
            activity: prog.activity,
            steps: prog.steps,
            startedAt: chatCtrl.startedAt,
          })
        }
      } catch {
        // Ignore
      }
    }, 250)
    if (typeof streamPoll.unref === 'function') streamPoll.unref()

    const abortPromise = new Promise<'aborted'>((resolve) => {
      if (chatCtrl.abort.signal.aborted) resolve('aborted')
      else chatCtrl.abort.signal.addEventListener('abort', () => resolve('aborted'), { once: true })
    })

    let aborted = false
    try {
      const winner = await Promise.race([
        Promise.resolve(agent.whenIdle()).then(() => 'idle' as const),
        abortPromise,
      ])
      aborted = winner === 'aborted'
    } finally {
      clearInterval(streamPoll)
    }

    const events = typeof agent.session?.snapshotEvents === 'function' ? agent.session.snapshotEvents().slice(baseOffset) : []
    const partial = blocksToText(extractFinalAssistantBlocks(events)) || this.liveChats.get(bot.id)?.text || ''
    let replyText = aborted
      ? (partial ? `${partial}\n\n（已停止生成）` : '（已停止生成）')
      : (partial || '（无文本回复）')

    let dispatchedRun: RunRecord | undefined
    if (!aborted && bot.role === 'master') {
      const parsed = extractDispatchDirective(replyText)
      if (parsed) {
        const { directive, cleanedText } = parsed
        const targetCwd =
          directive.cwd && fs.existsSync(directive.cwd)
            ? directive.cwd
            : currentCwd
        try {
          dispatchedRun = await this.startRun({
            goal: directive.goal || rawUserText,
            cwd: targetCwd,
            sourceChatBotId: bot.id,
            isolateWorktree: directive.isolateWorktree ?? false,
            autoVerify: directive.autoVerify ?? true,
            requireApproval: directive.requireApproval ?? false,
            prePlannedTasks: directive.tasks,
          })
          const taskListLines = (directive.tasks ?? [])
            .map((t, i) => `${i + 1}. **${t.title}**（能力需求: \`${t.requiredCapabilities.join(', ') || 'general'}\`）`)
            .join('\n')
          const dispatchSummary = [
            `✅ **总 Bot 已真正派兵给团队执行**（Run: \`${dispatchedRun.id}\` · 工作目录：\`${dispatchedRun.cwd}\`）`,
            taskListLines ? `\n已移交「分配 Bot · Dispatcher」调度的子任务：\n${taskListLines}` : '已移交总 Bot 规划并由分配 Bot 调度执行。',
          ].join('\n')
          replyText = [cleanedText, dispatchSummary].filter(Boolean).join('\n\n---\n\n')
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err)
          replyText = [cleanedText, `⚠️ 自动派单失败：${errMsg}`].filter(Boolean).join('\n\n')
        }
      }
    }

    const reply = this.store.appendChatMessage(bot.id, {
      sender: 'bot',
      text: replyText,
      modelLabel,
      ...(dispatchedRun ? { dispatchedRunId: dispatchedRun.id } : {}),
    })
    return { reply, ...(dispatchedRun ? { dispatchedRun } : {}) }
  }

  cancelRun(runId: string): RunRecord {
    const run = this.store.getRun(runId)
    if (!run) throw new Error(`未找到 Run: ${runId}`)
    const ctrl = this.activeRuns.get(runId)
    if (ctrl) {
      ctrl.masterAbort.abort()
      for (const abort of ctrl.taskAborts.values()) abort.abort()
      this.activeRuns.delete(runId)
    }
    const tasks = this.store.listTasksForRun(runId)
    for (const t of tasks) {
      if (
        t.status === 'BLOCKED' ||
        t.status === 'QUEUED' ||
        t.status === 'DISPATCHED' ||
        t.status === 'RUNNING' ||
        t.status === 'VERIFYING' ||
        t.status === 'WAIT_APPROVAL'
      ) {
        this.store.updateTaskCas(t.id, t.revision, {
          status: 'CANCELLED',
          liveOutput: undefined,
          finishedAt: Date.now(),
          error: '用户手动终止运行',
        })
      }
    }
    const updated = this.store.updateRun(runId, {
      status: 'cancelled',
      finishedAt: Date.now(),
    })
    this.store.recordEvent({
      runId,
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
      actorRole: 'master',
      type: 'TASK_CANCELLED',
      message: '用户手动终止了本次 Run 及相关运行中任务 Bot',
    })
    return updated
  }
}
