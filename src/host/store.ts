import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import type {
  BotChatMessage,
  BotLiveLoad,
  BotProfile,
  BotRole,
  ControlTowerSnapshot,
  DispatchEvent,
  EngineStatus,
  LiveChatStream,
  ProjectMemoryRecord,
  RunRecord,
  TaskRecord,
  TokenUsage,
  UpsertBotInput,
} from '../shared/types.ts'

export const MASTER_BOT_ID = 'bot-master'
export const DISPATCHER_BOT_ID = 'bot-dispatcher'
export const REVIEWER_BOT_ID = 'bot-worker-reviewer'

interface PersistedState {
  version: 1
  bots: BotProfile[]
  runs: RunRecord[]
  tasks: TaskRecord[]
  events: DispatchEvent[]
  chats: Record<string, BotChatMessage[]>
  projectMemories: Record<string, ProjectMemoryRecord>
}

export interface CreateTaskBlueprint {
  title: string
  description: string
  requiredCapabilities: string[]
  dependsOnIndices?: number[]
  verifyCommand?: string
  requiresReview?: boolean
  requiresApproval?: boolean
  timeoutMs?: number
}

const MAX_RUNS = 80
const MAX_TASKS = 500
const MAX_EVENTS = 400
const DEFAULT_TASK_TIMEOUT_MS = 8 * 60 * 1000

function nowMs(): number {
  return Date.now()
}

function defaultBots(ts: number): BotProfile[] {
  return [
    {
      id: MASTER_BOT_ID,
      name: '总 Bot · Commander',
      role: 'master',
      parentBotId: null,
      description: '全局总控大脑：只读研判需求、拆解带依赖的 DAG 任务清单并派兵给下属任务 Bot，严禁越权自己编写业务代码。',
      capabilities: ['planning', 'architecture', 'aggregation', 'governance'],
      systemPrompt:
        '你是整个团队的总 Bot（Commander）。你只负责只读分析、拆解带前置依赖（dependsOn）和验证标准的原子任务并派发给下属任务 Bot，严禁在对话中亲自修改业务代码或替代任务 Bot 执行开发。',
      maxConcurrency: 4,
      enabled: true,
      builtIn: true,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 },
    },
    {
      id: DISPATCHER_BOT_ID,
      name: '分配 Bot · Dispatcher',
      role: 'dispatcher',
      parentBotId: MASTER_BOT_ID,
      description: '专职任务调度员：依据能力标签、并发负载与历史健康度派单，并在失败或超时时自动故障转移。',
      capabilities: ['routing', 'scheduling', 'load-balancing', 'failover'],
      systemPrompt:
        '你是专职分配工作的 Bot（Dispatcher）。你受总 Bot 管辖，负责为每项已解锁任务选择最优的任务 Bot，并记录清晰的派单依据。',
      maxConcurrency: 16,
      enabled: true,
      builtIn: true,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 },
    },
    {
      id: 'bot-worker-coder',
      name: '代码研发 Bot',
      role: 'worker',
      parentBotId: MASTER_BOT_ID,
      description: '专精工程实现、代码编写、重构、脚本开发与 Bug 修复。',
      capabilities: ['code', 'typescript', 'javascript', 'python', 'implementation', 'debug', 'refactor'],
      systemPrompt:
        '你是专业的代码研发任务 Bot。聚焦分配给你的子任务，严守上游接口契约，输出可运行、可通过验证门禁的实现。',
      maxConcurrency: 2,
      enabled: true,
      builtIn: true,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 },
    },
    {
      id: 'bot-worker-researcher',
      name: '研究分析 Bot',
      role: 'worker',
      parentBotId: MASTER_BOT_ID,
      description: '负责需求调研、架构设计、接口契约规划、资料梳理与文档撰写。',
      capabilities: ['research', 'analysis', 'docs', 'design', 'architecture', 'summary'],
      systemPrompt:
        '你是专业的研究分析任务 Bot。输出结构化设计方案与明确的技术约束，供下游研发 Bot 直接执行。',
      maxConcurrency: 3,
      enabled: true,
      builtIn: true,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 },
    },
    {
      id: REVIEWER_BOT_ID,
      name: '测试审查 Bot',
      role: 'worker',
      parentBotId: MASTER_BOT_ID,
      description: '负责用例编写、质量验收门禁、边界检查与安全审查。',
      capabilities: ['test', 'review', 'qa', 'security', 'verification', 'audit'],
      systemPrompt:
        '你是专业的测试审查任务 Bot。严格核验实现质量、测试结果与潜在风险，给出明确 PASS / FAIL 验收结论。',
      maxConcurrency: 2,
      enabled: true,
      builtIn: true,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 },
    },
  ]
}

export class BotControlStore {
  private readonly dataDir: string
  private readonly statePath: string
  private readonly eventsPath: string
  private state: PersistedState

  constructor(dshHome?: string) {
    const home =
      dshHome && dshHome.trim().length > 0
        ? dshHome
        : process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
    this.dataDir = path.join(home, 'deepseek-bot')
    this.statePath = path.join(this.dataDir, 'state.json')
    this.eventsPath = path.join(this.dataDir, 'events.jsonl')
    fs.mkdirSync(this.dataDir, { recursive: true })
    this.state = this.loadAndRecover()
  }

  private loadAndRecover(): PersistedState {
    const ts = nowMs()
    let loaded: PersistedState | undefined
    if (fs.existsSync(this.statePath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.statePath, 'utf8')) as Partial<PersistedState>
        if (raw && Array.isArray(raw.bots) && Array.isArray(raw.runs) && Array.isArray(raw.tasks)) {
          loaded = {
            version: 1,
            bots: raw.bots,
            runs: raw.runs,
            tasks: raw.tasks.map((t) => ({
              dependsOn: [],
              reworkCount: 0,
              maxRework: 2,
              timeoutMs: DEFAULT_TASK_TIMEOUT_MS,
              ...t,
            })),
            events: Array.isArray(raw.events) ? raw.events : [],
            chats: raw.chats && typeof raw.chats === 'object' ? raw.chats : {},
            projectMemories:
              raw.projectMemories && typeof raw.projectMemories === 'object' ? raw.projectMemories : {},
          }
        }
      } catch {
        // Fallback cleanly
      }
    }

    if (!loaded) {
      const initial: PersistedState = {
        version: 1,
        bots: defaultBots(ts),
        runs: [],
        tasks: [],
        events: [],
        chats: {},
        projectMemories: {},
      }
      this.writeAtomic(initial)
      return initial
    }

    const existingIds = new Set(loaded.bots.map((b) => b.id))
    for (const def of defaultBots(ts)) {
      if ((def.id === MASTER_BOT_ID || def.id === DISPATCHER_BOT_ID) && !existingIds.has(def.id)) {
        loaded.bots.unshift(def)
      }
    }

    for (const bot of loaded.bots) {
      if (bot.id !== MASTER_BOT_ID && !bot.parentBotId) {
        bot.parentBotId = MASTER_BOT_ID
      }
    }

    let recoveredCount = 0
    for (const task of loaded.tasks) {
      if (
        task.status === 'RUNNING' ||
        task.status === 'DISPATCHED' ||
        task.status === 'QUEUED' ||
        task.status === 'VERIFYING' ||
        task.status === 'WAIT_APPROVAL' ||
        task.status === 'BLOCKED'
      ) {
        task.status = 'FAILED'
        task.liveOutput = undefined
        task.error = '宿主进程重启，中断了未完成的任务（可点击重试继续执行）'
        task.revision += 1
        task.updatedAt = ts
        task.finishedAt = ts
        recoveredCount += 1
      }
    }
    for (const run of loaded.runs) {
      if (run.status === 'planning' || run.status === 'running' || run.status === 'aggregating') {
        run.status = 'failed'
        run.error = '宿主进程重启，运行已中断'
        run.updatedAt = ts
        run.finishedAt = ts
      }
    }
    if (recoveredCount > 0) {
      this.pushEventTo(loaded, {
        actorBotId: MASTER_BOT_ID,
        actorBotName: '总 Bot · Commander',
        actorRole: 'system',
        type: 'SYSTEM_RECOVERY',
        message: `启动自检：已自动回收 ${recoveredCount} 个因上次退出残留的活动任务，并发槽位已重置。`,
      })
    }

    this.writeAtomic(loaded)
    return loaded
  }

  private writeAtomic(state: PersistedState): void {
    fs.mkdirSync(this.dataDir, { recursive: true })
    const tmp = `${this.statePath}.${process.pid}.${Date.now()}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
    fs.renameSync(tmp, this.statePath)
  }

  private persist(): void {
    if (this.state.runs.length > MAX_RUNS) {
      const keepIds = new Set(this.state.runs.slice(0, MAX_RUNS).map((r) => r.id))
      this.state.runs = this.state.runs.slice(0, MAX_RUNS)
      this.state.tasks = this.state.tasks.filter((t) => keepIds.has(t.runId))
    }
    if (this.state.tasks.length > MAX_TASKS) {
      this.state.tasks = this.state.tasks.slice(0, MAX_TASKS)
    }
    if (this.state.events.length > MAX_EVENTS) {
      this.state.events = this.state.events.slice(0, MAX_EVENTS)
    }
    this.writeAtomic(this.state)
  }

  private pushEventTo(
    target: PersistedState,
    input: Omit<DispatchEvent, 'id' | 'timestamp'>,
  ): DispatchEvent {
    const event: DispatchEvent = {
      id: `evt_${randomUUID().slice(0, 12)}`,
      timestamp: nowMs(),
      ...input,
    }
    target.events.unshift(event)
    if (target.events.length > MAX_EVENTS) {
      target.events.length = MAX_EVENTS
    }
    try {
      fs.appendFileSync(this.eventsPath, JSON.stringify(event) + '\n', 'utf8')
    } catch {
      // Non-fatal
    }
    return event
  }

  recordEvent(input: Omit<DispatchEvent, 'id' | 'timestamp'>): DispatchEvent {
    const event = this.pushEventTo(this.state, input)
    this.persist()
    return event
  }

  listBots(): BotProfile[] {
    return this.state.bots.map((b) => ({ ...b, capabilities: [...b.capabilities], stats: { ...b.stats } }))
  }

  getBot(id: string): BotProfile | undefined {
    return this.state.bots.find((b) => b.id === id)
  }

  upsertBot(input: UpsertBotInput): BotProfile {
    const ts = nowMs()
    const trimmedName = input.name.trim()
    if (!trimmedName) throw new Error('Bot 名称不能为空')

    const capabilities = input.capabilities
      .map((c) => c.trim().toLowerCase())
      .filter((c) => c.length > 0)
    const maxConcurrency = Math.max(1, Math.min(16, Math.floor(input.maxConcurrency || 1)))

    if (input.id) {
      const existing = this.state.bots.find((b) => b.id === input.id)
      if (!existing) throw new Error(`未找到 Bot: ${input.id}`)
      existing.name = trimmedName
      existing.description = input.description.trim()
      existing.capabilities = capabilities
      existing.systemPrompt = input.systemPrompt.trim()
      existing.maxConcurrency = maxConcurrency
      existing.enabled = existing.role === 'master' ? true : Boolean(input.enabled)
      existing.provider = input.provider?.trim() || undefined
      existing.model = input.model?.trim() || undefined
      existing.reasoningEffort = input.reasoningEffort?.trim() || undefined
      if (existing.role !== 'master') {
        existing.parentBotId = MASTER_BOT_ID
      }
      existing.updatedAt = ts
      this.pushEventTo(this.state, {
        actorBotId: MASTER_BOT_ID,
        actorBotName: this.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
        actorRole: 'master',
        targetBotId: existing.id,
        targetBotName: existing.name,
        type: 'BOT_UPSERTED',
        message: `总 Bot 更新了「${existing.name}」配置（模型: ${existing.provider && existing.model ? `${existing.provider}/${existing.model}` : '跟随默认'}，并发上限: ${existing.maxConcurrency}）`,
      })
      this.persist()
      return { ...existing }
    }

    const role: BotRole = input.role === 'dispatcher' ? 'dispatcher' : 'worker'
    const id = `bot-${role}-${randomUUID().slice(0, 8)}`
    const created: BotProfile = {
      id,
      name: trimmedName,
      role,
      parentBotId: MASTER_BOT_ID,
      description: input.description.trim() || '自定义任务 Bot，受总 Bot 统一管辖与调度。',
      capabilities: capabilities.length > 0 ? capabilities : ['general'],
      systemPrompt: input.systemPrompt.trim() || `你是「${trimmedName}」，请高质量完成总 Bot 与分配 Bot 派发给你的任务。`,
      maxConcurrency,
      enabled: Boolean(input.enabled),
      builtIn: false,
      provider: input.provider?.trim() || undefined,
      model: input.model?.trim() || undefined,
      reasoningEffort: input.reasoningEffort?.trim() || undefined,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 },
    }
    this.state.bots.push(created)
    this.pushEventTo(this.state, {
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
      actorRole: 'master',
      targetBotId: created.id,
      targetBotName: created.name,
      type: 'BOT_UPSERTED',
      message: `总 Bot 纳管新成员「${created.name}」（角色: ${role}，能力: ${created.capabilities.join(', ')}）`,
    })
    this.persist()
    return { ...created }
  }

  deleteBot(botId: string): void {
    const idx = this.state.bots.findIndex((b) => b.id === botId)
    if (idx < 0) throw new Error(`未找到 Bot: ${botId}`)
    const bot = this.state.bots[idx]
    if (bot.builtIn || bot.role === 'master' || bot.role === 'dispatcher') {
      throw new Error('内置核心 Bot（总 Bot / 分配 Bot / 系统预置 Bot）不可删除，仅支持编辑或停用')
    }
    const activeCount = this.getActiveTaskCount(botId)
    if (activeCount > 0) {
      throw new Error(`该 Bot 当前有 ${activeCount} 个运行中任务，请等待完成或先终止后再删除`)
    }
    this.state.bots.splice(idx, 1)
    this.pushEventTo(this.state, {
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
      actorRole: 'master',
      targetBotId: bot.id,
      targetBotName: bot.name,
      type: 'BOT_DELETED',
      message: `总 Bot 下线并移除了自定义 Bot「${bot.name}」`,
    })
    this.persist()
  }

  setBotChatSession(botId: string, sessionId: string): void {
    const bot = this.state.bots.find((b) => b.id === botId)
    if (!bot) return
    bot.chatSessionId = sessionId
    bot.updatedAt = nowMs()
    this.persist()
  }

  appendChatMessage(
    botId: string,
    msg: Omit<BotChatMessage, 'id' | 'timestamp' | 'botId'>,
  ): BotChatMessage {
    if (!this.state.chats) this.state.chats = {}
    const list = (this.state.chats[botId] ??= [])
    const entry: BotChatMessage = {
      id: `msg_${randomUUID().slice(0, 10)}`,
      botId,
      timestamp: nowMs(),
      ...msg,
    }
    list.push(entry)
    if (list.length > 100) {
      this.state.chats[botId] = list.slice(-100)
    }
    this.persist()
    return { ...entry }
  }

  getChatMessages(botId: string, limit = 8): BotChatMessage[] {
    const list = this.state.chats?.[botId] ?? []
    if (limit <= 0) return list.map((m) => ({ ...m }))
    return list.slice(-limit).map((m) => ({ ...m }))
  }


  clearBotChat(botId: string): void {
    if (this.state.chats) delete this.state.chats[botId]
    const bot = this.state.bots.find((b) => b.id === botId)
    if (bot) {
      bot.chatSessionId = undefined
      bot.updatedAt = nowMs()
    }
    this.persist()
  }

  getProjectMemory(cwd: string): ProjectMemoryRecord {
    const key = cwd.trim() || process.cwd()
    const existing = this.state.projectMemories?.[key]
    if (existing) {
      return {
        ...existing,
        completedMilestones: [...existing.completedMilestones],
        openIssues: [...existing.openIssues],
      }
    }
    return {
      cwd: key,
      architectureNotes: '',
      completedMilestones: [],
      openIssues: [],
      updatedAt: nowMs(),
    }
  }

  upsertProjectMemory(
    cwd: string,
    patch: Partial<Pick<ProjectMemoryRecord, 'architectureNotes' | 'completedMilestones' | 'openIssues'>>,
  ): ProjectMemoryRecord {
    const key = cwd.trim() || process.cwd()
    if (!this.state.projectMemories) this.state.projectMemories = {}
    const current = this.getProjectMemory(key)
    const next: ProjectMemoryRecord = {
      cwd: key,
      architectureNotes: patch.architectureNotes ?? current.architectureNotes,
      completedMilestones: (patch.completedMilestones ?? current.completedMilestones).slice(-40),
      openIssues: (patch.openIssues ?? current.openIssues).slice(-30),
      updatedAt: nowMs(),
    }
    this.state.projectMemories[key] = next
    this.pushEventTo(this.state, {
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
      actorRole: 'master',
      type: 'PROJECT_MEMORY_UPDATED',
      message: `总 Bot 更新了项目长期记忆（${path.basename(key) || key}）`,
    })
    this.persist()
    return { ...next }
  }

  createRun(
    goal: string,
    cwd: string,
    opts?: {
      isolateWorktree?: boolean
      autoVerify?: boolean
      requireApproval?: boolean
      taskTimeoutMs?: number
      tokenBudget?: number
      sourceChatBotId?: string
    },
  ): RunRecord {
    const ts = nowMs()
    const run: RunRecord = {
      id: `run_${randomUUID().slice(0, 10)}`,
      goal: goal.trim(),
      cwd,
      masterBotId: MASTER_BOT_ID,
      dispatcherBotId: DISPATCHER_BOT_ID,
      ...(opts?.sourceChatBotId ? { sourceChatBotId: opts.sourceChatBotId } : {}),
      isolateWorktree: Boolean(opts?.isolateWorktree),
      autoVerify: Boolean(opts?.autoVerify),
      requireApproval: Boolean(opts?.requireApproval),
      taskTimeoutMs: opts?.taskTimeoutMs && opts.taskTimeoutMs >= 1000 ? opts.taskTimeoutMs : DEFAULT_TASK_TIMEOUT_MS,
      tokenBudget: opts?.tokenBudget && opts.tokenBudget > 0 ? opts.tokenBudget : undefined,
      tokenUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      status: 'planning',
      createdAt: ts,
      updatedAt: ts,
    }
    this.state.runs.unshift(run)
    this.pushEventTo(this.state, {
      runId: run.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.getBot(MASTER_BOT_ID)?.name ?? '总 Bot',
      actorRole: 'master',
      type: 'RUN_CREATED',
      message: `总 Bot 接收到新目标：${run.goal.slice(0, 80)}`,
    })
    this.persist()
    return { ...run }
  }

  updateRun(
    runId: string,
    patch: Partial<Pick<RunRecord, 'status' | 'masterSessionId' | 'liveActivity' | 'finalReport' | 'error' | 'finishedAt' | 'tokenUsage'>>,
  ): RunRecord {
    const run = this.state.runs.find((r) => r.id === runId)
    if (!run) throw new Error(`未找到 Run: ${runId}`)
    Object.assign(run, patch, { updatedAt: nowMs() })
    this.persist()
    return { ...run }
  }

  addRunTokens(runId: string, delta: TokenUsage): RunRecord | undefined {
    const run = this.state.runs.find((r) => r.id === runId)
    if (!run) return undefined
    const prev = run.tokenUsage ?? { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
    run.tokenUsage = {
      inputTokens: prev.inputTokens + delta.inputTokens,
      outputTokens: prev.outputTokens + delta.outputTokens,
      totalTokens: prev.totalTokens + delta.totalTokens,
    }
    run.updatedAt = nowMs()
    this.persist()
    return { ...run }
  }

  getRun(runId: string): RunRecord | undefined {
    return this.state.runs.find((r) => r.id === runId)
  }

  createTasks(
    runId: string,
    items: CreateTaskBlueprint[],
    defaultTimeoutMs = DEFAULT_TASK_TIMEOUT_MS,
    defaultApproval = false,
  ): TaskRecord[] {
    const ts = nowMs()
    const ids = items.map(() => `tsk_${randomUUID().slice(0, 10)}`)

    const depMatrix = items.map((item, idx) => {
      const raw = Array.isArray(item.dependsOnIndices) ? item.dependsOnIndices : []
      return raw
        .filter((d) => Number.isInteger(d) && d >= 0 && d < items.length && d !== idx)
        .filter((d, pos, arr) => arr.indexOf(d) === pos)
    })

    const visiting = new Set<number>()
    const visited = new Set<number>()
    const cleanDeps = depMatrix.map((d) => [...d])
    const breakCycles = (node: number): void => {
      visiting.add(node)
      cleanDeps[node] = cleanDeps[node].filter((dep) => {
        if (visiting.has(dep)) return false
        if (!visited.has(dep)) breakCycles(dep)
        return true
      })
      visiting.delete(node)
      visited.add(node)
    }
    for (let i = 0; i < items.length; i++) {
      if (!visited.has(i)) breakCycles(i)
    }

    const created: TaskRecord[] = items.map((item, idx) => {
      const dependsOn = cleanDeps[idx].map((d) => ids[d])
      const blocked = dependsOn.length > 0
      return {
        id: ids[idx],
        runId,
        title: item.title.trim() || '未命名子任务',
        description: item.description.trim() || item.title.trim(),
        requiredCapabilities: item.requiredCapabilities.map((c) => c.trim().toLowerCase()).filter(Boolean),
        dependsOn,
        verifyCommand: item.verifyCommand?.trim() || undefined,
        requiresReview: Boolean(item.requiresReview),
        requiresApproval: item.requiresApproval ?? defaultApproval,
        reworkCount: 0,
        maxRework: 2,
        timeoutMs: item.timeoutMs && item.timeoutMs >= 1000 ? item.timeoutMs : defaultTimeoutMs,
        assignedByBotId: DISPATCHER_BOT_ID,
        assignedToBotId: null,
        failedBotIds: [],
        status: blocked ? 'BLOCKED' : 'QUEUED',
        revision: 1,
        attempt: 0,
        maxAttempts: 3,
        dispatchReason: blocked
          ? `等待前置任务完成后自动解锁（${dependsOn.length} 项依赖）`
          : '等待分配 Bot 调度',
        createdAt: ts,
        updatedAt: ts,
      }
    })

    this.state.tasks.unshift(...[...created].reverse())
    this.persist()
    return created.map((t) => ({ ...t }))
  }

  getTask(taskId: string): TaskRecord | undefined {
    return this.state.tasks.find((t) => t.id === taskId)
  }

  listTasksForRun(runId: string): TaskRecord[] {
    return this.state.tasks.filter((t) => t.runId === runId).map((t) => ({ ...t }))
  }

  listRunningTasks(): TaskRecord[] {
    return this.state.tasks.filter((t) => t.status === 'RUNNING').map((t) => ({ ...t }))
  }

  updateTaskCas(
    taskId: string,
    expectedRevision: number,
    patch: Partial<Omit<TaskRecord, 'id' | 'runId' | 'revision' | 'createdAt'>>,
  ): TaskRecord {
    const task = this.state.tasks.find((t) => t.id === taskId)
    if (!task) throw new Error(`未找到 Task: ${taskId}`)
    if (task.revision !== expectedRevision) {
      throw new Error(`CAS 冲突：Task ${taskId} 当前版本 ${task.revision} != 期望 ${expectedRevision}`)
    }
    Object.assign(task, patch, {
      revision: task.revision + 1,
      updatedAt: nowMs(),
    })
    this.persist()
    return { ...task }
  }

  setTaskLiveProgress(taskId: string, progress: { output?: string; activity?: string; steps?: string[] }): void {
    const task = this.state.tasks.find((t) => t.id === taskId)
    if (!task || task.status !== 'RUNNING') return
    if (progress.output !== undefined) task.liveOutput = progress.output.slice(-1500)
    if (progress.activity !== undefined) task.liveActivity = progress.activity
    if (progress.steps !== undefined) task.liveSteps = progress.steps.slice(-6)
  }

  bumpBotStat(botId: string, kind: 'assigned' | 'succeeded' | 'failed'): void {
    const bot = this.state.bots.find((b) => b.id === botId)
    if (!bot) return
    if (kind === 'assigned') bot.stats.totalAssigned += 1
    if (kind === 'succeeded') bot.stats.succeeded += 1
    if (kind === 'failed') bot.stats.failed += 1
    bot.updatedAt = nowMs()
    this.persist()
  }

  getActiveTaskCount(botId: string): number {
    return this.state.tasks.filter(
      (t) =>
        t.assignedToBotId === botId &&
        (t.status === 'DISPATCHED' ||
          t.status === 'RUNNING' ||
          t.status === 'VERIFYING' ||
          t.status === 'WAIT_APPROVAL'),
    ).length
  }

  clearEvents(): void {
    this.state.events = []
    this.persist()
  }

  snapshot(
    engine: EngineStatus,
    liveChats: Record<string, LiveChatStream> = {},
  ): ControlTowerSnapshot {
    const loads: BotLiveLoad[] = this.state.bots.map((bot) => {
      if (!bot.enabled) {
        return { botId: bot.id, activeTasks: 0, status: 'offline' }
      }
      if (bot.role === 'master') {
        const activeMaster = this.state.runs.filter(
          (r) => r.status === 'planning' || r.status === 'aggregating',
        ).length
        return { botId: bot.id, activeTasks: activeMaster, status: activeMaster > 0 ? 'busy' : 'idle' }
      }
      if (bot.role === 'dispatcher') {
        const queued = this.state.tasks.filter((t) => t.status === 'QUEUED' || t.status === 'DISPATCHED').length
        return { botId: bot.id, activeTasks: queued, status: queued > 0 ? 'busy' : 'idle' }
      }
      const activeTasks = this.getActiveTaskCount(bot.id)
      return {
        botId: bot.id,
        activeTasks,
        status: activeTasks > 0 ? 'busy' : 'idle',
      }
    })

    return {
      bots: this.listBots(),
      loads,
      runs: this.state.runs.map((r) => ({ ...r })),
      tasks: this.state.tasks.map((t) => ({ ...t })),
      events: this.state.events.map((e) => ({ ...e })),
      chats: Object.fromEntries(
        Object.entries(this.state.chats ?? {}).map(([k, arr]) => [k, arr.map((m) => ({ ...m }))]),
      ),
      liveChats: { ...liveChats },
      projectMemories: Object.fromEntries(
        Object.entries(this.state.projectMemories ?? {}).map(([k, m]) => [
          k,
          { ...m, completedMilestones: [...m.completedMilestones], openIssues: [...m.openIssues] },
        ]),
      ),
      engine,
      serverTime: nowMs(),
    }
  }
}
