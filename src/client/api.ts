import type {
  BotChatMessage,
  BotProfile,
  ControlTowerSnapshot,
  ProjectMemoryRecord,
  RunRecord,
  StartRunInput,
  TaskRecord,
  UpsertBotInput,
} from '../shared/types.ts'

const BASE = './api/deepseek-bot'

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  })
  const payload = (await res.json()) as { ok: boolean; value?: T; error?: { message?: string } }
  if (!res.ok || !payload.ok || payload.value === undefined) {
    throw new Error(payload.error?.message || `请求失败 (${res.status})`)
  }
  return payload.value
}

export function fetchSnapshot(): Promise<ControlTowerSnapshot> {
  return requestJson<ControlTowerSnapshot>(`${BASE}/snapshot`)
}

export function upsertBot(input: UpsertBotInput): Promise<{ bot: BotProfile; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/bots/upsert`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function deleteBot(id: string): Promise<{ snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/bots/delete`, {
    method: 'POST',
    body: JSON.stringify({ id }),
  })
}

export function startRun(input: StartRunInput): Promise<{ run: RunRecord; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/runs/start`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function cancelRun(runId: string): Promise<{ run: RunRecord; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/runs/cancel`, {
    method: 'POST',
    body: JSON.stringify({ runId }),
  })
}

export function retryTask(taskId: string): Promise<{ task: TaskRecord; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/tasks/retry`, {
    method: 'POST',
    body: JSON.stringify({ taskId }),
  })
}

export function reassignTask(
  taskId: string,
  targetBotId: string,
): Promise<{ task: TaskRecord; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/tasks/reassign`, {
    method: 'POST',
    body: JSON.stringify({ taskId, targetBotId }),
  })
}

export function sendBotChat(
  botId: string,
  message: string,
  cwd?: string,
): Promise<{ reply: BotChatMessage; dispatchedRun?: RunRecord; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/chat/send`, {
    method: 'POST',
    body: JSON.stringify({ botId, message, cwd }),
  })
}

export function clearBotChat(botId: string): Promise<{ snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/chat/clear`, {
    method: 'POST',
    body: JSON.stringify({ botId }),
  })
}

export function upsertProjectMemory(input: {
  cwd: string
  architectureNotes?: string
  completedMilestones?: string[]
  openIssues?: string[]
}): Promise<{ memory: ProjectMemoryRecord; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/memory/upsert`, {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function abortBotChat(botId: string): Promise<{ aborted: boolean; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/chat/abort`, {
    method: 'POST',
    body: JSON.stringify({ botId }),
  })
}

export function approveTask(taskId: string): Promise<{ task: TaskRecord; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/tasks/approve`, {
    method: 'POST',
    body: JSON.stringify({ taskId }),
  })
}

export function rejectTask(
  taskId: string,
  feedback?: string,
): Promise<{ task: TaskRecord; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/tasks/reject`, {
    method: 'POST',
    body: JSON.stringify({ taskId, feedback }),
  })
}

export function mergeTaskWorktreeApi(
  taskId: string,
): Promise<{ ok: boolean; message: string; task: TaskRecord; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/tasks/merge-worktree`, {
    method: 'POST',
    body: JSON.stringify({ taskId }),
  })
}

export function cleanupTaskWorktreeApi(
  taskId: string,
): Promise<{ ok: boolean; message: string; task: TaskRecord; snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/tasks/cleanup-worktree`, {
    method: 'POST',
    body: JSON.stringify({ taskId }),
  })
}

export function clearEvents(): Promise<{ snapshot: ControlTowerSnapshot }> {
  return requestJson(`${BASE}/events/clear`, {
    method: 'POST',
    body: JSON.stringify({}),
  })
}
