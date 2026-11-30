import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { pathToFileURL } from 'node:url'

const root = process.cwd()

// 1. Verify lib/client.js parses cleanly and registers main + sidebar.panellist
const clientCode = fs.readFileSync(path.join(root, 'lib/client.js'), 'utf8')
let registered = null
const sandbox = {
  document: {
    getElementById: () => null,
    createElement: () => ({ id: '', textContent: '', remove() {} }),
    head: { appendChild() {} },
  },
  window: {
    __ModuleLoader__: {
      load(entry) {
        registered = entry
      },
    },
  },
}
vm.runInNewContext(clientCode, sandbox, { filename: 'lib/client.js' })
assert.ok(registered)
assert.equal(registered.id, 'deepseek-bot')

const clientMod = registered.factory((id) => {
  if (id === 'react') {
    return {
      useCallback: (fn) => fn,
      useEffect: () => {},
      useMemo: (fn) => fn(),
      useState: (v) => [typeof v === 'function' ? v() : v, () => {}],
      useRef: (v) => ({ current: v }),
    }
  }
  if (id === 'react/jsx-runtime') {
    return { jsx: () => null, jsxs: () => null, Fragment: Symbol('Fragment') }
  }
  if (id === '@deepseek-ai/dsh-client-ui-primitives') {
    const stub = () => null
    return {
      Button: stub,
      IconPlusOutlineRegular: stub,
      IconRefreshOutlineRegular: stub,
      IconStopFillRegular: stub,
      IconTrashOutlineRegular: stub,
      MarkdownText: stub,
      Modal: stub,
      StateDot: stub,
      Switch: stub,
      Tag: stub,
      UserMessageBubble: stub,
    }
  }
  throw new Error('Unexpected require: ' + id)
})
assert.equal(clientMod.PANEL_ID, 'deepseek-bot')
assert.deepEqual([...clientMod.inject], ['slots', 'locale', 'layout'])

const injectedSlots = []
const origDoc = globalThis.document
globalThis.document = sandbox.document
try {
  clientMod.apply({
    effect(fn) { fn() },
    locale: { register() { return () => {} }, bind() { return (k) => k } },
    layout: { selectPanel() {} },
    get() { return undefined },
    slots: {
      inject(slotName, fn) { injectedSlots.push(slotName); return fn() },
      register(meta, Comp) { return { meta, Comp } },
    },
  })
} finally {
  globalThis.document = origDoc
}
assert.ok(injectedSlots.includes('main'))
assert.ok(injectedSlots.includes('sidebar.panellist'))

// 2. Verify Host lib/index.js Phase 1 + Phase 2 capabilities
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dsbot-p2-'))
const hostMod = await import(pathToFileURL(path.join(root, 'lib/index.js')).href)

// Create a real temp Git repository so worktree isolation is exercised cleanly
const gitRepoDir = path.join(tmpDir, 'sample-git-project')
fs.mkdirSync(gitRepoDir, { recursive: true })
function gitExec(args) {
  const r = spawnSync('git', args, { cwd: gitRepoDir, encoding: 'utf8' })
  if (r.status !== 0) throw new Error('git failed: ' + args.join(' ') + ' -> ' + r.stderr)
}
gitExec(['init'])
gitExec(['config', 'user.name', 'Test User'])
gitExec(['config', 'user.email', 'test@example.com'])
fs.writeFileSync(path.join(gitRepoDir, 'README.md'), '# Sample\n')
fs.writeFileSync(path.join(gitRepoDir, 'verify-flag.txt'), 'fail\n')
gitExec(['add', '.'])
gitExec(['commit', '-m', 'init'])

const routes = new Map()
const disposers = []
const dshHome = path.join(tmpDir, 'dsh-home')
fs.mkdirSync(dshHome, { recursive: true })

let masterSelectedModel = null
const masterPrompts = []
const capturedSubagentSpecs = []
let verifyPassOnce = false
let hungMode = false

const fakeMasterAgent = {
  session: {
    snapshotEvents() {
      const lastPrompt = masterPrompts[masterPrompts.length - 1] || ''
      if (lastPrompt.includes('请输出简明清晰的最终交付总结')) {
        return [{
          type: 'assistant/message',
          data: { stream: [], message: { content: [{ type: 'text', text: '总 Bot 已完成验收：DAG 依赖与返工门禁均通过。' }] } },
        }]
      }
      if (lastPrompt.includes('超时测试目标')) {
        return [{
          type: 'assistant/message',
          data: {
            stream: [],
            message: {
              content: [{
                type: 'text',
                text: JSON.stringify([
                  { title: '慢任务测试', description: '模拟卡死', requiredCapabilities: ['crawler'] },
                ]),
              }],
            },
          },
        }]
      }
      return [{
        type: 'assistant/message',
        data: {
          stream: [],
          message: {
            content: [{
              type: 'text',
              text: JSON.stringify([
                {
                  title: '阶段1-接口设计',
                  description: '设计结构并生成契约',
                  requiredCapabilities: ['crawler', 'playwright'],
                  verifyCommand: 'node -e "const fs=require(\'fs\'); if(fs.readFileSync(\'verify-flag.txt\',\'utf8\').trim()!==\'pass\') process.exit(1)"',
                  requiresReview: true,
                },
                {
                  title: '阶段2-下游集成测试',
                  description: '基于阶段1交付契约完成联调',
                  requiredCapabilities: ['test', 'review'],
                  dependsOn: [0],
                },
              ]),
            }],
          },
        },
      }]
    },
  },
  model: { select(sel) { masterSelectedModel = sel } },
  followup(msg) { masterPrompts.push(msg.content[0].text) },
  async whenIdle() {},
}

let chatSessionCounter = 0
let lastChatPrompt = ''
const chatAgents = new Map()

const mockHostCtx = {
  get(key) {
    if (key === 'homePaths') return { home: dshHome }
    if (key === 'workspaceRegistry') return { list: () => [{ id: 'ws1', title: 'sample-git', path: gitRepoDir }] }
    if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'magpie', model: 'loomy/DeepSeek-V4.1-Flash' }) }
    if (key === 'llm') {
      return {
        listProviders: () => [{ id: 'agent2api', name: 'agent2API' }],
        listModels: async () => [{ id: 'claude-opus-4-6-thinking', name: 'Claude Opus 4.6' }],
        resolveModelInfo: async () => ({ reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }),
        resolveCallConfig: async () => ({}),
      }
    }
    if (key === 'sessionController') {
      return {
        async create() {
          chatSessionCounter += 1
          return { sessionId: chatSessionCounter <= 2 ? 'sess_master_' + chatSessionCounter : 'sess_chat_' + chatSessionCounter }
        },
        async resolveAgent(sid) {
          if (sid.startsWith('sess_master_')) return { agent: fakeMasterAgent }
          if (!chatAgents.has(sid)) {
            let slowChat = false
            chatAgents.set(sid, {
              session: {
                snapshotEvents() {
                  return [{
                    type: 'assistant/message',
                    data: { stream: [], message: { content: [{ type: 'text', text: slowChat ? '流式输出片段...' : '收到消息：' + lastChatPrompt.slice(-24) }] } },
                  }]
                },
              },
              model: { select() {} },
              followup(msg) {
                lastChatPrompt = msg.content[0].text
                slowChat = lastChatPrompt.includes('SLOW_STREAM')
              },
              async whenIdle() {
                if (slowChat) await new Promise((r) => setTimeout(r, 4000))
              },
            })
          }
          return { agent: chatAgents.get(sid) }
        },
      }
    }
    if (key === 'sessions') return { async flush() { return true } }
    if (key === 'subagents') {
      return {
        async startActivation(spec) {
          capturedSubagentSpecs.push(spec)
          const promptText = spec.prompt?.[0]?.text || ''

          // If this is the timeout test first attempt, stay pending until aborted
          if (hungMode && promptText.includes('模拟卡死') && !promptText.includes('前次执行在')) {
            return {
              childId: 'sess_hung_' + spec.name,
              name: spec.name,
              result: new Promise((resolve) => {
                spec.signal.addEventListener('abort', () => {
                  resolve({ output: [], stopReason: 'aborted' })
                }, { once: true })
              }),
              async dispose() {},
            }
          }

          // Simulate worker fixing verify-flag.txt & creating deliverable.txt inside isolated worktree!
          if (spec.label.includes('阶段1-接口设计')) {
            if (verifyPassOnce) {
              fs.writeFileSync(path.join(spec.cwd, 'verify-flag.txt'), 'pass\n')
              fs.writeFileSync(path.join(spec.cwd, 'deliverable.txt'), 'ok-from-worktree\n')
            } else {
              verifyPassOnce = true
            }
          }

          const outText = spec.label.startsWith('验收审查')
            ? 'VERDICT: PASS — 实现符合预期'
            : `[${spec.label}] 已交付阶段产物`

          return {
            childId: 'sess_child_' + spec.name,
            name: spec.name,
            result: Promise.resolve({
              output: [{ type: 'text', text: outText }],
              stopReason: 'completed',
            }),
            async dispose() {},
          }
        },
      }
    }
    return undefined
  },
  effect(fn) {
    const d = fn()
    if (typeof d === 'function') disposers.push(d)
    return d
  },
  connection: {
    fetch: {
      register(route) {
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
  },
}

hostMod.apply(mockHostCtx)

async function callRoute(routePath, method = 'GET', body = undefined) {
  const route = routes.get(routePath)
  const req = new Request('http://127.0.0.1' + routePath, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  })
  const res = await route.fetch(req)
  const json = await res.json()
  assert.equal(json.ok, true, routePath + ' failed: ' + JSON.stringify(json))
  return json.value
}

try {
  // A. Save project memory architecture notes
  const memRes = await callRoute('/api/deepseek-bot/memory/upsert', 'POST', {
    cwd: gitRepoDir,
    architectureNotes: '全项目必须使用严格 TypeScript 且通过 verify-flag 检查',
  })
  assert.ok(memRes.memory.architectureNotes.includes('严格 TypeScript'))

  // B. Configure Master Bot model + add custom Bot
  await callRoute('/api/deepseek-bot/bots/upsert', 'POST', {
    id: 'bot-master',
    name: '总 Bot · Commander',
    description: '统筹所有 Bot',
    capabilities: ['planning'],
    systemPrompt: '你是总 Bot',
    maxConcurrency: 4,
    enabled: true,
    provider: 'agent2api',
    model: 'claude-opus-4-6-thinking',
    reasoningEffort: 'high',
  })
  const added = await callRoute('/api/deepseek-bot/bots/upsert', 'POST', {
    name: '网页爬虫 Bot',
    description: '专精 Playwright 与契约设计',
    capabilities: ['crawler', 'playwright'],
    systemPrompt: '你是专业爬虫 Bot',
    maxConcurrency: 2,
    enabled: true,
    provider: 'agent2api',
    model: 'claude-opus-4-6-thinking',
    reasoningEffort: 'low',
  })
  assert.equal(added.bot.parentBotId, 'bot-master')

  // C. Run Phase 2 DAG + Git Worktree + Verify-Fix Rework + Reviewer Gate + Project Memory update
  const runStart = await callRoute('/api/deepseek-bot/runs/start', 'POST', {
    goal: '完成模块接口设计与下游联调',
    cwd: gitRepoDir,
    isolateWorktree: true,
    autoVerify: true,
  })

  let snap = null
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 60))
    snap = await callRoute('/api/deepseek-bot/snapshot')
    if (snap.runs[0]?.status === 'completed') break
  }

  assert.equal(snap.runs[0].status, 'completed')
  assert.deepEqual(masterSelectedModel, {
    provider: 'agent2api',
    model: 'claude-opus-4-6-thinking',
    reasoningEffort: 'high',
  })
  assert.ok(masterPrompts[0].includes('全项目必须使用严格 TypeScript'), 'Project memory must be injected into Master Bot prompt')

  const t1 = snap.tasks.find((t) => t.title === '阶段1-接口设计')
  const t2 = snap.tasks.find((t) => t.title === '阶段2-下游集成测试')
  assert.equal(t1.status, 'SUCCEEDED')
  assert.equal(t1.reworkCount, 1, 'Verify command failure on attempt 1 must trigger automatic rework!')
  assert.ok(t1.worktreePath && fs.existsSync(t1.worktreePath), 'Git worktree must be created for isolated coding')
  assert.equal(t2.status, 'SUCCEEDED')
  assert.deepEqual(t2.dependsOn, [t1.id])

  const downstreamSpec = capturedSubagentSpecs.find((s) => s.label.includes('阶段2-下游集成测试'))
  assert.ok(downstreamSpec.prompt[0].text.includes('前置任务「阶段1-接口设计」交付结果'), 'Upstream deliverable must pass to downstream task!')
  assert.ok(snap.events.some((e) => e.type === 'TASK_VERIFY_FAILED'))
  assert.ok(snap.events.some((e) => e.type === 'TASK_REWORK'))
  assert.ok(snap.events.some((e) => e.type === 'TASK_UNLOCKED'))
  assert.ok(snap.projectMemories[gitRepoDir].completedMilestones.length >= 1)

  // D. Verify Watchdog timeout + automatic failover reassignment
  hungMode = true
  const runTimeout = await callRoute('/api/deepseek-bot/runs/start', 'POST', {
    goal: '超时测试目标',
    cwd: gitRepoDir,
    isolateWorktree: false,
    autoVerify: false,
    taskTimeoutMs: 1200,
  })
  // Wait until task is RUNNING (>1200ms) then trigger watchdog sweep
  for (let i = 0; i < 60; i++) {
    await new Promise((r) => setTimeout(r, 100))
    const s = await callRoute('/api/deepseek-bot/snapshot')
    if (s.runs[0]?.status === 'completed') break
  }
  const snapTimeout = await callRoute('/api/deepseek-bot/snapshot')
  assert.equal(snapTimeout.runs[0].status, 'completed', 'Watchdog must failover hung task to healthy bot and finish!')
  assert.ok(snapTimeout.events.some((e) => e.type === 'TASK_TIMEOUT'))

  // D2. Verify Worktree Merge -> file lands on main repo -> Cleanup Worktree
  const mergeRes = await callRoute('/api/deepseek-bot/tasks/merge-worktree', 'POST', { taskId: t1.id })
  assert.equal(mergeRes.ok, true)
  assert.equal(mergeRes.task.worktreeMerged, true)
  assert.equal(fs.readFileSync(path.join(gitRepoDir, 'deliverable.txt'), 'utf8').trim(), 'ok-from-worktree')

  const cleanRes = await callRoute('/api/deepseek-bot/tasks/cleanup-worktree', 'POST', { taskId: t1.id })
  assert.equal(cleanRes.ok, true)
  assert.equal(cleanRes.task.worktreeCleaned, true)
  assert.equal(fs.existsSync(t1.worktreePath), false)

  // D3. Verify HITL Approval Gate (WAIT_APPROVAL -> approve -> completed)
  hungMode = false
  await callRoute('/api/deepseek-bot/runs/start', 'POST', {
    goal: '超时测试目标',
    cwd: gitRepoDir,
    isolateWorktree: false,
    autoVerify: false,
    requireApproval: true,
  })
  let approvalSnap = null
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 60))
    approvalSnap = await callRoute('/api/deepseek-bot/snapshot')
    const wt = approvalSnap.tasks.find((t) => t.runId === approvalSnap.runs[0].id && t.status === 'WAIT_APPROVAL')
    if (wt) {
      await callRoute('/api/deepseek-bot/tasks/approve', 'POST', { taskId: wt.id })
      break
    }
  }
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 60))
    approvalSnap = await callRoute('/api/deepseek-bot/snapshot')
    if (approvalSnap.runs[0]?.status === 'completed') break
  }
  assert.equal(approvalSnap.runs[0].status, 'completed', 'Approving WAIT_APPROVAL task must complete Run!')

  // E. Verify Bot Direct Chat & Chat Abort
  const chatRes = await callRoute('/api/deepseek-bot/chat/send', 'POST', {
    botId: added.bot.id,
    message: '测试直聊对话',
    cwd: gitRepoDir,
  })
  assert.equal(chatRes.reply.sender, 'bot')
  assert.ok(lastChatPrompt.includes('你是专业爬虫 Bot'))
  // Verify chat/abort cancels slow stream and retains partial text
  const slowPromise = callRoute('/api/deepseek-bot/chat/send', 'POST', {
    botId: added.bot.id,
    message: 'SLOW_STREAM 请长篇输出',
    cwd: gitRepoDir,
  })
  await new Promise((r) => setTimeout(r, 150))
  const abortRes = await callRoute('/api/deepseek-bot/chat/abort', 'POST', { botId: added.bot.id })
  assert.equal(abortRes.aborted, true)
  const slowDone = await slowPromise
  assert.ok(slowDone.reply.text.includes('已停止生成'))

  await callRoute('/api/deepseek-bot/chat/clear', 'POST', { botId: added.bot.id })

  console.log('ALL PHASE 2 VERIFICATION CHECKS PASSED!')
} finally {
  for (const d of disposers) {
    try { d() } catch {}
  }
  fs.rmSync(tmpDir, { recursive: true, force: true })
}
