export type BotRole = 'master' | 'dispatcher' | 'worker'

export type BotRuntimeStatus = 'idle' | 'busy' | 'offline'

export interface BotStats {
  totalAssigned: number
  succeeded: number
  failed: number
}

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  totalTokens: number
}

export interface BotProfile {
  id: string
  name: string
  role: BotRole
  parentBotId: string | null
  description: string
  capabilities: string[]
  systemPrompt: string
  maxConcurrency: number
  enabled: boolean
  builtIn: boolean
  provider?: string
  model?: string
  reasoningEffort?: string
  chatSessionId?: string
  createdAt: number
  updatedAt: number
  stats: BotStats
}

export type TaskStatus =
  | 'CREATED'
  | 'BLOCKED'
  | 'QUEUED'
  | 'DISPATCHED'
  | 'RUNNING'
  | 'VERIFYING'
  | 'WAIT_APPROVAL'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'CANCELLED'

export type RunStatus =
  | 'planning'
  | 'running'
  | 'aggregating'
  | 'completed'
  | 'failed'
  | 'cancelled'

export interface TaskRecord {
  id: string
  runId: string
  title: string
  description: string
  requiredCapabilities: string[]
  dependsOn: string[]
  verifyCommand?: string
  requiresReview?: boolean
  requiresApproval?: boolean
  reworkCount: number
  maxRework: number
  timeoutMs: number
  worktreePath?: string
  worktreeBranch?: string
  worktreeMerged?: boolean
  worktreeCleaned?: boolean
  assignedByBotId: string
  assignedToBotId: string | null
  failedBotIds?: string[]
  childSessionId?: string
  status: TaskStatus
  revision: number
  attempt: number
  maxAttempts: number
  dispatchReason: string
  liveOutput?: string
  liveActivity?: string
  liveSteps?: string[]
  resultSummary?: string
  reworkFeedback?: string
  error?: string
  tokenUsage?: TokenUsage
  createdAt: number
  updatedAt: number
  startedAt?: number
  finishedAt?: number
}

export interface RunRecord {
  id: string
  goal: string
  cwd: string
  masterBotId: string
  dispatcherBotId: string
  masterSessionId?: string
  sourceChatBotId?: string
  isolateWorktree?: boolean
  autoVerify?: boolean
  requireApproval?: boolean
  taskTimeoutMs?: number
  tokenBudget?: number
  tokenUsage?: TokenUsage
  status: RunStatus
  liveActivity?: string
  finalReport?: string
  error?: string
  createdAt: number
  updatedAt: number
  finishedAt?: number
}

export type DispatchEventType =
  | 'BOT_UPSERTED'
  | 'BOT_DELETED'
  | 'RUN_CREATED'
  | 'PLAN_READY'
  | 'TASK_QUEUED'
  | 'TASK_UNLOCKED'
  | 'TASK_DISPATCHED'
  | 'TASK_STARTED'
  | 'TASK_WAIT_APPROVAL'
  | 'TASK_APPROVED'
  | 'TASK_REJECTED'
  | 'TASK_VERIFY_FAILED'
  | 'TASK_REWORK'
  | 'TASK_TIMEOUT'
  | 'TASK_SUCCEEDED'
  | 'TASK_FAILED'
  | 'TASK_REASSIGNED'
  | 'TASK_CANCELLED'
  | 'WORKTREE_CREATED'
  | 'WORKTREE_MERGED'
  | 'WORKTREE_CLEANED'
  | 'PROJECT_MEMORY_UPDATED'
  | 'BUDGET_EXCEEDED'
  | 'RUN_COMPLETED'
  | 'RUN_FAILED'
  | 'SYSTEM_RECOVERY'

export interface DispatchEvent {
  id: string
  timestamp: number
  runId?: string
  taskId?: string
  actorBotId: string
  actorBotName: string
  actorRole: BotRole | 'system'
  targetBotId?: string
  targetBotName?: string
  type: DispatchEventType
  message: string
}

export interface BotChatMessage {
  id: string
  botId: string
  sender: 'user' | 'bot'
  text: string
  timestamp: number
  modelLabel?: string
  dispatchedRunId?: string
  error?: string
}

export interface LiveChatStream {
  botId: string
  text: string
  activity?: string
  steps?: string[]
  startedAt: number
}

export interface ProjectMemoryRecord {
  cwd: string
  architectureNotes: string
  completedMilestones: string[]
  openIssues: string[]
  updatedAt: number
}

export interface BotLiveLoad {
  botId: string
  activeTasks: number
  status: BotRuntimeStatus
}

export interface ModelOption {
  id: string
  name: string
  efforts?: string[]
}

export interface ModelProviderGroup {
  providerId: string
  providerName: string
  models: ModelOption[]
}

export interface WorkspaceOption {
  id: string
  title: string
  path: string
}

export interface EngineStatus {
  dshEngineReady: boolean
  hasSessionController: boolean
  hasSubagents: boolean
  defaultCwd: string
  workspaces: WorkspaceOption[]
  defaultModel?: { provider: string; model: string; reasoningEffort?: string }
  modelCatalog: ModelProviderGroup[]
}

export interface ControlTowerSnapshot {
  bots: BotProfile[]
  loads: BotLiveLoad[]
  runs: RunRecord[]
  tasks: TaskRecord[]
  events: DispatchEvent[]
  chats: Record<string, BotChatMessage[]>
  liveChats: Record<string, LiveChatStream>
  projectMemories: Record<string, ProjectMemoryRecord>
  engine: EngineStatus
  serverTime: number
}

export interface UpsertBotInput {
  id?: string
  name: string
  role?: 'worker' | 'dispatcher'
  description: string
  capabilities: string[]
  systemPrompt: string
  maxConcurrency: number
  enabled: boolean
  provider?: string
  model?: string
  reasoningEffort?: string
}

export interface PrePlannedTaskInput {
  title: string
  description: string
  requiredCapabilities: string[]
  dependsOn?: number[]
  verifyCommand?: string
  requiresReview?: boolean
  requiresApproval?: boolean
}

export interface StartRunInput {
  goal: string
  cwd?: string
  preferredBotId?: string
  sourceChatBotId?: string
  isolateWorktree?: boolean
  autoVerify?: boolean
  requireApproval?: boolean
  taskTimeoutMs?: number
  tokenBudget?: number
  prePlannedTasks?: PrePlannedTaskInput[]
}
