import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Button,
  IconChevronDownOutlineRegular,
  IconPlusOutlineRegular,
  IconRefreshOutlineRegular,
  IconStopFillRegular,
  IconTrashOutlineRegular,
  MarkdownText,
  Modal,
  StateDot,
  Switch,
  Tag,
  UserMessageBubble,
  type MarkdownLabels,
  type StateDotState,
  type TagTone,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  BotProfile,
  BotRuntimeStatus,
  ControlTowerSnapshot,
  RunRecord,
  TaskRecord,
  TaskStatus,
} from '../shared/types.ts'
import {
  abortBotChat,
  approveTask,
  cancelRun,
  cleanupTaskWorktreeApi,
  clearBotChat,
  clearEvents,
  deleteBot,
  fetchSnapshot,
  mergeTaskWorktreeApi,
  reassignTask,
  rejectTask,
  retryTask,
  sendBotChat,
  startRun,
  upsertBot,
  upsertProjectMemory,
} from './api.ts'

export interface BotControlTowerInjected {
  openSession?: (sessionId: string) => void
}

interface BotFormState {
  id?: string
  role?: BotProfile['role']
  name: string
  description: string
  capabilitiesText: string
  systemPrompt: string
  maxConcurrency: number
  enabled: boolean
  provider: string
  model: string
  reasoningEffort: string
}

const MARKDOWN_LABELS: MarkdownLabels = {
  footnotes: '脚注',
  code: {
    codeLabel: '代码',
    wrapLabel: '自动换行',
    unwrapLabel: '取消换行',
  },
}

function emptyBotForm(): BotFormState {
  return {
    role: 'worker',
    name: '',
    description: '',
    capabilitiesText: 'general, analysis',
    systemPrompt: '',
    maxConcurrency: 2,
    enabled: true,
    provider: '',
    model: '',
    reasoningEffort: '',
  }
}

function formatBotModelLabel(
  bot: Pick<BotProfile, 'provider' | 'model' | 'reasoningEffort'>,
  defaultModel?: { provider: string; model: string; reasoningEffort?: string },
): string {
  if (bot.provider && bot.model) {
    return bot.reasoningEffort
      ? `${bot.provider} / ${bot.model} (${bot.reasoningEffort})`
      : `${bot.provider} / ${bot.model}`
  }
  if (defaultModel) {
    return `默认 (${defaultModel.provider} / ${defaultModel.model})`
  }
  return '跟随 DSH 全局默认模型'
}

function botStatusDot(status: BotRuntimeStatus): StateDotState {
  if (status === 'busy') return 'ongoing'
  if (status === 'offline') return 'idle'
  return 'done'
}

function taskStatusDot(status: TaskStatus): StateDotState {
  switch (status) {
    case 'RUNNING':
    case 'DISPATCHED':
    case 'VERIFYING':
      return 'ongoing'
    case 'BLOCKED':
    case 'QUEUED':
    case 'CREATED':
    case 'WAIT_APPROVAL':
      return 'warning'
    case 'SUCCEEDED':
      return 'done'
    case 'FAILED':
    case 'CANCELLED':
      return 'error'
  }
}

function taskStatusTone(status: TaskStatus): TagTone {
  switch (status) {
    case 'SUCCEEDED':
      return 'success'
    case 'RUNNING':
    case 'DISPATCHED':
    case 'VERIFYING':
      return 'info'
    case 'BLOCKED':
    case 'QUEUED':
    case 'CREATED':
    case 'WAIT_APPROVAL':
      return 'warning'
    case 'FAILED':
    case 'CANCELLED':
      return 'danger'
  }
}

function runStatusLabel(status: RunRecord['status']): string {
  switch (status) {
    case 'planning':
      return '总 Bot 拆解中'
    case 'running':
      return '协同执行中'
    case 'aggregating':
      return '总 Bot 汇总中'
    case 'completed':
      return '已完成'
    case 'failed':
      return '执行失败'
    case 'cancelled':
      return '已终止'
  }
}

function formatTime(ts: number): string {
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export function BotControlTowerPage({ openSession }: BotControlTowerInjected) {
  const [snapshot, setSnapshot] = useState<ControlTowerSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'chat' | 'dispatch' | 'roster'>('chat')

  const [chatBotId, setChatBotId] = useState<string>('bot-master')
  const [chatInput, setChatInput] = useState('')
  const [sendingChat, setSendingChat] = useState(false)
  const chatStreamRef = useRef<HTMLDivElement | null>(null)
  const chatEndRef = useRef<HTMLDivElement | null>(null)
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const stickToBottomRef = useRef(true)
  const boardScrollRef = useRef<HTMLDivElement | null>(null)
  const [showBoardScrollBottom, setShowBoardScrollBottom] = useState(false)

  const [goal, setGoal] = useState('')
  const [selectedCwd, setSelectedCwd] = useState(() => {
    try {
      return typeof window !== 'undefined' ? window.localStorage.getItem('dsbot:selectedCwd') || '' : ''
    } catch {
      return ''
    }
  })
  const [preferredBotId, setPreferredBotId] = useState('')
  const [isolateWorktree, setIsolateWorktree] = useState(true)
  const [autoVerify, setAutoVerify] = useState(true)
  const [requireApproval, setRequireApproval] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [submittingRun, setSubmittingRun] = useState(false)
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null)
  const [memoryModalOpen, setMemoryModalOpen] = useState(false)
  const [memoryDraft, setMemoryDraft] = useState('')
  const [savingMemory, setSavingMemory] = useState(false)

  const [modalOpen, setModalOpen] = useState(false)
  const [botForm, setBotForm] = useState<BotFormState>(emptyBotForm)
  const [savingBot, setSavingBot] = useState(false)

  const reload = useCallback(async () => {
    try {
      const next = await fetchSnapshot()
      setSnapshot(next)
      setError(null)
      setSelectedCwd((prev) => {
        if (prev && (!next.engine.workspaces.length || next.engine.workspaces.some((w) => w.path === prev))) {
          return prev
        }
        return prev || next.engine.defaultCwd
      })
      setSelectedRunId((prev) => {
        if (prev && next.runs.some((r) => r.id === prev)) return prev
        return next.runs[0]?.id ?? null
      })
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  const hasActiveWork = useMemo(() => {
    if (!snapshot) return false
    return snapshot.runs.some(
      (r) => r.status === 'planning' || r.status === 'running' || r.status === 'aggregating',
    )
  }, [snapshot])

  useEffect(() => {
    const hasLiveChat = sendingChat || Object.keys(snapshot?.liveChats ?? {}).length > 0
    const intervalMs = hasLiveChat ? 500 : hasActiveWork ? 1000 : 5000
    const timer = window.setInterval(() => {
      void reload()
    }, intervalMs)
    return () => window.clearInterval(timer)
  }, [hasActiveWork, reload, sendingChat, snapshot?.liveChats])

  const botMap = useMemo(() => {
    const map = new Map<string, BotProfile>()
    for (const b of snapshot?.bots ?? []) map.set(b.id, b)
    return map
  }, [snapshot])

  const loadMap = useMemo(() => {
    const map = new Map<string, { activeTasks: number; status: BotRuntimeStatus }>()
    for (const l of snapshot?.loads ?? []) map.set(l.botId, l)
    return map
  }, [snapshot])

  const masterBot = useMemo(
    () => snapshot?.bots.find((b) => b.role === 'master'),
    [snapshot],
  )
  const dispatcherBot = useMemo(
    () => snapshot?.bots.find((b) => b.role === 'dispatcher'),
    [snapshot],
  )
  const workerBots = useMemo(
    () => (snapshot?.bots ?? []).filter((b) => b.role === 'worker'),
    [snapshot],
  )
  const enabledWorkers = useMemo(
    () => workerBots.filter((b) => b.enabled),
    [workerBots],
  )

  const activeChatBot = useMemo(
    () => botMap.get(chatBotId) ?? masterBot ?? snapshot?.bots[0] ?? null,
    [botMap, chatBotId, masterBot, snapshot],
  )

  const activeChatMessages = useMemo(() => {
    if (!snapshot || !activeChatBot) return []
    return snapshot.chats?.[activeChatBot.id] ?? []
  }, [snapshot, activeChatBot])

  const updateScrollState = useCallback(() => {
    const el = chatStreamRef.current
    if (!el) return
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const atBottom = distanceToBottom <= 64
    stickToBottomRef.current = atBottom
    setShowScrollBottom(!atBottom && el.scrollHeight > el.clientHeight + 80)
  }, [])

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'smooth') => {
    const el = chatStreamRef.current
    if (el) {
      el.scrollTo({ top: el.scrollHeight, behavior })
      stickToBottomRef.current = true
      setShowScrollBottom(false)
    } else {
      chatEndRef.current?.scrollIntoView({ behavior })
    }
  }, [])

  const activeLiveChat = activeChatBot ? snapshot?.liveChats?.[activeChatBot.id] : undefined

  const activeBotWork = useMemo(() => {
    if (!snapshot || !activeChatBot) return { runs: [] as RunRecord[], tasks: [] as TaskRecord[] }
    const activeRuns = snapshot.runs.filter(
      (r) => r.status === 'planning' || r.status === 'running' || r.status === 'aggregating',
    )
    if (activeChatBot.role === 'master') {
      return {
        runs: activeRuns,
        tasks: snapshot.tasks.filter(
          (t) => t.status === 'RUNNING' || t.status === 'VERIFYING' || t.status === 'WAIT_APPROVAL',
        ),
      }
    }
    if (activeChatBot.role === 'dispatcher') {
      return {
        runs: activeRuns,
        tasks: snapshot.tasks.filter(
          (t) => t.status === 'QUEUED' || t.status === 'DISPATCHED' || t.status === 'BLOCKED',
        ),
      }
    }
    return {
      runs: activeRuns.filter((r) =>
        snapshot.tasks.some(
          (t) =>
            t.runId === r.id &&
            t.assignedToBotId === activeChatBot.id &&
            (t.status === 'DISPATCHED' || t.status === 'RUNNING' || t.status === 'VERIFYING' || t.status === 'WAIT_APPROVAL'),
        ),
      ),
      tasks: snapshot.tasks.filter(
        (t) =>
          t.assignedToBotId === activeChatBot.id &&
          (t.status === 'DISPATCHED' || t.status === 'RUNNING' || t.status === 'VERIFYING' || t.status === 'WAIT_APPROVAL'),
      ),
    }
  }, [snapshot, activeChatBot])

  useEffect(() => {
    if (tab !== 'chat') return
    if (stickToBottomRef.current) {
      scrollToBottom('auto')
    } else {
      updateScrollState()
    }
  }, [tab, activeChatBot?.id, activeChatMessages.length, activeLiveChat?.text, activeLiveChat?.activity, activeBotWork.tasks.length, sendingChat, scrollToBottom, updateScrollState])

  const currentRun = useMemo(() => {
    if (!snapshot || snapshot.runs.length === 0) return null
    return snapshot.runs.find((r) => r.id === selectedRunId) ?? snapshot.runs[0]
  }, [snapshot, selectedRunId])

  const currentTasks = useMemo(() => {
    if (!snapshot || !currentRun) return []
    return snapshot.tasks.filter((t) => t.runId === currentRun.id)
  }, [snapshot, currentRun])

  const openChatWith = (botId: string) => {
    stickToBottomRef.current = true
    setChatBotId(botId)
    setTab('chat')
  }

  const handleSendChat = async (overrideText?: string) => {
    const text = (overrideText ?? chatInput).trim()
    if (!activeChatBot || !text || sendingChat) return
    stickToBottomRef.current = true
    setSendingChat(true)
    setError(null)
    if (!overrideText) setChatInput('')
    try {
      const res = await sendBotChat(activeChatBot.id, text, selectedCwd || undefined)
      setSnapshot(res.snapshot)
      if (res.dispatchedRun) {
        setSelectedRunId(res.dispatchedRun.id)
        setNotice(`「${activeChatBot.name}」已将指令拆解并派发团队执行（Run: ${res.dispatchedRun.id}），可切换至「任务调度看板」查看实时进度。`)
      }
      setError(err instanceof Error ? err.message : String(err))
      if (!overrideText) setChatInput(text)
    } finally {
      setSendingChat(false)
    }
  }

  const handleDispatchFromChat = async () => {
    const text = chatInput.trim()
    if (!text || submittingRun) return
    setSubmittingRun(true)
    setError(null)
    try {
      const preferred = activeChatBot && activeChatBot.role === 'worker' ? activeChatBot.id : undefined
      const res = await startRun({
        goal: text,
        cwd: selectedCwd || undefined,
        preferredBotId: preferred,
        sourceChatBotId: activeChatBot?.id,
        isolateWorktree,
        autoVerify,
        requireApproval,
      })
      setSnapshot(res.snapshot)
      setSelectedRunId(res.run.id)
      setChatInput('')
      setTab('dispatch')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmittingRun(false)
    }
  }

  const handleInlineBotModelChange = async (bot: BotProfile, rawValue: string) => {
    setError(null)
    let provider: string | undefined
    let model: string | undefined
    if (rawValue) {
      const idx = rawValue.indexOf('::')
      provider = rawValue.slice(0, idx)
      model = rawValue.slice(idx + 2)
    }
    try {
      const res = await upsertBot({
        id: bot.id,
        name: bot.name,
        role: bot.role === 'dispatcher' ? 'dispatcher' : undefined,
        description: bot.description,
        capabilities: bot.capabilities,
        systemPrompt: bot.systemPrompt,
        maxConcurrency: bot.maxConcurrency,
        enabled: bot.enabled,
        provider,
        model,
        reasoningEffort: undefined,
      })
      setSnapshot(res.snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleInlineBotEffortChange = async (bot: BotProfile, effort: string) => {
    setError(null)
    try {
      const res = await upsertBot({
        id: bot.id,
        name: bot.name,
        role: bot.role === 'dispatcher' ? 'dispatcher' : undefined,
        description: bot.description,
        capabilities: bot.capabilities,
        systemPrompt: bot.systemPrompt,
        maxConcurrency: bot.maxConcurrency,
        enabled: bot.enabled,
        provider: bot.provider,
        model: bot.model,
        reasoningEffort: effort || undefined,
      })
      setSnapshot(res.snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleAbortChat = async () => {
    if (!activeChatBot) return
    try {
      const res = await abortBotChat(activeChatBot.id)
      setSnapshot(res.snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleApproveTask = async (taskId: string) => {
    try {
      const res = await approveTask(taskId)
      setSnapshot(res.snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleRejectTask = async (taskId: string) => {
    try {
      const res = await rejectTask(taskId, '人工审批驳回，请核对细节并修正')
      setSnapshot(res.snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleMergeWorktree = async (taskId: string) => {
    try {
      const res = await mergeTaskWorktreeApi(taskId)
      setSnapshot(res.snapshot)
      setNotice(res.message)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleCleanupWorktree = async (taskId: string) => {
    try {
      const res = await cleanupTaskWorktreeApi(taskId)
      setSnapshot(res.snapshot)
      setNotice(res.message)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleClearChat = async () => {
    if (!activeChatBot) return
    try {
      const res = await clearBotChat(activeChatBot.id)
      setSnapshot(res.snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleStartRun = async () => {
    const text = goal.trim()
    if (!text || submittingRun) return
    setSubmittingRun(true)
    setError(null)
    try {
      const res = await startRun({
        goal: text,
        cwd: selectedCwd || undefined,
        preferredBotId: preferredBotId || undefined,
        isolateWorktree,
        autoVerify,
        requireApproval,
      })
      setSnapshot(res.snapshot)
      setSelectedRunId(res.run.id)
      setGoal('')
      setTab('dispatch')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmittingRun(false)
    }
  }

  const openCreateModal = () => {
    setBotForm(emptyBotForm())
    setModalOpen(true)
  }

  const openEditModal = (bot: BotProfile) => {
    setBotForm({
      id: bot.id,
      role: bot.role,
      name: bot.name,
      description: bot.description,
      capabilitiesText: bot.capabilities.join(', '),
      systemPrompt: bot.systemPrompt,
      maxConcurrency: bot.maxConcurrency,
      enabled: bot.enabled,
      provider: bot.provider ?? '',
      model: bot.model ?? '',
      reasoningEffort: bot.reasoningEffort ?? '',
    })
    setModalOpen(true)
  }

  const handleSaveBot = async () => {
    if (!botForm.name.trim() || savingBot) return
    setSavingBot(true)
    setError(null)
    try {
      const capabilities = botForm.capabilitiesText
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean)
      const res = await upsertBot({
        id: botForm.id,
        name: botForm.name,
        role: botForm.role === 'dispatcher' ? 'dispatcher' : 'worker',
        description: botForm.description,
        capabilities,
        systemPrompt: botForm.systemPrompt,
        maxConcurrency: botForm.maxConcurrency,
        enabled: botForm.enabled,
        provider: botForm.provider || undefined,
        model: botForm.model || undefined,
        reasoningEffort: botForm.reasoningEffort || undefined,
      })
      setSnapshot(res.snapshot)
      setModalOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSavingBot(false)
    }
  }

  const handleToggleBot = async (bot: BotProfile, nextEnabled: boolean) => {
    try {
      const res = await upsertBot({
        id: bot.id,
        name: bot.name,
        description: bot.description,
        capabilities: bot.capabilities,
        systemPrompt: bot.systemPrompt,
        maxConcurrency: bot.maxConcurrency,
        enabled: nextEnabled,
        provider: bot.provider,
        model: bot.model,
        reasoningEffort: bot.reasoningEffort,
      })
      setSnapshot(res.snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleDeleteBot = async (botId: string) => {
    try {
      const res = await deleteBot(botId)
      setSnapshot(res.snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleRetryTask = async (taskId: string) => {
    try {
      const res = await retryTask(taskId)
      setSnapshot(res.snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleReassignTask = async (taskId: string, targetBotId: string) => {
    if (!targetBotId) return
    try {
      const res = await reassignTask(taskId, targetBotId)
      setSnapshot(res.snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleCancelRun = async (runId: string) => {
    try {
      const res = await cancelRun(runId)
      setSnapshot(res.snapshot)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const activeCwd = selectedCwd || snapshot?.engine.defaultCwd || ''
  const currentProjectMemory = activeCwd ? snapshot?.projectMemories?.[activeCwd] : undefined

  const openMemoryModal = () => {
    setMemoryDraft(currentProjectMemory?.architectureNotes ?? '')
    setMemoryModalOpen(true)
  }

  const handleSaveMemory = async () => {
    if (!activeCwd || savingMemory) return
    setSavingMemory(true)
    try {
      const res = await upsertProjectMemory({
        cwd: activeCwd,
        architectureNotes: memoryDraft,
      })
      setSnapshot(res.snapshot)
      setMemoryModalOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSavingMemory(false)
    }
  }

  const masterLoad = masterBot ? loadMap.get(masterBot.id) : undefined
  const dispatcherLoad = dispatcherBot ? loadMap.get(dispatcherBot.id) : undefined
  const totalBusyWorkers = workerBots.reduce((acc, w) => acc + (loadMap.get(w.id)?.activeTasks ?? 0), 0)

  return (
    <div className="dsbot-page">
      {/* 固定顶栏：永远不被滚动裁切 */}
      <header className="dsbot-topbar">
        <div className="dsbot-topbar-left">
          <h1 className="dsbot-brand-title">DeepSeek Bot</h1>
          <Tag tone={snapshot?.engine.dshEngineReady ? 'success' : 'warning'}>
            {snapshot?.engine.dshEngineReady ? '引擎就绪' : '待连接'}
          </Tag>
        </div>

        <nav className="dsbot-nav-tabs" role="tablist" aria-label="视图切换">
          <button
            type="button"
            className="dsbot-tab-btn"
            data-active={tab === 'chat'}
            onClick={() => setTab('chat')}
          >
            Bot 对话工作台
          </button>
          <button
            type="button"
            className="dsbot-tab-btn"
            data-active={tab === 'dispatch'}
            onClick={() => setTab('dispatch')}
          >
            任务调度看板 ({snapshot?.runs.length ?? 0})
          </button>
          <button
            type="button"
            className="dsbot-tab-btn"
            data-active={tab === 'roster'}
            onClick={() => setTab('roster')}
          >
            Bot 名册 ({workerBots.length + 2})
          </button>
        </nav>

        <div className="dsbot-topbar-actions">
          <Button variant="outline" size="sm" icon={<IconRefreshOutlineRegular size={14} />} onClick={() => void reload()}>
            刷新
          </Button>
          <Button variant="primary" size="sm" icon={<IconPlusOutlineRegular size={14} />} onClick={openCreateModal}>
            添加任务 Bot
          </Button>
        </div>
      </header>

      {error && (
        <div className="dsbot-banner-error">
          <span>{error}</span>
          <Button size="sm" variant="ghost" onClick={() => setError(null)}>关闭</Button>
        </div>
      )}
      {notice && (
        <div
          className="dsbot-banner-error"
          style={{
            borderColor: 'color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 35%, transparent)',
            background: 'color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 10%, transparent)',
            color: 'var(--dsw-alias-label-primary)',
          }}
        >
          <span>{notice}</span>
          <Button size="sm" variant="ghost" onClick={() => setNotice(null)}>知道了</Button>
        </div>
      )}

      {loading && !snapshot ? (
        <div className="dsbot-empty">正在加载 DeepSeek Bot...</div>
      ) : tab === 'chat' ? (
        /* ===== 1. 全屏沉浸式 Bot 对话工作台 ===== */
        <div className="dsbot-chat-workspace">
          <aside className="dsbot-chat-sidebar" aria-label="选择对话 Bot">
            <div className="dsbot-chat-group-label">控制层（总控 / 调度）</div>
            {[masterBot, dispatcherBot].filter((b): b is BotProfile => Boolean(b)).map((bot) => {
              const live = loadMap.get(bot.id)
              const count = (snapshot?.chats?.[bot.id] ?? []).length
              return (
                <button
                  key={bot.id}
                  type="button"
                  className="dsbot-chat-contact"
                  data-selected={activeChatBot?.id === bot.id}
                  onClick={() => setChatBotId(bot.id)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
                      <StateDot state={botStatusDot(live?.status ?? 'idle')} />
                      <span>{bot.name}</span>
                    </span>
                    {count > 0 && <Tag tone="neutral">{count}</Tag>}
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' }}>
                    {bot.role === 'master' ? '总 Bot · 统筹全局' : '分配 Bot · 调度路由'}
                  </span>
                </button>
              )
            })}

            <div className="dsbot-chat-group-label" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span>任务 Bot（归属总 Bot）</span>
              <button
                type="button"
                style={{ background: 'none', border: 'none', color: 'var(--dsw-alias-state-business-primary, #4d6bfe)', cursor: 'pointer', fontSize: 11, padding: 0 }}
                onClick={openCreateModal}
              >
                + 新增
              </button>
            </div>
            {workerBots.map((bot) => {
              const live = loadMap.get(bot.id)
              const count = (snapshot?.chats?.[bot.id] ?? []).length
              return (
                <button
                  key={bot.id}
                  type="button"
                  className="dsbot-chat-contact"
                  data-selected={activeChatBot?.id === bot.id}
                  onClick={() => setChatBotId(bot.id)}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600, fontSize: 13 }}>
                      <StateDot state={botStatusDot(live?.status ?? 'idle')} />
                      <span>{bot.name}</span>
                    </span>
                    {count > 0 && <Tag tone="neutral">{count}</Tag>}
                  </div>
                  <span style={{ fontSize: 11, color: 'var(--dsw-alias-label-tertiary)' }}>
                    {formatBotModelLabel(bot, snapshot?.engine.defaultModel)}
                  </span>
                </button>
              )
            })}
          </aside>

          <section className="dsbot-chat-main">
            {activeChatBot ? (
              <>
                <div className="dsbot-chat-header">
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ fontSize: 15 }}>{activeChatBot.name}</strong>
                      <Tag tone={activeChatBot.role === 'master' ? 'solid' : activeChatBot.role === 'dispatcher' ? 'info' : 'success'}>
                        {activeChatBot.role === 'master' ? '总 Bot' : activeChatBot.role === 'dispatcher' ? '分配 Bot' : '任务 Bot'}
                      </Tag>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--dsw-alias-label-secondary)', marginTop: 2 }}>
                      模型：{formatBotModelLabel(activeChatBot, snapshot?.engine.defaultModel)} · {activeChatBot.description}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <Button size="sm" variant="outline" onClick={() => openEditModal(activeChatBot)}>
                      切换模型 / 配置
                    </Button>
                    {activeChatBot.chatSessionId && openSession && (
                      <Button size="sm" variant="outline" onClick={() => openSession(activeChatBot.chatSessionId!)}>
                        用 DSH 主聊天打开
                      </Button>
                    )}
                    {activeChatMessages.length > 0 && (
                      <Button size="sm" variant="ghost" onClick={() => void handleClearChat()}>
                        清空记录
                      </Button>
                    )}
                  </div>
                </div>

                <div className="dsbot-chat-stream-wrap">
                  <div
                    ref={chatStreamRef}
                    className="dsbot-chat-stream"
                    onScroll={updateScrollState}
                  >
                    <div className="dsbot-chat-column">
                      {(activeBotWork.runs.length > 0 || activeBotWork.tasks.length > 0) && (
                        <div className="dsbot-live-progress-banner">
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                              <StateDot state="ongoing" />
                              <span>
                                {activeChatBot.role === 'master'
                                  ? `总 Bot 正在统筹 ${activeBotWork.runs.length} 个团队任务`
                                  : activeChatBot.role === 'dispatcher'
                                    ? `分配 Bot 正在调度 ${activeBotWork.tasks.length} 个待派发任务`
                                    : `「${activeChatBot.name}」正在执行 ${activeBotWork.tasks.length} 个任务`}
                              </span>
                            </span>
                            <Button size="sm" variant="outline" onClick={() => setTab('dispatch')}>
                              查看调度看板 →
                            </Button>
                          </div>

                          {activeChatBot.role === 'master' && activeBotWork.runs.map((run) => {
                            const runTasks = (snapshot?.tasks ?? []).filter((t) => t.runId === run.id)
                            const doneCount = runTasks.filter((t) => t.status === 'SUCCEEDED').length
                            return (
                              <div key={run.id} className="dsbot-task-card" style={{ padding: '10px 12px' }}>
                                <div className="dsbot-task-top">
                                  <span style={{ fontWeight: 600 }}>目标：{run.goal}</span>
                                  <Tag tone="info">
                                    {runStatusLabel(run.status)} · {doneCount}/{runTasks.length}
                                  </Tag>
                                </div>
                                {run.liveActivity && (
                                  <div style={{ fontSize: 12, color: 'var(--dsw-alias-label-secondary)' }}>
                                    当前动作：{run.liveActivity}
                                  </div>
                                )}
                              </div>
                            )
                          })}

                          {activeBotWork.tasks.map((task) => {
                            const assignee = task.assignedToBotId ? botMap.get(task.assignedToBotId) : undefined
                            return (
                              <div key={task.id} className="dsbot-task-card" style={{ padding: '10px 12px' }}>
                                <div className="dsbot-task-top">
                                  <span className="dsbot-task-title">
                                    <StateDot state={taskStatusDot(task.status)} />
                                    <span>{task.title}</span>
                                  </span>
                                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                    {assignee && <Tag tone="neutral">{assignee.name}</Tag>}
                                    <Tag tone={taskStatusTone(task.status)}>{task.status}</Tag>
                                  </div>
                                </div>
                                {task.liveActivity && (
                                  <div style={{ fontSize: 12, color: 'var(--dsw-alias-label-secondary)' }}>
                                    进度：{task.liveActivity}
                                  </div>
                                )}
                                {task.liveSteps && task.liveSteps.length > 0 && (
                                  <div className="dsbot-live-steps">
                                    {task.liveSteps.map((st, idx) => (
                                      <span key={idx} className="dsbot-step-chip">{st}</span>
                                    ))}
                                  </div>
                                )}
                                {task.liveOutput && (
                                  <div className="dsbot-summary-box" style={{ maxHeight: 110 }}>
                                    {task.liveOutput}
                                  </div>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                    {activeChatMessages.length === 0 ? (
                      <div className="dsbot-chat-empty-hero">
                        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600 }}>
                          与「{activeChatBot.name}」开始对话
                        </h2>
                        <p style={{ margin: 0, maxWidth: 540, color: 'var(--dsw-alias-label-secondary)', fontSize: 13 }}>
                          {activeChatBot.role === 'master'
                            ? '总 Bot 统管全部下属 Bot。你可以直接在这里和总 Bot 讨论思路，或者输入复杂目标点击「派发给团队执行」，由总 Bot 拆解并交由分配 Bot 调度任务 Bot 并行完成。'
                            : activeChatBot.role === 'dispatcher'
                              ? '分配 Bot 负责根据能力标签和当前并发负载分配任务。你可以向它询问当前团队分工或调度策略。'
                              : '该任务 Bot 拥有独立的 System Prompt 与绑定模型，隶属总 Bot 管辖。你可以直接和它对话调试方案或单独交办专项工作。'}
                        </p>
                        <div className="dsbot-quick-prompts">
                          {activeChatBot.role === 'master' ? (
                            <>
                              <button type="button" className="dsbot-quick-chip" onClick={() => void handleSendChat('介绍一下你现在管辖的团队成员和各自擅长什么任务？')}>
                                查看团队分工
                              </button>
                              <button type="button" className="dsbot-quick-chip" onClick={() => void handleSendChat('我想做一个自动化需求，请帮我拆解应该怎么分配给各个任务 Bot？')}>
                                请总 Bot 帮我规划拆解
                              </button>
                            </>
                          ) : (
                            <button type="button" className="dsbot-quick-chip" onClick={() => void handleSendChat('请介绍一下你的职责、绑定规范和擅长处理的任务类型。')}>
                              了解该 Bot 能力
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      activeChatMessages.map((m) =>
                        m.sender === 'user' ? (
                          <div key={m.id} className="dsbot-msg-user-row">
                            <div className="dsbot-msg-meta">你 · {formatTime(m.timestamp)}</div>
                            <UserMessageBubble>{m.text}</UserMessageBubble>
                          </div>
                        ) : (
                          <div key={m.id} className="dsbot-msg-bot-row">
                            <div className="dsbot-msg-meta">
                              <span>{activeChatBot.name}</span>
                              <span>·</span>
                              <span>{formatTime(m.timestamp)}</span>
                              {m.modelLabel && (
                                <>
                                  <span>·</span>
                                  <span>{m.modelLabel}</span>
                                </>
                              )}
                            </div>
                            <div className="dsbot-msg-bot-card">
                              <MarkdownText text={m.text} labels={MARKDOWN_LABELS} />
                              {m.dispatchedRunId && (
                                <div style={{ marginTop: 10, paddingTop: 8, borderTop: '1px solid var(--dsw-alias-border-subtle)', display: 'flex', justifyContent: 'flex-end' }}>
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setSelectedRunId(m.dispatchedRunId!)
                                      setTab('dispatch')
                                    }}
                                  >
                                    查看任务调度看板 ({m.dispatchedRunId}) →
                                  </Button>
                                </div>
                              )}
                            </div>
                          </div>
                        ),
                      )
                    )}

                    {(sendingChat || activeLiveChat) && (
                      <div className="dsbot-msg-bot-row">
                        <div className="dsbot-msg-meta">
                          <StateDot state="ongoing" />
                          <span>{activeChatBot.name}</span>
                          <span>·</span>
                          <span>{activeLiveChat?.activity || '正在处理并调用模型...'}</span>
                        </div>
                        <div className="dsbot-msg-bot-card">
                          {activeLiveChat?.steps && activeLiveChat.steps.length > 0 && (
                            <div className="dsbot-live-steps" style={{ marginBottom: activeLiveChat.text ? 10 : 0 }}>
                              {activeLiveChat.steps.map((st, idx) => (
                                <span key={idx} className="dsbot-step-chip">{st}</span>
                              ))}
                            </div>
                          )}
                          {activeLiveChat?.text ? (
                            <MarkdownText
                              text={activeLiveChat.text}
                              streaming
                              labels={MARKDOWN_LABELS}
                            />
                          ) : (
                            <span style={{ color: 'var(--dsw-alias-label-secondary)' }}>
                              {activeLiveChat?.activity || '正在思考并准备回复，请稍候...'}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                      <div ref={chatEndRef} />
                    </div>
                  </div>

                  {showScrollBottom && (
                    <button
                      type="button"
                      className="dsbot-scroll-bottom-btn"
                      onClick={() => scrollToBottom('smooth')}
                      title="快速到达底部"
                      aria-label="快速到达底部"
                    >
                      <IconChevronDownOutlineRegular size={16} />
                    </button>
                  )}
                </div>

                <div className="dsbot-chat-composer-wrap">
                  <div className="dsbot-chat-composer-box">
                    <textarea
                      className="dsbot-chat-input"
                      placeholder={activeChatBot.role === 'master' ? `给「${activeChatBot.name}」发消息：只读分析或直接下达执行指令自动派兵团队（Enter 发送，Shift+Enter 换行）...` : `给「${activeChatBot.name}」发消息（Enter 发送，Shift+Enter 换行）...`}
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          void handleSendChat()
                        }
                      }}
                    />
                    <div className="dsbot-chat-composer-bar">
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', flex: 1, minWidth: 0 }}>
                        <select
                          className="dsbot-select"
                          style={{ height: 30, fontSize: 12, maxWidth: 280 }}
                          value={selectedCwd}
                          onChange={(e) => {
                            const v = e.target.value
                            setSelectedCwd(v)
                            try { if (typeof window !== 'undefined') window.localStorage.setItem('dsbot:selectedCwd', v) } catch {}
                          }}
                          title={`关联工作目录：${selectedCwd || snapshot?.engine.defaultCwd || ''}`}
                        >
                          {snapshot?.engine.workspaces.map((ws) => (
                            <option key={ws.id} value={ws.path}>
                              工作区：{ws.title} ({ws.path})
                            </option>
                          ))}
                          {(!snapshot?.engine.workspaces.length || !snapshot.engine.workspaces.some((w) => w.path === selectedCwd)) && (
                            <option value={selectedCwd || snapshot?.engine.defaultCwd || ''}>
                              目录：{selectedCwd || snapshot?.engine.defaultCwd || '默认目录'}
                            </option>
                          )}
                        </select>

                        <select
                          className="dsbot-select"
                          style={{ height: 30, fontSize: 12, maxWidth: 280 }}
                          value={activeChatBot.provider && activeChatBot.model ? `${activeChatBot.provider}::${activeChatBot.model}` : ''}
                          onChange={(e) => void handleInlineBotModelChange(activeChatBot, e.target.value)}
                          title="切换当前 Bot 使用的模型"
                        >
                          <option value="">
                            模型：跟随默认
                            {snapshot?.engine.defaultModel
                              ? ` (${snapshot.engine.defaultModel.model})`
                              : ''}
                          </option>
                          {(snapshot?.engine.modelCatalog ?? []).map((grp) => (
                            <optgroup key={grp.providerId} label={grp.providerName}>
                              {grp.models.map((m) => (
                                <option key={`${grp.providerId}::${m.id}`} value={`${grp.providerId}::${m.id}`}>
                                  {grp.providerName} · {m.name}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </select>

                        {(() => {
                          const grp = snapshot?.engine.modelCatalog.find((g) => g.providerId === activeChatBot.provider)
                          const modelInfo = grp?.models.find((m) => m.id === activeChatBot.model)
                          const efforts = modelInfo?.efforts ?? []
                          if (!activeChatBot.provider || !activeChatBot.model || efforts.length === 0) return null
                          return (
                            <select
                              className="dsbot-select"
                              style={{ height: 30, fontSize: 12, width: 110 }}
                              value={activeChatBot.reasoningEffort ?? ''}
                              onChange={(e) => void handleInlineBotEffortChange(activeChatBot, e.target.value)}
                              title="切换当前 Bot 思考深度"
                            >
                              <option value="">默认深度</option>
                              {efforts.map((eff) => (
                                <option key={eff} value={eff}>{eff}</option>
                              ))}
                            </select>
                          )
                        })()}
                      </div>

                      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={submittingRun || !chatInput.trim()}
                          onClick={() => void handleDispatchFromChat()}
                          title="将当前输入作为总目标，交给总 Bot 拆解并由分配 Bot 派单执行"
                        >
                          {submittingRun ? '派发中...' : '派发给团队执行'}
                        </Button>
                        {sendingChat ? (
                          <Button
                            size="sm"
                            variant="outline"
                            icon={<IconStopFillRegular size={12} />}
                            onClick={() => void handleAbortChat()}
                          >
                            停止生成
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={!chatInput.trim()}
                            onClick={() => void handleSendChat()}
                          >
                            发送消息
                          </Button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="dsbot-empty">请从左侧选择一个 Bot 开始交流</div>
            )}
          </section>
        </div>
      ) : (
        <div className="dsbot-scroll-wrap">
          <div
            ref={boardScrollRef}
            className="dsbot-scroll"
            onScroll={() => {
              const el = boardScrollRef.current
              if (!el) return
              const dist = el.scrollHeight - el.scrollTop - el.clientHeight
              setShowBoardScrollBottom(dist > 64 && el.scrollHeight > el.clientHeight + 80)
            }}
          >
            <div className="dsbot-container">
            {tab === 'dispatch' ? (
              <>
                {/* 三层角色矩阵 */}
                <section className="dsbot-hierarchy-grid" aria-label="三层 Bot 角色架构">
                  <div className="dsbot-tier-card">
                    <div className="dsbot-tier-head">
                      <span className="dsbot-tier-label">
                        <StateDot state={botStatusDot(masterLoad?.status ?? 'idle')} />
                        <span>1. {masterBot?.name ?? '总 Bot'}</span>
                      </span>
                      <Tag tone="solid">根节点 · 统管全局</Tag>
                    </div>
                    <p className="dsbot-tier-desc">
                      {masterBot?.description ?? '负责接收目标、拆解任务清单、管理全部下属 Bot 并汇总验收。'}
                    </p>
                    <div className="dsbot-tier-meta">
                      <span>管辖 Bot：{1 + workerBots.length} 个</span>
                      <span>·</span>
                      <span>运行中 Run：{masterLoad?.activeTasks ?? 0}</span>
                    </div>
                  </div>

                  <div className="dsbot-tier-card">
                    <div className="dsbot-tier-head">
                      <span className="dsbot-tier-label">
                        <StateDot state={botStatusDot(dispatcherLoad?.status ?? 'idle')} />
                        <span>2. {dispatcherBot?.name ?? '分配 Bot'}</span>
                      </span>
                      <Tag tone="info">直属总 Bot</Tag>
                    </div>
                    <p className="dsbot-tier-desc">
                      {dispatcherBot?.description ?? '依据能力标签、负载与历史成功率决定将任务派发给哪个任务 Bot。'}
                    </p>
                    <div className="dsbot-tier-meta">
                      <span>待派发队列：{dispatcherLoad?.activeTasks ?? 0}</span>
                      <span>·</span>
                      <span>策略：能力匹配 + 负载均衡</span>
                    </div>
                  </div>

                  <div className="dsbot-tier-card">
                    <div className="dsbot-tier-head">
                      <span className="dsbot-tier-label">
                        <StateDot state={totalBusyWorkers > 0 ? 'ongoing' : 'done'} />
                        <span>3. 任务 Bot 执行池</span>
                      </span>
                      <Tag tone="success">已启用 {enabledWorkers.length}/{workerBots.length}</Tag>
                    </div>
                    <p className="dsbot-tier-desc">
                      执行具体子任务的专业 Bot 集群。新增的自定义 Bot 自动受总 Bot 管辖、由分配 Bot 派单。
                    </p>
                    <div className="dsbot-tier-meta">
                      <span>当前并发任务：{totalBusyWorkers}</span>
                      <span>·</span>
                      <span>
                        <button
                          type="button"
                          style={{ background: 'none', border: 'none', padding: 0, color: 'inherit', textDecoration: 'underline', cursor: 'pointer', font: 'inherit' }}
                          onClick={() => setTab('roster')}
                        >
                          管理所有任务 Bot →
                        </button>
                      </span>
                    </div>
                  </div>
                </section>

                {/* 下达任务给总 Bot */}
                <section className="dsbot-composer">
                  <div className="dsbot-panel-head">
                    <h2 className="dsbot-panel-title">向总 Bot 下达团队任务</h2>
                    <span style={{ fontSize: 12, color: 'var(--dsw-alias-label-secondary)' }}>
                      流程：你 → 总 Bot 拆解 → 分配 Bot 派单 → 任务 Bot 并行执行 → 总 Bot 汇总
                    </span>
                  </div>
                  <textarea
                    className="dsbot-textarea"
                    placeholder="输入你要完成的复杂任务目标，总 Bot 会自动拆解任务并交给分配 Bot 派发给最合适的任务 Bot..."
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                  />
                  <div className="dsbot-composer-row">
                    <select
                      className="dsbot-select"
                      value={selectedCwd}
                      onChange={(e) => {
                        const v = e.target.value
                        setSelectedCwd(v)
                        try { if (typeof window !== 'undefined') window.localStorage.setItem('dsbot:selectedCwd', v) } catch {}
                      }}
                      title="选择工作目录"
                      style={{ minWidth: 220, flex: 1 }}
                    >
                      {snapshot?.engine.workspaces.map((ws) => (
                        <option key={ws.id} value={ws.path}>
                          工作区：{ws.title} ({ws.path})
                        </option>
                      ))}
                      {(!snapshot?.engine.workspaces.length || !snapshot.engine.workspaces.some((w) => w.path === selectedCwd)) && (
                        <option value={selectedCwd || snapshot?.engine.defaultCwd || ''}>
                          目录：{selectedCwd || snapshot?.engine.defaultCwd || '默认目录'}
                        </option>
                      )}
                    </select>

                    <select
                      className="dsbot-select"
                      value={preferredBotId}
                      onChange={(e) => setPreferredBotId(e.target.value)}
                      title="派单策略"
                    >
                      <option value="">派单方式：分配 Bot 智能匹配（推荐）</option>
                      {enabledWorkers.map((w) => (
                        <option key={w.id} value={w.id}>
                          优先派发给：{w.name}
                        </option>
                      ))}
                    </select>

                    <Button
                      variant="outline"
                      onClick={openMemoryModal}
                      title="查看或编辑当前工作区的项目长期记忆账本"
                    >
                      项目记忆 ({currentProjectMemory?.completedMilestones.length ?? 0})
                    </Button>

                    <Button
                      variant="primary"
                      disabled={submittingRun || !goal.trim()}
                      onClick={() => void handleStartRun()}
                    >
                      {submittingRun ? '总 Bot 启动中...' : '下达给总 Bot'}
                    </Button>
                  </div>
                  <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', alignItems: 'center', fontSize: 12, color: 'var(--dsw-alias-label-secondary)' }}>
                    <Switch checked={autoVerify} label="开启质量验收门禁（Verify-Fix 自动返工）" onChange={setAutoVerify} />
                    <span>质量验收门禁（Verify-Fix）</span>
                    <Switch checked={isolateWorktree} label="开启 Git Worktree 隔离（防并发写冲突）" onChange={setIsolateWorktree} />
                    <span>Git Worktree 隔离</span>
                    <Switch checked={requireApproval} label="完成后需人工审批确认" onChange={setRequireApproval} />
                    <span>人工审批闸门（HITL）</span>
                  </div>
                </section>

                <div className="dsbot-split">
                  <div className="dsbot-panel">
                    <div className="dsbot-panel-head">
                      <h3 className="dsbot-panel-title">任务执行看板</h3>
                      {currentRun && (currentRun.status === 'planning' || currentRun.status === 'running' || currentRun.status === 'aggregating') && (
                        <Button
                          size="sm"
                          variant="outline"
                          icon={<IconStopFillRegular size={12} />}
                          onClick={() => void handleCancelRun(currentRun.id)}
                        >
                          终止本次 Run
                        </Button>
                      )}
                    </div>

                    {snapshot && snapshot.runs.length > 0 ? (
                      <>
                        <div className="dsbot-run-pills">
                          {snapshot.runs.slice(0, 8).map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              className="dsbot-run-pill"
                              data-selected={currentRun?.id === r.id}
                              onClick={() => setSelectedRunId(r.id)}
                              title={r.goal}
                            >
                              <StateDot
                                state={
                                  r.status === 'completed'
                                    ? 'done'
                                    : r.status === 'failed' || r.status === 'cancelled'
                                      ? 'error'
                                      : 'ongoing'
                                }
                              />
                              <span className="dsbot-run-pill-text">{r.goal}</span>
                            </button>
                          ))}
                        </div>

                        {currentRun && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                            <div className="dsbot-task-card">
                              <div className="dsbot-task-top">
                                <span className="dsbot-task-title">
                                  总 Bot 目标：{currentRun.goal}
                                </span>
                                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                                  {currentRun.tokenUsage && currentRun.tokenUsage.totalTokens > 0 && (
                                    <Tag tone="neutral">{currentRun.tokenUsage.totalTokens.toLocaleString()} tokens</Tag>
                                  )}
                                  <Tag tone={currentRun.status === 'completed' ? 'success' : currentRun.status === 'failed' ? 'danger' : 'info'}>
                                    {runStatusLabel(currentRun.status)}
                                  </Tag>
                                  {currentRun.masterSessionId && openSession && (
                                    <Button size="sm" variant="ghost" onClick={() => openSession(currentRun.masterSessionId!)}>
                                      打开总 Bot 会话
                                    </Button>
                                  )}
                                </div>
                              </div>
                              {currentRun.error && (
                                <div style={{ color: 'var(--dsw-alias-state-error-primary, #e5484d)', fontSize: 12 }}>
                                  错误：{currentRun.error}
                                </div>
                              )}
                              {currentRun.finalReport && (
                                <div className="dsbot-summary-box">
                                  <div style={{ fontWeight: 600, marginBottom: 4 }}>总 Bot 最终汇总：</div>
                                  {currentRun.finalReport}
                                </div>
                              )}
                            </div>

                            {currentTasks.length === 0 ? (
                              <div className="dsbot-empty">
                                总 Bot 正在拆解任务清单，请稍候...
                              </div>
                            ) : (
                              currentTasks.map((task: TaskRecord) => {
                                const dispatcher = botMap.get(task.assignedByBotId)
                                const assignee = task.assignedToBotId ? botMap.get(task.assignedToBotId) : undefined
                                return (
                                  <div key={task.id} className="dsbot-task-card">
                                    <div className="dsbot-task-top">
                                      <span className="dsbot-task-title">
                                        <StateDot state={taskStatusDot(task.status)} />
                                        <span>{task.title}</span>
                                      </span>
                                      <Tag tone={taskStatusTone(task.status)}>{task.status}</Tag>
                                    </div>

                                    <div className="dsbot-route-badge">
                                      <span>{dispatcher?.name ?? '分配 Bot'}</span>
                                      <span>→</span>
                                      <strong style={{ color: 'var(--dsw-alias-label-primary)' }}>
                                        {assignee?.name ?? '排队待分配'}
                                      </strong>
                                      {task.requiredCapabilities.length > 0 && (
                                        <span>· 需求 [{task.requiredCapabilities.join(', ')}]</span>
                                      )}
                                      {task.dependsOn.length > 0 && (
                                        <span>· 依赖 {task.dependsOn.length} 项前置任务</span>
                                      )}
                                      {task.reworkCount > 0 && (
                                        <span>· 已返工 {task.reworkCount}/{task.maxRework} 次</span>
                                      )}
                                      {task.worktreeBranch && (
                                        <span>· 分支 {task.worktreeBranch}</span>
                                      )}
                                    </div>

                                    <p className="dsbot-reason">派单依据：{task.dispatchReason}</p>

                                    {task.resultSummary && (
                                      <div className="dsbot-summary-box">{task.resultSummary}</div>
                                    )}
                                    {task.error && (
                                      <div style={{ color: 'var(--dsw-alias-state-error-primary, #e5484d)', fontSize: 12 }}>
                                        执行异常：{task.error}
                                      </div>
                                    )}

                                    <div className="dsbot-task-actions">
                                      {task.status === 'WAIT_APPROVAL' && (
                                        <>
                                          <Button size="sm" variant="primary" onClick={() => void handleApproveTask(task.id)}>
                                            批准通过
                                          </Button>
                                          <Button size="sm" variant="outline" onClick={() => void handleRejectTask(task.id)}>
                                            驳回返工
                                          </Button>
                                        </>
                                      )}
                                      {task.worktreeBranch && !task.worktreeMerged && !task.worktreeCleaned && task.status === 'SUCCEEDED' && (
                                        <Button size="sm" variant="primary" onClick={() => void handleMergeWorktree(task.id)}>
                                          合入主分支
                                        </Button>
                                      )}
                                      {task.worktreePath && !task.worktreeCleaned && (
                                        <Button size="sm" variant="outline" onClick={() => void handleCleanupWorktree(task.id)}>
                                          {task.worktreeMerged ? '清理 Worktree' : '丢弃并清理 Worktree'}
                                        </Button>
                                      )}
                                      {task.worktreeMerged && <Tag tone="success">已合入主分支</Tag>}
                                      {task.childSessionId && openSession && (
                                        <Button size="sm" variant="outline" onClick={() => openSession(task.childSessionId!)}>
                                          查看任务 Bot 会话
                                        </Button>
                                      )}
                                      {(task.status === 'FAILED' || task.status === 'CANCELLED') && (
                                        <Button size="sm" variant="outline" onClick={() => void handleRetryTask(task.id)}>
                                          重试
                                        </Button>
                                      )}
                                      <select
                                        className="dsbot-select"
                                        style={{ height: 28, fontSize: 12 }}
                                        value=""
                                        onChange={(e) => {
                                          if (e.target.value) void handleReassignTask(task.id, e.target.value)
                                        }}
                                      >
                                        <option value="">改派给其他任务 Bot...</option>
                                        {enabledWorkers
                                          .filter((w) => w.id !== task.assignedToBotId)
                                          .map((w) => (
                                            <option key={w.id} value={w.id}>
                                              改派 → {w.name}
                                            </option>
                                          ))}
                                      </select>
                                    </div>
                                  </div>
                                )
                              })
                            )}
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="dsbot-empty">
                        还没有执行记录。在上方输入一个目标下达给「总 Bot」，即可实时看到「总 Bot → 分配 Bot → 任务 Bot」的完整协同过程。
                      </div>
                    )}
                  </div>

                  <div className="dsbot-panel">
                    <div className="dsbot-panel-head">
                      <h3 className="dsbot-panel-title">派单与治理审计流</h3>
                      {snapshot && snapshot.events.length > 0 && (
                        <Button size="sm" variant="ghost" onClick={() => void clearEvents().then((r) => setSnapshot(r.snapshot))}>
                          清空日志
                        </Button>
                      )}
                    </div>

                    {snapshot && snapshot.events.length > 0 ? (
                      <div className="dsbot-timeline">
                        {snapshot.events.slice(0, 60).map((evt) => (
                          <div key={evt.id} className="dsbot-event-item">
                            <div className="dsbot-event-meta">
                              <span>{formatTime(evt.timestamp)}</span>
                              <span>·</span>
                              <span>{evt.actorBotName}</span>
                              {evt.targetBotName && (
                                <>
                                  <span>→</span>
                                  <span>{evt.targetBotName}</span>
                                </>
                              )}
                            </div>
                            <div className="dsbot-event-msg">{evt.message}</div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="dsbot-empty">暂无调度事件</div>
                    )}
                  </div>
                </div>
              </>
            ) : (
              /* Bot 名册管理视图 */
              <div className="dsbot-roster-grid">
                {(snapshot?.bots ?? []).map((bot) => {
                  const live = loadMap.get(bot.id)
                  const parentName = bot.parentBotId ? (botMap.get(bot.parentBotId)?.name ?? '总 Bot') : '无（顶层根节点）'
                  return (
                    <div key={bot.id} className="dsbot-bot-card">
                      <div className="dsbot-tier-head">
                        <span className="dsbot-tier-label">
                          <StateDot state={botStatusDot(live?.status ?? 'idle')} />
                          <span>{bot.name}</span>
                        </span>
                        <Tag
                          tone={
                            bot.role === 'master'
                              ? 'solid'
                              : bot.role === 'dispatcher'
                                ? 'info'
                                : bot.enabled
                                  ? 'success'
                                  : 'neutral'
                          }
                        >
                          {bot.role === 'master' ? '总 Bot' : bot.role === 'dispatcher' ? '分配 Bot' : '任务 Bot'}
                        </Tag>
                      </div>

                      <p className="dsbot-tier-desc">{bot.description}</p>

                      <div style={{ fontSize: 12, color: 'var(--dsw-alias-label-secondary)' }}>
                        直属上级：<strong>{parentName}</strong> · 并发：{live?.activeTasks ?? 0}/{bot.maxConcurrency}
                      </div>
                      <div style={{ fontSize: 12, color: 'var(--dsw-alias-label-secondary)' }}>
                        模型：<strong>{formatBotModelLabel(bot, snapshot?.engine.defaultModel)}</strong>
                      </div>

                      <div className="dsbot-cap-list">
                        {bot.capabilities.map((cap) => (
                          <Tag key={cap} tone="outline">{cap}</Tag>
                        ))}
                      </div>

                      <div style={{ fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' }}>
                        累计派单 {bot.stats.totalAssigned} · 成功 {bot.stats.succeeded} · 失败 {bot.stats.failed}
                      </div>

                      <div className="dsbot-task-top" style={{ marginTop: 'auto', paddingTop: 6 }}>
                        {bot.role !== 'master' ? (
                          <Switch
                            checked={bot.enabled}
                            label={`启用 ${bot.name}`}
                            onChange={(next) => void handleToggleBot(bot, next)}
                          />
                        ) : (
                          <span style={{ fontSize: 12, color: 'var(--dsw-alias-label-tertiary)' }}>核心节点常驻</span>
                        )}

                        <div style={{ display: 'flex', gap: 6 }}>
                          <Button size="sm" variant="outline" onClick={() => openChatWith(bot.id)}>
                            去对话
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => openEditModal(bot)}>
                            编辑
                          </Button>
                          {!bot.builtIn && (
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={<IconTrashOutlineRegular size={14} />}
                              onClick={() => void handleDeleteBot(bot.id)}
                            >
                              删除
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            </div>
          </div>
          {showBoardScrollBottom && (
            <button
              type="button"
              className="dsbot-scroll-bottom-btn"
              onClick={() => boardScrollRef.current?.scrollTo({ top: boardScrollRef.current.scrollHeight, behavior: 'smooth' })}
              title="快速到达底部"
              aria-label="快速到达底部"
            >
              <IconChevronDownOutlineRegular size={16} />
            </button>
          )}
        </div>
      )}

      {/* 项目长期记忆账本弹窗 */}
      <Modal
        open={memoryModalOpen}
        onClose={() => setMemoryModalOpen(false)}
        title="项目长期记忆账本（跨 Run 连续开发记忆）"
        description={`工作目录：${activeCwd || '未选择'}`}
        closeLabel="关闭项目记忆弹窗"
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="ghost" onClick={() => setMemoryModalOpen(false)}>关闭</Button>
            <Button variant="primary" disabled={savingMemory} onClick={() => void handleSaveMemory()}>
              {savingMemory ? '保存中...' : '保存架构约定'}
            </Button>
          </div>
        }
      >
        <div className="dsbot-field">
          <label className="dsbot-field-label">项目架构约定 / 接口规范（每次总 Bot 拆解任务时自动注入）</label>
          <textarea
            className="dsbot-textarea"
            style={{ minHeight: 110 }}
            placeholder="例如：技术栈 TypeScript + React；所有 API 必须写单测；数据库使用 SQLite WAL..."
            value={memoryDraft}
            onChange={(e) => setMemoryDraft(e.target.value)}
          />
        </div>

        <div className="dsbot-field">
          <label className="dsbot-field-label">已完成里程碑（最近自动沉淀）</label>
          <div className="dsbot-summary-box" style={{ maxHeight: 140 }}>
            {currentProjectMemory && currentProjectMemory.completedMilestones.length > 0
              ? currentProjectMemory.completedMilestones.slice().reverse().join('\n')
              : '暂无已完成里程碑，完成一次团队 Run 后会自动记录。'}
          </div>
        </div>
      </Modal>

      {/* 添加 / 编辑任务 Bot 弹窗 */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={botForm.id ? '编辑 Bot 配置' : '添加新任务 Bot（归属总 Bot 管辖）'}
        description="新增的任务 Bot 会自动注册到总 Bot 名下，并由分配 Bot 按能力标签与并发负载自动派发任务。"
        closeLabel="关闭弹窗"
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>取消</Button>
            <Button variant="primary" disabled={savingBot || !botForm.name.trim()} onClick={() => void handleSaveBot()}>
              {savingBot ? '保存中...' : '保存 Bot'}
            </Button>
          </div>
        }
      >
        <div className="dsbot-field">
          <label className="dsbot-field-label">Bot 名称 *</label>
          <input
            className="dsbot-input"
            placeholder="例如：爬虫采集 Bot / SQL 优化 Bot / 前端 UI Bot"
            value={botForm.name}
            onChange={(e) => setBotForm((prev) => ({ ...prev, name: e.target.value }))}
          />
        </div>

        <div className="dsbot-field">
          <label className="dsbot-field-label">职责说明（总 Bot 拆解任务时会参考此说明）</label>
          <input
            className="dsbot-input"
            placeholder="简述这个 Bot 擅长做什么"
            value={botForm.description}
            onChange={(e) => setBotForm((prev) => ({ ...prev, description: e.target.value }))}
          />
        </div>

        <div className="dsbot-field">
          <label className="dsbot-field-label">能力标签（英文或关键词，逗号分隔，供分配 Bot 路由匹配）</label>
          <input
            className="dsbot-input"
            placeholder="例如：python, crawler, playwright, api"
            value={botForm.capabilitiesText}
            onChange={(e) => setBotForm((prev) => ({ ...prev, capabilitiesText: e.target.value }))}
          />
        </div>

        <div className="dsbot-field">
          <label className="dsbot-field-label">绑定模型（可为每个 Bot 单独指定模型，留空则跟随全局默认）</label>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <select
              className="dsbot-select"
              style={{ flex: 1, minWidth: 220 }}
              value={botForm.provider && botForm.model ? `${botForm.provider}::${botForm.model}` : ''}
              onChange={(e) => {
                const raw = e.target.value
                if (!raw) {
                  setBotForm((prev) => ({ ...prev, provider: '', model: '', reasoningEffort: '' }))
                  return
                }
                const idx = raw.indexOf('::')
                const provider = raw.slice(0, idx)
                const model = raw.slice(idx + 2)
                setBotForm((prev) => ({ ...prev, provider, model, reasoningEffort: '' }))
              }}
            >
              <option value="">
                跟随默认模型
                {snapshot?.engine.defaultModel
                  ? ` (${snapshot.engine.defaultModel.provider} / ${snapshot.engine.defaultModel.model})`
                  : ''}
              </option>
              {(snapshot?.engine.modelCatalog ?? []).map((grp) => (
                <optgroup key={grp.providerId} label={grp.providerName}>
                  {grp.models.map((m) => (
                    <option key={`${grp.providerId}::${m.id}`} value={`${grp.providerId}::${m.id}`}>
                      {grp.providerName} · {m.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            {(() => {
              const grp = snapshot?.engine.modelCatalog.find((g) => g.providerId === botForm.provider)
              const modelInfo = grp?.models.find((m) => m.id === botForm.model)
              const efforts = modelInfo?.efforts ?? []
              if (!botForm.provider || !botForm.model || efforts.length === 0) return null
              return (
                <select
                  className="dsbot-select"
                  style={{ width: 130 }}
                  value={botForm.reasoningEffort}
                  onChange={(e) => setBotForm((prev) => ({ ...prev, reasoningEffort: e.target.value }))}
                  title="思考深度"
                >
                  <option value="">默认思考深度</option>
                  {efforts.map((eff) => (
                    <option key={eff} value={eff}>{eff}</option>
                  ))}
                </select>
              )
            })()}
          </div>
        </div>

        <div className="dsbot-field">
          <label className="dsbot-field-label">专属 System Prompt（执行规范）</label>
          <textarea
            className="dsbot-textarea"
            placeholder="定义该任务 Bot 的工作原则、输出格式与约束..."
            value={botForm.systemPrompt}
            onChange={(e) => setBotForm((prev) => ({ ...prev, systemPrompt: e.target.value }))}
          />
        </div>

        <div style={{ display: 'flex', gap: 16, alignItems: 'center', justifyContent: 'space-between' }}>
          <div className="dsbot-field" style={{ marginBottom: 0, width: 140 }}>
            <label className="dsbot-field-label">最大并发任务数</label>
            <input
              type="number"
              min={1}
              max={16}
              className="dsbot-input"
              value={botForm.maxConcurrency}
              onChange={(e) =>
                setBotForm((prev) => ({
                  ...prev,
                  maxConcurrency: Math.max(1, Math.min(16, Number(e.target.value) || 1)),
                }))
              }
            />
          </div>

          <div style={{ paddingTop: 18 }}>
            <Switch
              checked={botForm.enabled}
              label="启用该 Bot"
              onChange={(next) => setBotForm((prev) => ({ ...prev, enabled: next }))}
            />
          </div>
        </div>
      </Modal>
    </div>
  )
}
