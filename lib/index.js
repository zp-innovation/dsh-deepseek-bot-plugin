// src/host/store.ts
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
var MASTER_BOT_ID = "bot-master";
var DISPATCHER_BOT_ID = "bot-dispatcher";
var REVIEWER_BOT_ID = "bot-worker-reviewer";
var MAX_RUNS = 80;
var MAX_TASKS = 500;
var MAX_EVENTS = 400;
var DEFAULT_TASK_TIMEOUT_MS = 8 * 60 * 1e3;
function nowMs() {
  return Date.now();
}
function defaultBots(ts) {
  return [
    {
      id: MASTER_BOT_ID,
      name: "\u603B Bot \xB7 Commander",
      role: "master",
      parentBotId: null,
      description: "\u5168\u5C40\u603B\u63A7\u5927\u8111\uFF1A\u53EA\u8BFB\u7814\u5224\u9700\u6C42\u3001\u62C6\u89E3\u5E26\u4F9D\u8D56\u7684 DAG \u4EFB\u52A1\u6E05\u5355\u5E76\u6D3E\u5175\u7ED9\u4E0B\u5C5E\u4EFB\u52A1 Bot\uFF0C\u4E25\u7981\u8D8A\u6743\u81EA\u5DF1\u7F16\u5199\u4E1A\u52A1\u4EE3\u7801\u3002",
      capabilities: ["planning", "architecture", "aggregation", "governance"],
      systemPrompt: "\u4F60\u662F\u6574\u4E2A\u56E2\u961F\u7684\u603B Bot\uFF08Commander\uFF09\u3002\u4F60\u53EA\u8D1F\u8D23\u53EA\u8BFB\u5206\u6790\u3001\u62C6\u89E3\u5E26\u524D\u7F6E\u4F9D\u8D56\uFF08dependsOn\uFF09\u548C\u9A8C\u8BC1\u6807\u51C6\u7684\u539F\u5B50\u4EFB\u52A1\u5E76\u6D3E\u53D1\u7ED9\u4E0B\u5C5E\u4EFB\u52A1 Bot\uFF0C\u4E25\u7981\u5728\u5BF9\u8BDD\u4E2D\u4EB2\u81EA\u4FEE\u6539\u4E1A\u52A1\u4EE3\u7801\u6216\u66FF\u4EE3\u4EFB\u52A1 Bot \u6267\u884C\u5F00\u53D1\u3002",
      maxConcurrency: 4,
      enabled: true,
      builtIn: true,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 }
    },
    {
      id: DISPATCHER_BOT_ID,
      name: "\u5206\u914D Bot \xB7 Dispatcher",
      role: "dispatcher",
      parentBotId: MASTER_BOT_ID,
      description: "\u4E13\u804C\u4EFB\u52A1\u8C03\u5EA6\u5458\uFF1A\u4F9D\u636E\u80FD\u529B\u6807\u7B7E\u3001\u5E76\u53D1\u8D1F\u8F7D\u4E0E\u5386\u53F2\u5065\u5EB7\u5EA6\u6D3E\u5355\uFF0C\u5E76\u5728\u5931\u8D25\u6216\u8D85\u65F6\u65F6\u81EA\u52A8\u6545\u969C\u8F6C\u79FB\u3002",
      capabilities: ["routing", "scheduling", "load-balancing", "failover"],
      systemPrompt: "\u4F60\u662F\u4E13\u804C\u5206\u914D\u5DE5\u4F5C\u7684 Bot\uFF08Dispatcher\uFF09\u3002\u4F60\u53D7\u603B Bot \u7BA1\u8F96\uFF0C\u8D1F\u8D23\u4E3A\u6BCF\u9879\u5DF2\u89E3\u9501\u4EFB\u52A1\u9009\u62E9\u6700\u4F18\u7684\u4EFB\u52A1 Bot\uFF0C\u5E76\u8BB0\u5F55\u6E05\u6670\u7684\u6D3E\u5355\u4F9D\u636E\u3002",
      maxConcurrency: 16,
      enabled: true,
      builtIn: true,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 }
    },
    {
      id: "bot-worker-coder",
      name: "\u4EE3\u7801\u7814\u53D1 Bot",
      role: "worker",
      parentBotId: MASTER_BOT_ID,
      description: "\u4E13\u7CBE\u5DE5\u7A0B\u5B9E\u73B0\u3001\u4EE3\u7801\u7F16\u5199\u3001\u91CD\u6784\u3001\u811A\u672C\u5F00\u53D1\u4E0E Bug \u4FEE\u590D\u3002",
      capabilities: ["code", "typescript", "javascript", "python", "implementation", "debug", "refactor"],
      systemPrompt: "\u4F60\u662F\u4E13\u4E1A\u7684\u4EE3\u7801\u7814\u53D1\u4EFB\u52A1 Bot\u3002\u805A\u7126\u5206\u914D\u7ED9\u4F60\u7684\u5B50\u4EFB\u52A1\uFF0C\u4E25\u5B88\u4E0A\u6E38\u63A5\u53E3\u5951\u7EA6\uFF0C\u8F93\u51FA\u53EF\u8FD0\u884C\u3001\u53EF\u901A\u8FC7\u9A8C\u8BC1\u95E8\u7981\u7684\u5B9E\u73B0\u3002",
      maxConcurrency: 2,
      enabled: true,
      builtIn: true,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 }
    },
    {
      id: "bot-worker-researcher",
      name: "\u7814\u7A76\u5206\u6790 Bot",
      role: "worker",
      parentBotId: MASTER_BOT_ID,
      description: "\u8D1F\u8D23\u9700\u6C42\u8C03\u7814\u3001\u67B6\u6784\u8BBE\u8BA1\u3001\u63A5\u53E3\u5951\u7EA6\u89C4\u5212\u3001\u8D44\u6599\u68B3\u7406\u4E0E\u6587\u6863\u64B0\u5199\u3002",
      capabilities: ["research", "analysis", "docs", "design", "architecture", "summary"],
      systemPrompt: "\u4F60\u662F\u4E13\u4E1A\u7684\u7814\u7A76\u5206\u6790\u4EFB\u52A1 Bot\u3002\u8F93\u51FA\u7ED3\u6784\u5316\u8BBE\u8BA1\u65B9\u6848\u4E0E\u660E\u786E\u7684\u6280\u672F\u7EA6\u675F\uFF0C\u4F9B\u4E0B\u6E38\u7814\u53D1 Bot \u76F4\u63A5\u6267\u884C\u3002",
      maxConcurrency: 3,
      enabled: true,
      builtIn: true,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 }
    },
    {
      id: REVIEWER_BOT_ID,
      name: "\u6D4B\u8BD5\u5BA1\u67E5 Bot",
      role: "worker",
      parentBotId: MASTER_BOT_ID,
      description: "\u8D1F\u8D23\u7528\u4F8B\u7F16\u5199\u3001\u8D28\u91CF\u9A8C\u6536\u95E8\u7981\u3001\u8FB9\u754C\u68C0\u67E5\u4E0E\u5B89\u5168\u5BA1\u67E5\u3002",
      capabilities: ["test", "review", "qa", "security", "verification", "audit"],
      systemPrompt: "\u4F60\u662F\u4E13\u4E1A\u7684\u6D4B\u8BD5\u5BA1\u67E5\u4EFB\u52A1 Bot\u3002\u4E25\u683C\u6838\u9A8C\u5B9E\u73B0\u8D28\u91CF\u3001\u6D4B\u8BD5\u7ED3\u679C\u4E0E\u6F5C\u5728\u98CE\u9669\uFF0C\u7ED9\u51FA\u660E\u786E PASS / FAIL \u9A8C\u6536\u7ED3\u8BBA\u3002",
      maxConcurrency: 2,
      enabled: true,
      builtIn: true,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 }
    }
  ];
}
var BotControlStore = class {
  dataDir;
  statePath;
  eventsPath;
  state;
  constructor(dshHome) {
    const home = dshHome && dshHome.trim().length > 0 ? dshHome : process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
    this.dataDir = path.join(home, "deepseek-bot");
    this.statePath = path.join(this.dataDir, "state.json");
    this.eventsPath = path.join(this.dataDir, "events.jsonl");
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.state = this.loadAndRecover();
  }
  loadAndRecover() {
    const ts = nowMs();
    let loaded;
    if (fs.existsSync(this.statePath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.statePath, "utf8"));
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
              ...t
            })),
            events: Array.isArray(raw.events) ? raw.events : [],
            chats: raw.chats && typeof raw.chats === "object" ? raw.chats : {},
            projectMemories: raw.projectMemories && typeof raw.projectMemories === "object" ? raw.projectMemories : {}
          };
        }
      } catch {
      }
    }
    if (!loaded) {
      const initial = {
        version: 1,
        bots: defaultBots(ts),
        runs: [],
        tasks: [],
        events: [],
        chats: {},
        projectMemories: {}
      };
      this.writeAtomic(initial);
      return initial;
    }
    const existingIds = new Set(loaded.bots.map((b) => b.id));
    for (const def of defaultBots(ts)) {
      if ((def.id === MASTER_BOT_ID || def.id === DISPATCHER_BOT_ID) && !existingIds.has(def.id)) {
        loaded.bots.unshift(def);
      }
    }
    for (const bot of loaded.bots) {
      if (bot.id !== MASTER_BOT_ID && !bot.parentBotId) {
        bot.parentBotId = MASTER_BOT_ID;
      }
    }
    let recoveredCount = 0;
    for (const task of loaded.tasks) {
      if (task.status === "RUNNING" || task.status === "DISPATCHED" || task.status === "QUEUED" || task.status === "VERIFYING" || task.status === "WAIT_APPROVAL" || task.status === "BLOCKED") {
        task.status = "FAILED";
        task.liveOutput = void 0;
        task.error = "\u5BBF\u4E3B\u8FDB\u7A0B\u91CD\u542F\uFF0C\u4E2D\u65AD\u4E86\u672A\u5B8C\u6210\u7684\u4EFB\u52A1\uFF08\u53EF\u70B9\u51FB\u91CD\u8BD5\u7EE7\u7EED\u6267\u884C\uFF09";
        task.revision += 1;
        task.updatedAt = ts;
        task.finishedAt = ts;
        recoveredCount += 1;
      }
    }
    for (const run of loaded.runs) {
      if (run.status === "planning" || run.status === "running" || run.status === "aggregating") {
        run.status = "failed";
        run.error = "\u5BBF\u4E3B\u8FDB\u7A0B\u91CD\u542F\uFF0C\u8FD0\u884C\u5DF2\u4E2D\u65AD";
        run.updatedAt = ts;
        run.finishedAt = ts;
      }
    }
    if (recoveredCount > 0) {
      this.pushEventTo(loaded, {
        actorBotId: MASTER_BOT_ID,
        actorBotName: "\u603B Bot \xB7 Commander",
        actorRole: "system",
        type: "SYSTEM_RECOVERY",
        message: `\u542F\u52A8\u81EA\u68C0\uFF1A\u5DF2\u81EA\u52A8\u56DE\u6536 ${recoveredCount} \u4E2A\u56E0\u4E0A\u6B21\u9000\u51FA\u6B8B\u7559\u7684\u6D3B\u52A8\u4EFB\u52A1\uFF0C\u5E76\u53D1\u69FD\u4F4D\u5DF2\u91CD\u7F6E\u3002`
      });
    }
    this.writeAtomic(loaded);
    return loaded;
  }
  writeAtomic(state) {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const tmp = `${this.statePath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
    fs.renameSync(tmp, this.statePath);
  }
  persist() {
    if (this.state.runs.length > MAX_RUNS) {
      const keepIds = new Set(this.state.runs.slice(0, MAX_RUNS).map((r) => r.id));
      this.state.runs = this.state.runs.slice(0, MAX_RUNS);
      this.state.tasks = this.state.tasks.filter((t) => keepIds.has(t.runId));
    }
    if (this.state.tasks.length > MAX_TASKS) {
      this.state.tasks = this.state.tasks.slice(0, MAX_TASKS);
    }
    if (this.state.events.length > MAX_EVENTS) {
      this.state.events = this.state.events.slice(0, MAX_EVENTS);
    }
    this.writeAtomic(this.state);
  }
  pushEventTo(target, input) {
    const event = {
      id: `evt_${randomUUID().slice(0, 12)}`,
      timestamp: nowMs(),
      ...input
    };
    target.events.unshift(event);
    if (target.events.length > MAX_EVENTS) {
      target.events.length = MAX_EVENTS;
    }
    try {
      fs.appendFileSync(this.eventsPath, JSON.stringify(event) + "\n", "utf8");
    } catch {
    }
    return event;
  }
  recordEvent(input) {
    const event = this.pushEventTo(this.state, input);
    this.persist();
    return event;
  }
  listBots() {
    return this.state.bots.map((b) => ({ ...b, capabilities: [...b.capabilities], stats: { ...b.stats } }));
  }
  getBot(id) {
    return this.state.bots.find((b) => b.id === id);
  }
  upsertBot(input) {
    const ts = nowMs();
    const trimmedName = input.name.trim();
    if (!trimmedName) throw new Error("Bot \u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A");
    const capabilities = input.capabilities.map((c) => c.trim().toLowerCase()).filter((c) => c.length > 0);
    const maxConcurrency = Math.max(1, Math.min(16, Math.floor(input.maxConcurrency || 1)));
    if (input.id) {
      const existing = this.state.bots.find((b) => b.id === input.id);
      if (!existing) throw new Error(`\u672A\u627E\u5230 Bot: ${input.id}`);
      existing.name = trimmedName;
      existing.description = input.description.trim();
      existing.capabilities = capabilities;
      existing.systemPrompt = input.systemPrompt.trim();
      existing.maxConcurrency = maxConcurrency;
      existing.enabled = existing.role === "master" ? true : Boolean(input.enabled);
      existing.provider = input.provider?.trim() || void 0;
      existing.model = input.model?.trim() || void 0;
      existing.reasoningEffort = input.reasoningEffort?.trim() || void 0;
      if (existing.role !== "master") {
        existing.parentBotId = MASTER_BOT_ID;
      }
      existing.updatedAt = ts;
      this.pushEventTo(this.state, {
        actorBotId: MASTER_BOT_ID,
        actorBotName: this.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
        actorRole: "master",
        targetBotId: existing.id,
        targetBotName: existing.name,
        type: "BOT_UPSERTED",
        message: `\u603B Bot \u66F4\u65B0\u4E86\u300C${existing.name}\u300D\u914D\u7F6E\uFF08\u6A21\u578B: ${existing.provider && existing.model ? `${existing.provider}/${existing.model}` : "\u8DDF\u968F\u9ED8\u8BA4"}\uFF0C\u5E76\u53D1\u4E0A\u9650: ${existing.maxConcurrency}\uFF09`
      });
      this.persist();
      return { ...existing };
    }
    const role = input.role === "dispatcher" ? "dispatcher" : "worker";
    const id = `bot-${role}-${randomUUID().slice(0, 8)}`;
    const created = {
      id,
      name: trimmedName,
      role,
      parentBotId: MASTER_BOT_ID,
      description: input.description.trim() || "\u81EA\u5B9A\u4E49\u4EFB\u52A1 Bot\uFF0C\u53D7\u603B Bot \u7EDF\u4E00\u7BA1\u8F96\u4E0E\u8C03\u5EA6\u3002",
      capabilities: capabilities.length > 0 ? capabilities : ["general"],
      systemPrompt: input.systemPrompt.trim() || `\u4F60\u662F\u300C${trimmedName}\u300D\uFF0C\u8BF7\u9AD8\u8D28\u91CF\u5B8C\u6210\u603B Bot \u4E0E\u5206\u914D Bot \u6D3E\u53D1\u7ED9\u4F60\u7684\u4EFB\u52A1\u3002`,
      maxConcurrency,
      enabled: Boolean(input.enabled),
      builtIn: false,
      provider: input.provider?.trim() || void 0,
      model: input.model?.trim() || void 0,
      reasoningEffort: input.reasoningEffort?.trim() || void 0,
      createdAt: ts,
      updatedAt: ts,
      stats: { totalAssigned: 0, succeeded: 0, failed: 0 }
    };
    this.state.bots.push(created);
    this.pushEventTo(this.state, {
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
      actorRole: "master",
      targetBotId: created.id,
      targetBotName: created.name,
      type: "BOT_UPSERTED",
      message: `\u603B Bot \u7EB3\u7BA1\u65B0\u6210\u5458\u300C${created.name}\u300D\uFF08\u89D2\u8272: ${role}\uFF0C\u80FD\u529B: ${created.capabilities.join(", ")}\uFF09`
    });
    this.persist();
    return { ...created };
  }
  deleteBot(botId) {
    const idx = this.state.bots.findIndex((b) => b.id === botId);
    if (idx < 0) throw new Error(`\u672A\u627E\u5230 Bot: ${botId}`);
    const bot = this.state.bots[idx];
    if (bot.builtIn || bot.role === "master" || bot.role === "dispatcher") {
      throw new Error("\u5185\u7F6E\u6838\u5FC3 Bot\uFF08\u603B Bot / \u5206\u914D Bot / \u7CFB\u7EDF\u9884\u7F6E Bot\uFF09\u4E0D\u53EF\u5220\u9664\uFF0C\u4EC5\u652F\u6301\u7F16\u8F91\u6216\u505C\u7528");
    }
    const activeCount = this.getActiveTaskCount(botId);
    if (activeCount > 0) {
      throw new Error(`\u8BE5 Bot \u5F53\u524D\u6709 ${activeCount} \u4E2A\u8FD0\u884C\u4E2D\u4EFB\u52A1\uFF0C\u8BF7\u7B49\u5F85\u5B8C\u6210\u6216\u5148\u7EC8\u6B62\u540E\u518D\u5220\u9664`);
    }
    this.state.bots.splice(idx, 1);
    this.pushEventTo(this.state, {
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
      actorRole: "master",
      targetBotId: bot.id,
      targetBotName: bot.name,
      type: "BOT_DELETED",
      message: `\u603B Bot \u4E0B\u7EBF\u5E76\u79FB\u9664\u4E86\u81EA\u5B9A\u4E49 Bot\u300C${bot.name}\u300D`
    });
    this.persist();
  }
  setBotChatSession(botId, sessionId) {
    const bot = this.state.bots.find((b) => b.id === botId);
    if (!bot) return;
    bot.chatSessionId = sessionId;
    bot.updatedAt = nowMs();
    this.persist();
  }
  appendChatMessage(botId, msg) {
    if (!this.state.chats) this.state.chats = {};
    const list = this.state.chats[botId] ??= [];
    const entry = {
      id: `msg_${randomUUID().slice(0, 10)}`,
      botId,
      timestamp: nowMs(),
      ...msg
    };
    list.push(entry);
    if (list.length > 100) {
      this.state.chats[botId] = list.slice(-100);
    }
    this.persist();
    return { ...entry };
  }
  getChatMessages(botId, limit = 8) {
    const list = this.state.chats?.[botId] ?? [];
    if (limit <= 0) return list.map((m) => ({ ...m }));
    return list.slice(-limit).map((m) => ({ ...m }));
  }
  clearBotChat(botId) {
    if (this.state.chats) delete this.state.chats[botId];
    const bot = this.state.bots.find((b) => b.id === botId);
    if (bot) {
      bot.chatSessionId = void 0;
      bot.updatedAt = nowMs();
    }
    this.persist();
  }
  getProjectMemory(cwd) {
    const key = cwd.trim() || process.cwd();
    const existing = this.state.projectMemories?.[key];
    if (existing) {
      return {
        ...existing,
        completedMilestones: [...existing.completedMilestones],
        openIssues: [...existing.openIssues]
      };
    }
    return {
      cwd: key,
      architectureNotes: "",
      completedMilestones: [],
      openIssues: [],
      updatedAt: nowMs()
    };
  }
  upsertProjectMemory(cwd, patch) {
    const key = cwd.trim() || process.cwd();
    if (!this.state.projectMemories) this.state.projectMemories = {};
    const current = this.getProjectMemory(key);
    const next = {
      cwd: key,
      architectureNotes: patch.architectureNotes ?? current.architectureNotes,
      completedMilestones: (patch.completedMilestones ?? current.completedMilestones).slice(-40),
      openIssues: (patch.openIssues ?? current.openIssues).slice(-30),
      updatedAt: nowMs()
    };
    this.state.projectMemories[key] = next;
    this.pushEventTo(this.state, {
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
      actorRole: "master",
      type: "PROJECT_MEMORY_UPDATED",
      message: `\u603B Bot \u66F4\u65B0\u4E86\u9879\u76EE\u957F\u671F\u8BB0\u5FC6\uFF08${path.basename(key) || key}\uFF09`
    });
    this.persist();
    return { ...next };
  }
  createRun(goal, cwd, opts) {
    const ts = nowMs();
    const run = {
      id: `run_${randomUUID().slice(0, 10)}`,
      goal: goal.trim(),
      cwd,
      masterBotId: MASTER_BOT_ID,
      dispatcherBotId: DISPATCHER_BOT_ID,
      ...opts?.sourceChatBotId ? { sourceChatBotId: opts.sourceChatBotId } : {},
      isolateWorktree: Boolean(opts?.isolateWorktree),
      autoVerify: Boolean(opts?.autoVerify),
      requireApproval: Boolean(opts?.requireApproval),
      taskTimeoutMs: opts?.taskTimeoutMs && opts.taskTimeoutMs >= 1e3 ? opts.taskTimeoutMs : DEFAULT_TASK_TIMEOUT_MS,
      tokenBudget: opts?.tokenBudget && opts.tokenBudget > 0 ? opts.tokenBudget : void 0,
      tokenUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      status: "planning",
      createdAt: ts,
      updatedAt: ts
    };
    this.state.runs.unshift(run);
    this.pushEventTo(this.state, {
      runId: run.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
      actorRole: "master",
      type: "RUN_CREATED",
      message: `\u603B Bot \u63A5\u6536\u5230\u65B0\u76EE\u6807\uFF1A${run.goal.slice(0, 80)}`
    });
    this.persist();
    return { ...run };
  }
  updateRun(runId, patch) {
    const run = this.state.runs.find((r) => r.id === runId);
    if (!run) throw new Error(`\u672A\u627E\u5230 Run: ${runId}`);
    Object.assign(run, patch, { updatedAt: nowMs() });
    this.persist();
    return { ...run };
  }
  addRunTokens(runId, delta) {
    const run = this.state.runs.find((r) => r.id === runId);
    if (!run) return void 0;
    const prev = run.tokenUsage ?? { inputTokens: 0, outputTokens: 0, totalTokens: 0 };
    run.tokenUsage = {
      inputTokens: prev.inputTokens + delta.inputTokens,
      outputTokens: prev.outputTokens + delta.outputTokens,
      totalTokens: prev.totalTokens + delta.totalTokens
    };
    run.updatedAt = nowMs();
    this.persist();
    return { ...run };
  }
  getRun(runId) {
    return this.state.runs.find((r) => r.id === runId);
  }
  createTasks(runId, items, defaultTimeoutMs = DEFAULT_TASK_TIMEOUT_MS, defaultApproval = false) {
    const ts = nowMs();
    const ids = items.map(() => `tsk_${randomUUID().slice(0, 10)}`);
    const depMatrix = items.map((item, idx) => {
      const raw = Array.isArray(item.dependsOnIndices) ? item.dependsOnIndices : [];
      return raw.filter((d) => Number.isInteger(d) && d >= 0 && d < items.length && d !== idx).filter((d, pos, arr) => arr.indexOf(d) === pos);
    });
    const visiting = /* @__PURE__ */ new Set();
    const visited = /* @__PURE__ */ new Set();
    const cleanDeps = depMatrix.map((d) => [...d]);
    const breakCycles = (node) => {
      visiting.add(node);
      cleanDeps[node] = cleanDeps[node].filter((dep) => {
        if (visiting.has(dep)) return false;
        if (!visited.has(dep)) breakCycles(dep);
        return true;
      });
      visiting.delete(node);
      visited.add(node);
    };
    for (let i = 0; i < items.length; i++) {
      if (!visited.has(i)) breakCycles(i);
    }
    const created = items.map((item, idx) => {
      const dependsOn = cleanDeps[idx].map((d) => ids[d]);
      const blocked = dependsOn.length > 0;
      return {
        id: ids[idx],
        runId,
        title: item.title.trim() || "\u672A\u547D\u540D\u5B50\u4EFB\u52A1",
        description: item.description.trim() || item.title.trim(),
        requiredCapabilities: item.requiredCapabilities.map((c) => c.trim().toLowerCase()).filter(Boolean),
        dependsOn,
        verifyCommand: item.verifyCommand?.trim() || void 0,
        requiresReview: Boolean(item.requiresReview),
        requiresApproval: item.requiresApproval ?? defaultApproval,
        reworkCount: 0,
        maxRework: 2,
        timeoutMs: item.timeoutMs && item.timeoutMs >= 1e3 ? item.timeoutMs : defaultTimeoutMs,
        assignedByBotId: DISPATCHER_BOT_ID,
        assignedToBotId: null,
        failedBotIds: [],
        status: blocked ? "BLOCKED" : "QUEUED",
        revision: 1,
        attempt: 0,
        maxAttempts: 3,
        dispatchReason: blocked ? `\u7B49\u5F85\u524D\u7F6E\u4EFB\u52A1\u5B8C\u6210\u540E\u81EA\u52A8\u89E3\u9501\uFF08${dependsOn.length} \u9879\u4F9D\u8D56\uFF09` : "\u7B49\u5F85\u5206\u914D Bot \u8C03\u5EA6",
        createdAt: ts,
        updatedAt: ts
      };
    });
    this.state.tasks.unshift(...[...created].reverse());
    this.persist();
    return created.map((t) => ({ ...t }));
  }
  getTask(taskId) {
    return this.state.tasks.find((t) => t.id === taskId);
  }
  listTasksForRun(runId) {
    return this.state.tasks.filter((t) => t.runId === runId).map((t) => ({ ...t }));
  }
  listRunningTasks() {
    return this.state.tasks.filter((t) => t.status === "RUNNING").map((t) => ({ ...t }));
  }
  updateTaskCas(taskId, expectedRevision, patch) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task) throw new Error(`\u672A\u627E\u5230 Task: ${taskId}`);
    if (task.revision !== expectedRevision) {
      throw new Error(`CAS \u51B2\u7A81\uFF1ATask ${taskId} \u5F53\u524D\u7248\u672C ${task.revision} != \u671F\u671B ${expectedRevision}`);
    }
    Object.assign(task, patch, {
      revision: task.revision + 1,
      updatedAt: nowMs()
    });
    this.persist();
    return { ...task };
  }
  setTaskLiveProgress(taskId, progress) {
    const task = this.state.tasks.find((t) => t.id === taskId);
    if (!task || task.status !== "RUNNING") return;
    if (progress.output !== void 0) task.liveOutput = progress.output.slice(-1500);
    if (progress.activity !== void 0) task.liveActivity = progress.activity;
    if (progress.steps !== void 0) task.liveSteps = progress.steps.slice(-6);
  }
  bumpBotStat(botId, kind) {
    const bot = this.state.bots.find((b) => b.id === botId);
    if (!bot) return;
    if (kind === "assigned") bot.stats.totalAssigned += 1;
    if (kind === "succeeded") bot.stats.succeeded += 1;
    if (kind === "failed") bot.stats.failed += 1;
    bot.updatedAt = nowMs();
    this.persist();
  }
  getActiveTaskCount(botId) {
    return this.state.tasks.filter(
      (t) => t.assignedToBotId === botId && (t.status === "DISPATCHED" || t.status === "RUNNING" || t.status === "VERIFYING" || t.status === "WAIT_APPROVAL")
    ).length;
  }
  clearEvents() {
    this.state.events = [];
    this.persist();
  }
  snapshot(engine, liveChats = {}) {
    const loads = this.state.bots.map((bot) => {
      if (!bot.enabled) {
        return { botId: bot.id, activeTasks: 0, status: "offline" };
      }
      if (bot.role === "master") {
        const activeMaster = this.state.runs.filter(
          (r) => r.status === "planning" || r.status === "aggregating"
        ).length;
        return { botId: bot.id, activeTasks: activeMaster, status: activeMaster > 0 ? "busy" : "idle" };
      }
      if (bot.role === "dispatcher") {
        const queued = this.state.tasks.filter((t) => t.status === "QUEUED" || t.status === "DISPATCHED").length;
        return { botId: bot.id, activeTasks: queued, status: queued > 0 ? "busy" : "idle" };
      }
      const activeTasks = this.getActiveTaskCount(bot.id);
      return {
        botId: bot.id,
        activeTasks,
        status: activeTasks > 0 ? "busy" : "idle"
      };
    });
    return {
      bots: this.listBots(),
      loads,
      runs: this.state.runs.map((r) => ({ ...r })),
      tasks: this.state.tasks.map((t) => ({ ...t })),
      events: this.state.events.map((e) => ({ ...e })),
      chats: Object.fromEntries(
        Object.entries(this.state.chats ?? {}).map(([k, arr]) => [k, arr.map((m) => ({ ...m }))])
      ),
      liveChats: { ...liveChats },
      projectMemories: Object.fromEntries(
        Object.entries(this.state.projectMemories ?? {}).map(([k, m]) => [
          k,
          { ...m, completedMilestones: [...m.completedMilestones], openIssues: [...m.openIssues] }
        ])
      ),
      engine,
      serverTime: nowMs()
    };
  }
};

// src/host/orchestrator.ts
import { spawn } from "node:child_process";
import fs3 from "node:fs";
import os2 from "node:os";
import path3 from "node:path";
import { randomUUID as randomUUID2 } from "node:crypto";

// src/host/dispatcher.ts
var TaskDispatcher = class {
  constructor(store) {
    this.store = store;
  }
  store;
  selectWorker(task, preferredBotId) {
    const allBots = this.store.listBots();
    const workers = allBots.filter((b) => b.role === "worker" && b.enabled);
    if (workers.length === 0) {
      return { queuedReason: "\u5F53\u524D\u6CA1\u6709\u5DF2\u542F\u7528\u7684\u4EFB\u52A1 Bot\uFF0C\u8BF7\u5148\u542F\u7528\u6216\u65B0\u5EFA\u81F3\u5C11\u4E00\u4E2A\u4EFB\u52A1 Bot" };
    }
    const failedSet = new Set(task.failedBotIds ?? []);
    const nonFailedWorkers = workers.filter((w) => !failedSet.has(w.id));
    const candidatePool = nonFailedWorkers.length > 0 ? nonFailedWorkers : workers;
    if (preferredBotId && !failedSet.has(preferredBotId)) {
      const preferred = candidatePool.find((w) => w.id === preferredBotId);
      if (preferred) {
        const active = this.store.getActiveTaskCount(preferred.id);
        if (active < preferred.maxConcurrency) {
          return {
            bot: preferred,
            score: 1e3,
            reason: `\u6307\u5B9A\u4F18\u5148\u6D3E\u53D1\u7ED9\u300C${preferred.name}\u300D\uFF08\u5F53\u524D\u8D1F\u8F7D ${active}/${preferred.maxConcurrency}\uFF09`
          };
        }
      }
    }
    const available = candidatePool.map((bot) => ({ bot, active: this.store.getActiveTaskCount(bot.id) })).filter(({ bot, active }) => active < bot.maxConcurrency);
    if (available.length === 0) {
      const summary = candidatePool.map((w) => `${w.name}(${this.store.getActiveTaskCount(w.id)}/${w.maxConcurrency})`).join("\u3001");
      return { queuedReason: `\u4EFB\u52A1 Bot \u5E76\u53D1\u69FD\u4F4D\u5DF2\u6EE1 [${summary}]\uFF0C\u6392\u961F\u7B49\u5F85\u7A7A\u95F2\u69FD\u4F4D` };
    }
    const reqCaps = task.requiredCapabilities.map((c) => c.toLowerCase());
    let best;
    for (const { bot, active } of available) {
      const botCaps = new Set(bot.capabilities.map((c) => c.toLowerCase()));
      const matched = reqCaps.filter((c) => botCaps.has(c));
      const freeRatio = (bot.maxConcurrency - active) / bot.maxConcurrency;
      const total = bot.stats.totalAssigned;
      const successRate = total > 0 ? bot.stats.succeeded / total : 0.8;
      const taskNeedsReview = reqCaps.some((c) => ["test", "review", "qa", "security", "verification", "audit"].includes(c));
      const isPureReviewer = botCaps.has("review") && !botCaps.has("code") && !botCaps.has("research");
      const mismatchPenalty = matched.length === 0 && reqCaps.length > 0 && isPureReviewer && !taskNeedsReview ? -5 : 0;
      const score = matched.length * 20 + freeRatio * 6 + successRate * 3 + (botCaps.has("general") ? 1 : 0) + mismatchPenalty;
      if (!best || score > best.score) {
        best = { bot, score, matched, active };
      }
    }
    if (!best) {
      return { queuedReason: "\u672A\u80FD\u5339\u914D\u5230\u53EF\u7528\u4EFB\u52A1 Bot" };
    }
    const dispatcherName = this.store.getBot(DISPATCHER_BOT_ID)?.name ?? "\u5206\u914D Bot";
    const capText = reqCaps.length > 0 ? `\u9700\u6C42 [${reqCaps.join(", ")}]\uFF0C\u547D\u4E2D ${best.matched.length}/${reqCaps.length} [${best.matched.join(", ") || "\u901A\u7528\u515C\u5E95"}]` : "\u901A\u7528\u4EFB\u52A1\u8DEF\u7531";
    const failoverNote = failedSet.size > 0 ? "\uFF08\u81EA\u52A8\u907F\u5F00\u524D\u6B21\u5931\u8D25 Bot\uFF09" : "";
    return {
      bot: best.bot,
      score: best.score,
      reason: `${dispatcherName} \u6D3E\u5355${failoverNote}\uFF1A${capText}\uFF0C\u8D1F\u8F7D ${best.active}/${best.bot.maxConcurrency}`
    };
  }
};

// src/host/worktree.ts
import { spawnSync } from "node:child_process";
import fs2 from "node:fs";
import path2 from "node:path";
function runGit(cwd, args) {
  const res = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true
  });
  return {
    ok: res.status === 0,
    stdout: (res.stdout || "").trim(),
    stderr: (res.stderr || "").trim()
  };
}
function detectGitRoot(cwd) {
  if (!cwd || !fs2.existsSync(cwd)) return void 0;
  const res = runGit(cwd, ["rev-parse", "--show-toplevel"]);
  if (!res.ok || !res.stdout) return void 0;
  const head = runGit(res.stdout, ["rev-parse", "--verify", "HEAD"]);
  return head.ok ? res.stdout : void 0;
}
function createTaskWorktree(gitRoot, runId, taskId) {
  const gitCommon = runGit(gitRoot, ["rev-parse", "--git-common-dir"]);
  if (gitCommon.ok && gitCommon.stdout) {
    const excludeFile = path2.resolve(gitRoot, gitCommon.stdout, "info", "exclude");
    try {
      fs2.mkdirSync(path2.dirname(excludeFile), { recursive: true });
      const cur = fs2.existsSync(excludeFile) ? fs2.readFileSync(excludeFile, "utf8") : "";
      if (!cur.includes(".dsbot-worktrees")) {
        fs2.appendFileSync(excludeFile, (cur && !cur.endsWith("\n") ? "\n" : "") + ".dsbot-worktrees/\n", "utf8");
      }
    } catch {
    }
  }
  const baseDir = path2.join(gitRoot, ".dsbot-worktrees");
  fs2.mkdirSync(baseDir, { recursive: true });
  const safeTask = taskId.replace(/[^a-zA-Z0-9_-]/g, "");
  const safeRun = runId.replace(/[^a-zA-Z0-9_-]/g, "");
  const worktreePath = path2.join(baseDir, safeTask);
  const branch = `dsbot/${safeRun}/${safeTask}`;
  if (fs2.existsSync(worktreePath)) {
    return { worktreePath, branch };
  }
  const add = runGit(gitRoot, ["worktree", "add", "-b", branch, worktreePath, "HEAD"]);
  if (!add.ok) {
    const retry = runGit(gitRoot, ["worktree", "add", worktreePath, branch]);
    if (!retry.ok) return void 0;
  }
  return { worktreePath, branch };
}
function summarizeWorktreeChanges(worktreePath) {
  if (!fs2.existsSync(worktreePath)) return "";
  const st = runGit(worktreePath, ["status", "--short"]);
  const diff = runGit(worktreePath, ["diff", "--stat"]);
  const parts = [];
  if (st.ok && st.stdout) parts.push(`\u53D8\u66F4\u6587\u4EF6\uFF1A
${st.stdout}`);
  if (diff.ok && diff.stdout) parts.push(`\u7EDF\u8BA1\uFF1A
${diff.stdout}`);
  return parts.join("\n");
}
function mergeTaskWorktree(mainRepoDir, worktreePath, branch, commitMessage) {
  const gitRoot = detectGitRoot(mainRepoDir);
  if (!gitRoot) {
    return { ok: false, message: "\u4E3B\u76EE\u5F55\u4E0D\u662F\u6709\u6548\u7684 Git \u4ED3\u5E93\uFF0C\u65E0\u6CD5\u6267\u884C\u5408\u5E76" };
  }
  if (!fs2.existsSync(worktreePath)) {
    return { ok: false, message: `Worktree \u76EE\u5F55\u4E0D\u5B58\u5728\uFF1A${worktreePath}` };
  }
  const wtStatus = runGit(worktreePath, ["status", "--porcelain"]);
  if (wtStatus.ok && wtStatus.stdout.length > 0) {
    const addRes = runGit(worktreePath, ["add", "-A"]);
    if (!addRes.ok) {
      return { ok: false, message: `\u6682\u5B58 Worktree \u4FEE\u6539\u5931\u8D25\uFF1A${addRes.stderr}` };
    }
    const commitRes = runGit(worktreePath, ["commit", "-m", commitMessage]);
    if (!commitRes.ok) {
      return { ok: false, message: `\u63D0\u4EA4 Worktree \u4FEE\u6539\u5931\u8D25\uFF1A${commitRes.stderr}` };
    }
  }
  const mainStatus = runGit(gitRoot, ["status", "--porcelain"]);
  if (mainStatus.ok && mainStatus.stdout.length > 0) {
    return {
      ok: false,
      message: "\u4E3B\u5DE5\u4F5C\u533A\u5B58\u5728\u672A\u63D0\u4EA4\u6539\u52A8\uFF0C\u8BF7\u5148\u63D0\u4EA4\u6216\u6682\u5B58\u540E\u518D\u5408\u5165\u4EFB\u52A1\u5206\u652F\uFF08\u5B89\u5168\u4FDD\u62A4\u5DF2\u963B\u6B62\u5408\u5E76\uFF09"
    };
  }
  const mergeRes = runGit(gitRoot, ["merge", "--no-ff", branch, "-m", `merge(deepseek-bot): ${commitMessage}`]);
  if (!mergeRes.ok) {
    runGit(gitRoot, ["merge", "--abort"]);
    return {
      ok: false,
      message: `\u5408\u5E76\u5206\u652F ${branch} \u53D1\u751F\u51B2\u7A81\uFF0C\u5DF2\u81EA\u52A8\u56DE\u6EDA\uFF08merge --abort\uFF09\uFF1A${mergeRes.stderr || mergeRes.stdout}`
    };
  }
  const head = runGit(gitRoot, ["rev-parse", "--short", "HEAD"]);
  return {
    ok: true,
    mergedCommit: head.stdout || void 0,
    message: `\u5DF2\u5C06\u5206\u652F ${branch} \u5B89\u5168\u5408\u5165\u4E3B\u5206\u652F\uFF08${head.stdout || "HEAD"}\uFF09`
  };
}
function cleanupTaskWorktree(mainRepoDir, worktreePath, branch) {
  const gitRoot = detectGitRoot(mainRepoDir);
  if (!gitRoot) {
    return { ok: false, message: "\u4E3B\u76EE\u5F55\u4E0D\u662F Git \u4ED3\u5E93" };
  }
  if (fs2.existsSync(worktreePath)) {
    const rmRes = runGit(gitRoot, ["worktree", "remove", "--force", worktreePath]);
    if (!rmRes.ok) {
      try {
        fs2.rmSync(worktreePath, { recursive: true, force: true });
        runGit(gitRoot, ["worktree", "prune"]);
      } catch (err) {
        return { ok: false, message: `\u6E05\u7406 Worktree \u76EE\u5F55\u5931\u8D25\uFF1A${err instanceof Error ? err.message : String(err)}` };
      }
    }
  }
  if (branch) {
    runGit(gitRoot, ["branch", "-D", branch]);
  }
  return { ok: true, message: `\u5DF2\u6E05\u7406 Worktree \u53CA\u4E34\u65F6\u5206\u652F ${branch || ""}`.trim() };
}

// src/host/orchestrator.ts
function deepFreezeValue(v) {
  if (v && typeof v === "object") {
    Object.freeze(v);
    for (const val of Object.values(v)) deepFreezeValue(val);
  }
  return v;
}
function makeUserMessage(text) {
  return deepFreezeValue({
    id: randomUUID2(),
    role: "user",
    content: [{ type: "text", text }],
    source: { kind: "user" }
  });
}
function extractStreamText(stream) {
  if (!Array.isArray(stream)) return "";
  const parts = [];
  for (const rec of stream) {
    if (!rec || typeof rec !== "object") continue;
    const r = rec;
    if (r.type === "text-chunks" && Array.isArray(r.texts)) {
      parts.push(r.texts.filter((x) => typeof x === "string").join(""));
    } else if (r.type === "chunk" && r.chunk?.type === "text-delta" && typeof r.chunk.text === "string") {
      parts.push(r.chunk.text);
    }
  }
  return parts.join("");
}
function extractFinalAssistantBlocks(events) {
  let message;
  const partial = [];
  for (const ev of events) {
    if (!ev || typeof ev !== "object") continue;
    const e = ev;
    if (e.type === "assistant/message") {
      const content = e.data?.message?.content;
      if (Array.isArray(content) && content.length > 0) message = content;
    }
    if (e.type === "assistant/message" || e.type === "assistant/attempt") {
      const text = extractStreamText(e.data?.stream);
      if (text.length > 0) partial.push(text);
    }
  }
  if (message !== void 0) return message;
  const joined = partial.join("");
  return joined.length > 0 ? [{ type: "text", text: joined }] : void 0;
}
function extractLiveProgress(events, startOffset = 0) {
  const slice = events.slice(startOffset);
  const text = blocksToText(extractFinalAssistantBlocks(slice));
  let currentStep = 0;
  const steps = [];
  let activeTool;
  const callNames = /* @__PURE__ */ new Map();
  for (const ev of slice) {
    if (!ev || typeof ev !== "object") continue;
    const e = ev;
    if (e.type === "step/start") {
      const n = Number(e.data?.step);
      if (Number.isFinite(n)) currentStep = n;
    } else if (e.type === "tool/call") {
      const toolName = String(e.data?.name || "tool");
      const callId = String(e.data?.callId || "");
      if (callId) callNames.set(callId, toolName);
      activeTool = toolName;
      steps.push(`\u6267\u884C\u5DE5\u5177\uFF1A${toolName}`);
    } else if (e.type === "tool/result") {
      const msg = e.data?.message;
      const callId = String(msg?.toolCallId || "");
      const doneName = callNames.get(callId);
      if (doneName && activeTool === doneName) activeTool = void 0;
    }
  }
  let activity = "";
  if (activeTool) {
    activity = currentStep > 0 ? `\u7B2C ${currentStep} \u6B65 \xB7 \u6B63\u5728\u8C03\u7528\u5DE5\u5177 ${activeTool}...` : `\u6B63\u5728\u8C03\u7528\u5DE5\u5177 ${activeTool}...`;
  } else if (text) {
    activity = currentStep > 0 ? `\u7B2C ${currentStep} \u6B65 \xB7 \u6B63\u5728\u751F\u6210\u56DE\u590D...` : "\u6B63\u5728\u751F\u6210\u56DE\u590D...";
  } else if (currentStep > 0) {
    activity = `\u7B2C ${currentStep} \u6B65 \xB7 \u6B63\u5728\u601D\u8003\u89C4\u5212...`;
  } else {
    activity = "\u6B63\u5728\u8FDE\u63A5\u6A21\u578B\u601D\u8003...";
  }
  return {
    text,
    activity,
    steps: steps.slice(-6)
  };
}
function extractTokenUsage(events, startOffset = 0) {
  let inputTokens = 0;
  let outputTokens = 0;
  for (const ev of events.slice(startOffset)) {
    if (!ev || typeof ev !== "object") continue;
    const data = ev.data;
    const usage = data?.usage ?? data?.message?.usage;
    if (!usage || typeof usage !== "object") continue;
    const inp = Number(usage.inputTokens ?? usage.input_tokens ?? usage.prompt_tokens ?? 0);
    const out = Number(usage.outputTokens ?? usage.output_tokens ?? usage.completion_tokens ?? 0);
    if (Number.isFinite(inp) && inp > 0) inputTokens += inp;
    if (Number.isFinite(out) && out > 0) outputTokens += out;
  }
  return { inputTokens, outputTokens, totalTokens: inputTokens + outputTokens };
}
function blocksToText(blocks) {
  if (!blocks || blocks.length === 0) return "";
  return blocks.map((b) => b.type === "text" && typeof b.text === "string" ? b.text : "").filter(Boolean).join("\n").trim();
}
function isUpstreamFilterBlocked(text) {
  const t = text.trim();
  return /^This request was blocked by Gemini's filters/i.test(t) || /blocked by Gemini's filters\./i.test(t);
}
function normalizeFsPath(p) {
  const resolved = path3.resolve(p);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}
function inferWorkspaceFromChat(messages, workspaces, currentCwd) {
  if (messages.length === 0) return void 0;
  const normCurrent = normalizeFsPath(currentCwd);
  const recentText = messages.map((m) => m.text).join("\n");
  const normRecent = process.platform === "win32" ? recentText.toLowerCase() : recentText;
  if (normRecent.includes(normCurrent)) return void 0;
  const ordered = [...messages].reverse();
  for (const msg of ordered) {
    const text = msg.text || "";
    const normText = process.platform === "win32" ? text.toLowerCase() : text;
    for (const ws of workspaces) {
      if (!ws.path) continue;
      const normWs = normalizeFsPath(ws.path);
      if (normWs !== normCurrent && normText.includes(normWs) && fs3.existsSync(ws.path)) {
        return ws.path;
      }
    }
    const pathMatches = text.match(/[A-Za-z]:\\[^\s`"'*?|<>()\[\]{}]+/g) ?? [];
    for (const rawCandidate of pathMatches) {
      const cleaned = rawCandidate.replace(/[.,;:!?。，；：！？]+$/, "");
      let probe = cleaned;
      for (let i = 0; i < 4; i++) {
        try {
          if (fs3.existsSync(probe) && fs3.statSync(probe).isDirectory()) {
            const hasProjectMarker = fs3.existsSync(path3.join(probe, ".git")) || fs3.existsSync(path3.join(probe, "package.json")) || fs3.existsSync(path3.join(probe, "backend")) || fs3.existsSync(path3.join(probe, "frontend"));
            if (hasProjectMarker && normalizeFsPath(probe) !== normCurrent) {
              return probe;
            }
          }
        } catch {
        }
        const parent = path3.dirname(probe);
        if (parent === probe) break;
        probe = parent;
      }
    }
  }
  return void 0;
}
function formatChatContextForPrompt(messages, maxChars = 3200) {
  if (messages.length === 0) return "";
  const lines = messages.map((m) => {
    const role = m.sender === "user" ? "\u7528\u6237" : "Bot";
    const body = (m.text || "").trim().slice(0, 900);
    return `[${role}] ${body}`;
  });
  const joined = lines.join("\n\n");
  return joined.length > maxChars ? joined.slice(-maxChars) : joined;
}
function normalizeBlueprintArray(arr) {
  const normalized = [];
  for (const item of arr.slice(0, 12)) {
    if (!item || typeof item !== "object") continue;
    const rec = item;
    const title = typeof rec.title === "string" && rec.title.trim() ? rec.title.trim() : "\u6267\u884C\u5B50\u4EFB\u52A1";
    const description = typeof rec.description === "string" && rec.description.trim() ? rec.description.trim() : title;
    const capsRaw = Array.isArray(rec.requiredCapabilities) ? rec.requiredCapabilities : Array.isArray(rec.capabilities) ? rec.capabilities : [];
    const requiredCapabilities = capsRaw.filter((c) => typeof c === "string").map((c) => c.trim().toLowerCase()).filter(Boolean);
    const depsRaw = Array.isArray(rec.dependsOn) ? rec.dependsOn : Array.isArray(rec.dependsOnIndices) ? rec.dependsOnIndices : [];
    const dependsOnIndices = depsRaw.filter((x) => Number.isInteger(x));
    const verifyCommand = typeof rec.verifyCommand === "string" && rec.verifyCommand.trim() ? rec.verifyCommand.trim() : void 0;
    const requiresReview = Boolean(rec.requiresReview);
    const requiresApproval = typeof rec.requiresApproval === "boolean" ? rec.requiresApproval : void 0;
    normalized.push({
      title,
      description,
      requiredCapabilities,
      dependsOnIndices,
      verifyCommand,
      requiresReview,
      requiresApproval
    });
  }
  return normalized.length > 0 ? normalized : void 0;
}
function extractDispatchDirective(rawText) {
  const marker = "[[DISPATCH_RUN:";
  const idx = rawText.indexOf(marker);
  if (idx < 0) return void 0;
  const jsonStart = rawText.indexOf("{", idx + marker.length);
  if (jsonStart < 0) return void 0;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  let jsonEnd = -1;
  for (let i = jsonStart; i < rawText.length; i++) {
    const ch = rawText[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\" && inStr) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        jsonEnd = i;
        break;
      }
    }
  }
  if (jsonEnd < 0) return void 0;
  const jsonStr = rawText.slice(jsonStart, jsonEnd + 1);
  let closeEnd = rawText.indexOf("]]", jsonEnd + 1);
  if (closeEnd < 0) closeEnd = jsonEnd + 1;
  else closeEnd += 2;
  try {
    const parsed = JSON.parse(jsonStr);
    if (!parsed || typeof parsed !== "object") return void 0;
    const tasks = Array.isArray(parsed.tasks) ? normalizeBlueprintArray(parsed.tasks) : void 0;
    const directive = {
      goal: typeof parsed.goal === "string" && parsed.goal.trim() ? parsed.goal.trim() : void 0,
      cwd: typeof parsed.cwd === "string" && parsed.cwd.trim() ? parsed.cwd.trim() : void 0,
      isolateWorktree: typeof parsed.isolateWorktree === "boolean" ? parsed.isolateWorktree : void 0,
      autoVerify: typeof parsed.autoVerify === "boolean" ? parsed.autoVerify : void 0,
      requireApproval: typeof parsed.requireApproval === "boolean" ? parsed.requireApproval : void 0,
      tasks
    };
    const before = rawText.slice(0, idx).replace(/\s+$/, "");
    const after = rawText.slice(closeEnd).replace(/^\s+/, "");
    const cleanedText = [before, after].filter(Boolean).join("\n\n").trim();
    return { directive, cleanedText };
  } catch {
    return void 0;
  }
}
function looksLikeExecutionIntent(text) {
  const t = text.trim();
  if (!t) return false;
  if (/[？?]$/.test(t) || /^(为什么|怎么回事|解释|介绍|分析|研究|审核|审计|查看|检查|看看|他们都在)/.test(t)) {
    return false;
  }
  return /(执行|实施|动手|开始做|开始修|开始改|帮我改|帮我修|修复|重构|优化|实现|开发|生成|落地|推进|派兵|派单|派给|阶段[一二三四五六七八九十1-9])/.test(t);
}
function sanitizeSubagentName(botId, attempt, seq) {
  const slug = botId.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-+|-+$/g, "");
  const candidate = `bot-${slug || "worker"}-${seq}-${attempt}`.slice(0, 32).replace(/-+$/g, "");
  if (/^[a-z][a-z0-9-]{0,31}$/.test(candidate) && candidate !== "lead") {
    return candidate;
  }
  return `worker-${seq}-${attempt}`;
}
function parsePlannedTasks(rawText, fallbackGoal) {
  const tryParseArray = (candidate) => {
    try {
      const parsed = JSON.parse(candidate);
      const arr = Array.isArray(parsed) ? parsed : parsed && typeof parsed === "object" && Array.isArray(parsed.tasks) ? parsed.tasks : void 0;
      if (!arr || arr.length === 0) return void 0;
      const normalized = [];
      for (const item of arr.slice(0, 12)) {
        if (!item || typeof item !== "object") continue;
        const rec = item;
        const title = typeof rec.title === "string" && rec.title.trim() ? rec.title.trim() : "\u6267\u884C\u5B50\u4EFB\u52A1";
        const description = typeof rec.description === "string" && rec.description.trim() ? rec.description.trim() : title;
        const capsRaw = Array.isArray(rec.requiredCapabilities) ? rec.requiredCapabilities : Array.isArray(rec.capabilities) ? rec.capabilities : [];
        const requiredCapabilities = capsRaw.filter((c) => typeof c === "string").map((c) => c.trim().toLowerCase()).filter(Boolean);
        const depsRaw = Array.isArray(rec.dependsOn) ? rec.dependsOn : Array.isArray(rec.dependsOnIndices) ? rec.dependsOnIndices : [];
        const dependsOnIndices = depsRaw.filter((x) => Number.isInteger(x));
        const verifyCommand = typeof rec.verifyCommand === "string" && rec.verifyCommand.trim() ? rec.verifyCommand.trim() : void 0;
        const requiresReview = Boolean(rec.requiresReview);
        const requiresApproval = typeof rec.requiresApproval === "boolean" ? rec.requiresApproval : void 0;
        normalized.push({
          title,
          description,
          requiredCapabilities,
          dependsOnIndices,
          verifyCommand,
          requiresReview,
          requiresApproval
        });
      }
      return normalized.length > 0 ? normalized : void 0;
    } catch {
      return void 0;
    }
  };
  const fenceMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    const parsed = tryParseArray(fenceMatch[1].trim());
    if (parsed) return parsed;
  }
  const firstBracket = rawText.indexOf("[");
  const lastBracket = rawText.lastIndexOf("]");
  if (firstBracket >= 0 && lastBracket > firstBracket) {
    const parsed = tryParseArray(rawText.slice(firstBracket, lastBracket + 1));
    if (parsed) return parsed;
  }
  return [
    {
      title: "\u6267\u884C\u7528\u6237\u76EE\u6807",
      description: `\u76EE\u6807\uFF1A${fallbackGoal}

\u603B Bot \u89C4\u5212\u4E0A\u4E0B\u6587\uFF1A
${rawText.slice(0, 1200)}`,
      requiredCapabilities: ["general"]
    }
  ];
}
function runVerifyShellCommand(command, cwd, signal, timeoutMs = 6e4) {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      windowsHide: true
    });
    const chunks = [];
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill();
        resolve({ ok: false, output: `\u9A8C\u8BC1\u547D\u4EE4\u8D85\u65F6\uFF08>${timeoutMs}ms\uFF09\uFF1A${command}` });
      }
    }, timeoutMs);
    const onAbort = () => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        child.kill();
        resolve({ ok: false, output: "\u9A8C\u8BC1\u547D\u4EE4\u5DF2\u7EC8\u6B62" });
      }
    };
    signal.addEventListener("abort", onAbort, { once: true });
    child.stdout?.on("data", (d) => chunks.push(String(d)));
    child.stderr?.on("data", (d) => chunks.push(String(d)));
    child.on("error", (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        resolve({ ok: false, output: err.message });
      }
    });
    child.on("close", (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        const text = chunks.join("").trim();
        resolve({ ok: code === 0, output: text || `exit code ${code}` });
      }
    });
  });
}
var BotOrchestrator = class {
  constructor(ctx, store) {
    this.ctx = ctx;
    this.store = store;
    this.dispatcher = new TaskDispatcher(store);
  }
  ctx;
  store;
  dispatcher;
  activeRuns = /* @__PURE__ */ new Map();
  activeChats = /* @__PURE__ */ new Map();
  liveChats = /* @__PURE__ */ new Map();
  lastChatCwdByBot = /* @__PURE__ */ new Map();
  masterProtocolInjectedSessions = /* @__PURE__ */ new Set();
  taskSeq = 0;
  watchdogTimer;
  getLiveChats() {
    return Object.fromEntries(this.liveChats.entries());
  }
  startWatchdog(intervalMs = 1e3) {
    if (this.watchdogTimer) clearInterval(this.watchdogTimer);
    this.watchdogTimer = setInterval(() => {
      void this.sweepTimedOutTasks();
    }, intervalMs);
    if (typeof this.watchdogTimer.unref === "function") {
      this.watchdogTimer.unref();
    }
    return () => {
      if (this.watchdogTimer) {
        clearInterval(this.watchdogTimer);
        this.watchdogTimer = void 0;
      }
    };
  }
  async sweepTimedOutTasks() {
    const now = Date.now();
    const running = this.store.listRunningTasks();
    for (const task of running) {
      const startedAt = task.startedAt ?? task.updatedAt;
      if (now - startedAt <= task.timeoutMs) continue;
      const ctrl = this.activeRuns.get(task.runId);
      const abort = ctrl?.taskAborts.get(task.id);
      const failedBotId = task.assignedToBotId;
      const failedBotName = failedBotId ? this.store.getBot(failedBotId)?.name ?? failedBotId : "\u672A\u77E5 Bot";
      abort?.abort();
      ctrl?.taskAborts.delete(task.id);
      const latest = this.store.getTask(task.id);
      if (!latest || latest.status !== "RUNNING") continue;
      if (failedBotId) this.store.bumpBotStat(failedBotId, "failed");
      const nextFailedIds = failedBotId ? Array.from(/* @__PURE__ */ new Set([...latest.failedBotIds ?? [], failedBotId])) : latest.failedBotIds ?? [];
      this.store.recordEvent({
        runId: latest.runId,
        taskId: latest.id,
        actorBotId: DISPATCHER_BOT_ID,
        actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? "\u5206\u914D Bot",
        actorRole: "dispatcher",
        targetBotId: failedBotId ?? void 0,
        targetBotName: failedBotName,
        type: "TASK_TIMEOUT",
        message: `\u770B\u95E8\u72D7\u544A\u8B66\uFF1A\u300C${latest.title}\u300D\u5728\u300C${failedBotName}\u300D\u6267\u884C\u8D85\u65F6\uFF08>${Math.round(latest.timeoutMs / 1e3)}s\uFF09`
      });
      if (latest.attempt < latest.maxAttempts) {
        this.store.updateTaskCas(latest.id, latest.revision, {
          status: "QUEUED",
          assignedToBotId: null,
          liveOutput: void 0,
          failedBotIds: nextFailedIds,
          reworkFeedback: `\u524D\u6B21\u6267\u884C\u5728\u300C${failedBotName}\u300D\u8D85\u65F6\uFF0C\u8BF7\u66F4\u9AD8\u6548\u5730\u76F4\u63A5\u5B8C\u6210\u4EFB\u52A1\u3002`,
          dispatchReason: `\u8D85\u65F6\u81EA\u52A8\u6545\u969C\u8F6C\u79FB\uFF1A\u907F\u5F00\u300C${failedBotName}\u300D\u91CD\u65B0\u6D3E\u5355`
        });
        await this.scheduleReadyTasks(latest.runId);
      } else {
        this.store.updateTaskCas(latest.id, latest.revision, {
          status: "FAILED",
          liveOutput: void 0,
          failedBotIds: nextFailedIds,
          error: `\u4EFB\u52A1\u6267\u884C\u8D85\u65F6\uFF08\u5DF2\u91CD\u8BD5 ${latest.attempt} \u6B21\uFF09`,
          finishedAt: Date.now()
        });
        await this.scheduleReadyTasks(latest.runId);
      }
    }
  }
  async getEngineStatus() {
    const sc = this.ctx.get("sessionController");
    const subagents = this.ctx.get("subagents");
    const wsReg = this.ctx.get("workspaceRegistry");
    const workspaces = [];
    if (wsReg && typeof wsReg.list === "function") {
      try {
        for (const ws of wsReg.list()) {
          if (ws && typeof ws.path === "string") {
            workspaces.push({ id: String(ws.id), title: String(ws.title || ws.path), path: ws.path });
          }
        }
      } catch {
      }
    }
    const llm = this.ctx.get("llm");
    const defaultModelSvc = this.ctx.get("agentDefaultModel");
    let defaultModel;
    try {
      const sel = defaultModelSvc?.currentSelection?.();
      if (sel?.provider && sel?.model) {
        defaultModel = {
          provider: String(sel.provider),
          model: String(sel.model),
          ...sel.reasoningEffort ? { reasoningEffort: String(sel.reasoningEffort) } : {}
        };
      }
    } catch {
    }
    const modelCatalog = [];
    if (llm && typeof llm.listProviders === "function" && typeof llm.listModels === "function") {
      try {
        const providers = llm.listProviders();
        for (const p of providers) {
          try {
            const models = await llm.listModels(p.id);
            if (!Array.isArray(models) || models.length === 0) continue;
            const entries = await Promise.all(
              models.map(async (m) => {
                let efforts;
                try {
                  const info = await llm.resolveModelInfo?.(p.id, m.id);
                  const raw = info?.reasoning?.efforts;
                  if (Array.isArray(raw) && raw.length > 0) {
                    efforts = raw.map((e) => String(e.id));
                  }
                } catch {
                }
                return {
                  id: String(m.id),
                  name: String(m.name || m.id),
                  ...efforts ? { efforts } : {}
                };
              })
            );
            modelCatalog.push({
              providerId: String(p.id),
              providerName: String(p.name || p.id),
              models: entries
            });
          } catch {
          }
        }
      } catch {
      }
    }
    const defaultCwd = workspaces[0]?.path || process.cwd() || os2.homedir();
    return {
      dshEngineReady: Boolean(sc && subagents),
      hasSessionController: Boolean(sc),
      hasSubagents: Boolean(subagents),
      defaultCwd,
      workspaces,
      defaultModel,
      modelCatalog
    };
  }
  getDshServices() {
    const sessionController = this.ctx.get("sessionController");
    const subagents = this.ctx.get("subagents");
    const sessions = this.ctx.get("sessions");
    if (!sessionController || !subagents) {
      throw new Error("DSH \u4F1A\u8BDD\u6216 Subagent \u5F15\u64CE\u5C1A\u672A\u5C31\u7EEA\uFF0C\u8BF7\u786E\u8BA4\u5F53\u524D Profile \u5DF2\u542F\u7528 dsh-base / dsh-subagent");
    }
    return { sessionController, subagents, sessions };
  }
  async startRun(input) {
    const goal = input.goal.trim();
    if (!goal) throw new Error("\u76EE\u6807\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A");
    const engine = await this.getEngineStatus();
    const requestedCwd = input.cwd?.trim() || engine.defaultCwd;
    const sourceChatBotId = input.sourceChatBotId?.trim() || void 0;
    let cwd = requestedCwd;
    let alignedFromCwd;
    if (sourceChatBotId && normalizeFsPath(requestedCwd) === normalizeFsPath(engine.defaultCwd)) {
      const recentChat = this.store.getChatMessages(sourceChatBotId, 8);
      const inferred = inferWorkspaceFromChat(recentChat, engine.workspaces, requestedCwd);
      if (inferred) {
        alignedFromCwd = requestedCwd;
        cwd = inferred;
      }
    }
    const run = this.store.createRun(goal, cwd, {
      isolateWorktree: input.isolateWorktree,
      autoVerify: input.autoVerify,
      requireApproval: input.requireApproval,
      taskTimeoutMs: input.taskTimeoutMs,
      tokenBudget: input.tokenBudget,
      sourceChatBotId
    });
    if (alignedFromCwd && sourceChatBotId) {
      const botName = this.store.getBot(sourceChatBotId)?.name ?? sourceChatBotId;
      this.store.recordEvent({
        runId: run.id,
        actorBotId: DISPATCHER_BOT_ID,
        actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? "\u5206\u914D Bot",
        actorRole: "dispatcher",
        type: "SYSTEM_RECOVERY",
        message: `\u5DF2\u6839\u636E\u300C${botName}\u300D\u8FD1\u671F\u5BF9\u8BDD\u4E0A\u4E0B\u6587\u81EA\u52A8\u5BF9\u9F50\u5DE5\u4F5C\u76EE\u5F55\uFF1A${cwd}\uFF08\u539F\u9ED8\u8BA4\u76EE\u5F55\uFF1A${alignedFromCwd}\uFF09`
      });
    }
    const prePlannedTasks = Array.isArray(input.prePlannedTasks) && input.prePlannedTasks.length > 0 ? normalizeBlueprintArray(input.prePlannedTasks) : void 0;
    const ctrl = {
      masterAbort: new AbortController(),
      taskAborts: /* @__PURE__ */ new Map(),
      preferredBotId: input.preferredBotId?.trim() || void 0,
      ...prePlannedTasks ? { prePlannedTasks } : {}
    };
    this.activeRuns.set(run.id, ctrl);
    void this.driveRunLifecycle(run.id, ctrl).catch((err) => {
      const msg = err instanceof Error ? err.message : String(err);
      this.failRun(run.id, msg);
    });
    return run;
  }
  async resolveLiveMasterAgent(run) {
    const { sessionController } = this.getDshServices();
    let sessionId = run.masterSessionId;
    if (!sessionId) {
      const created = await sessionController.create({ cwd: run.cwd });
      sessionId = String(created.sessionId);
      this.store.updateRun(run.id, { masterSessionId: sessionId });
    }
    const resolved = await sessionController.resolveAgent(sessionId);
    if (!resolved || "error" in resolved && resolved.error || !resolved.agent) {
      throw new Error(`\u65E0\u6CD5\u6062\u590D\u603B Bot \u4F1A\u8BDD (${sessionId})`);
    }
    const masterBot = this.store.getBot(MASTER_BOT_ID);
    if (masterBot?.provider && masterBot?.model && typeof resolved.agent.model?.select === "function") {
      try {
        const selected = {
          provider: masterBot.provider,
          model: masterBot.model,
          ...masterBot.reasoningEffort ? { reasoningEffort: masterBot.reasoningEffort } : {}
        };
        const llm = this.ctx.get("llm");
        if (typeof llm?.resolveCallConfig === "function") {
          await llm.resolveCallConfig(selected);
        }
        resolved.agent.model.select(selected);
      } catch (err) {
        this.store.recordEvent({
          runId: run.id,
          actorBotId: MASTER_BOT_ID,
          actorBotName: masterBot.name,
          actorRole: "master",
          type: "SYSTEM_RECOVERY",
          message: `\u603B Bot \u6307\u5B9A\u6A21\u578B ${masterBot.provider}/${masterBot.model} \u4E0D\u53EF\u7528\uFF0C\u5DF2\u56DE\u9000\u9ED8\u8BA4\u6A21\u578B\uFF1A${err instanceof Error ? err.message : String(err)}`
        });
      }
    }
    return resolved.agent;
  }
  async driveRunLifecycle(runId, ctrl) {
    const run = this.store.getRun(runId);
    if (!run || ctrl.masterAbort.signal.aborted) return;
    const masterBot = this.store.getBot(MASTER_BOT_ID);
    if (ctrl.prePlannedTasks && ctrl.prePlannedTasks.length > 0) {
      const tasks2 = this.store.createTasks(run.id, ctrl.prePlannedTasks, run.taskTimeoutMs, Boolean(run.requireApproval));
      this.store.updateRun(run.id, { status: "running" });
      const blockedCount2 = tasks2.filter((t) => t.status === "BLOCKED").length;
      this.store.recordEvent({
        runId: run.id,
        actorBotId: MASTER_BOT_ID,
        actorBotName: masterBot?.name ?? "\u603B Bot",
        actorRole: "master",
        type: "PLAN_READY",
        message: `\u603B Bot \u5B8C\u6210 DAG \u62C6\u89E3\uFF08\u76F4\u901A\u6D3E\u5355\uFF09\uFF1A\u5171 ${tasks2.length} \u4E2A\u4EFB\u52A1\uFF08\u5176\u4E2D ${blockedCount2} \u4E2A\u4F9D\u8D56\u524D\u7F6E\u89E3\u9501\uFF09\uFF0C\u5DF2\u79FB\u4EA4\u5206\u914D Bot \u8C03\u5EA6`
      });
      await this.scheduleReadyTasks(run.id);
      return;
    }
    const workerRoster = this.store.listBots().filter((b) => b.role === "worker" && b.enabled).map((b) => `- ${b.name} (id=${b.id}, \u80FD\u529B=[${b.capabilities.join(", ")}], \u5E76\u53D1=${b.maxConcurrency}): ${b.description}`).join("\n");
    const memory = this.store.getProjectMemory(run.cwd);
    const memoryContext = [
      memory.architectureNotes ? `[\u67B6\u6784\u7EA6\u5B9A]
${memory.architectureNotes}` : "",
      memory.completedMilestones.length > 0 ? `[\u5DF2\u5B8C\u6210\u91CC\u7A0B\u7891\uFF08\u8BF7\u52FF\u91CD\u590D\u5F00\u53D1\uFF09]
${memory.completedMilestones.slice(-10).map((m) => "- " + m).join("\n")}` : "",
      memory.openIssues.length > 0 ? `[\u5F85\u89E3\u51B3\u4E8B\u9879]
${memory.openIssues.map((i) => "- " + i).join("\n")}` : ""
    ].filter(Boolean).join("\n\n");
    const sourceChatHistory = run.sourceChatBotId ? this.store.getChatMessages(run.sourceChatBotId, 6) : [];
    const sourceChatBlock = formatChatContextForPrompt(sourceChatHistory, 3200);
    const sourceBotName = run.sourceChatBotId ? this.store.getBot(run.sourceChatBotId)?.name ?? run.sourceChatBotId : "";
    const masterAgent = await this.resolveLiveMasterAgent(run);
    const { sessions } = this.getDshServices();
    const startOffset = typeof masterAgent.session?.snapshotEvents === "function" ? masterAgent.session.snapshotEvents().length : 0;
    const planningPrompt = [
      masterBot?.systemPrompt ?? "\u4F60\u662F\u603B Bot\u3002",
      "",
      "\u5F53\u524D\u4F60\u7EDF\u7BA1\u4E14\u53EF\u7531\u300C\u5206\u914D Bot\u300D\u8C03\u5EA6\u7684\u4EFB\u52A1 Bot \u540D\u518C\u5982\u4E0B\uFF1A",
      workerRoster || "- \uFF08\u6682\u65E0\u542F\u7528\u4E2D\u7684\u4EFB\u52A1 Bot\uFF09",
      memoryContext ? `
\u5F53\u524D\u9879\u76EE\u957F\u671F\u8BB0\u5FC6\u8D26\u672C\uFF1A
${memoryContext}` : "",
      sourceChatBlock ? [
        `
[\u6765\u6E90\u5BF9\u8BDD\u4E0A\u4E0B\u6587\uFF08\u7528\u6237\u4ECE\u300C${sourceBotName}\u300D\u5BF9\u8BDD\u7A97\u53E3\u76F4\u63A5\u70B9\u51FB\u300C\u6D3E\u53D1\u7ED9\u56E2\u961F\u6267\u884C\u300D\uFF09]`,
        sourceChatBlock,
        "\u6CE8\u610F\uFF1A\u7528\u6237\u672C\u6B21\u6307\u4EE4\u7D27\u63A5\u4E0A\u8FF0\u5BF9\u8BDD\u3002\u5982\u679C\u603B\u76EE\u6807\u4F7F\u7528\u4E86\u6307\u4EE3\u6027\u8868\u8FF0\uFF08\u5982\u300C\u6267\u884C\u9636\u6BB5\u4E8C\u300D\u300C\u7EE7\u7EED\u300D\u300C\u6309\u4E0A\u9762\u65B9\u6848\u505A\u300D\uFF09\uFF0C\u5FC5\u987B\u4E25\u683C\u627F\u63A5\u4E0A\u8FF0\u5BF9\u8BDD\u91CC\u786E\u5B9A\u7684\u76EE\u6807\u9879\u76EE\u3001\u6A21\u5757\u4E0E\u9636\u6BB5\u65B9\u6848\uFF0C\u7981\u6B62\u5FFD\u7565\u5BF9\u8BDD\u4E0A\u4E0B\u6587\u53BB\u731C\u6D4B\u5DE5\u4F5C\u76EE\u5F55\u4E2D\u65E0\u5173\u7684\u5386\u53F2\u6587\u4EF6\u3002"
      ].join("\n") : "",
      "",
      `\u7528\u6237\u4E0B\u8FBE\u7684\u603B\u76EE\u6807\uFF1A${run.goal}`,
      `\u5DE5\u4F5C\u76EE\u5F55\uFF1A${run.cwd}`,
      "",
      "\u8BF7\u4F60\u4F5C\u4E3A\u603B Bot\uFF0C\u5C06\u8FD9\u4E2A\u76EE\u6807\u62C6\u89E3\u4E3A 1 \u5230 6 \u4E2A\u8FB9\u754C\u6E05\u6670\u7684 DAG \u5B50\u4EFB\u52A1\u3002",
      "\u8BF7\u4E25\u683C\u53EA\u8F93\u51FA\u4E00\u4E2A JSON \u6570\u7EC4\uFF08\u53EF\u7528 ```json ... ``` \u5305\u88F9\uFF09\uFF0C\u6BCF\u4E2A\u5143\u7D20\u5305\u542B\uFF1A",
      '- "title": \u7B80\u77ED\u4E2D\u6587\u4EFB\u52A1\u6807\u9898',
      '- "description": \u8BE6\u7EC6\u6267\u884C\u6307\u4EE4\u4E0E\u9A8C\u6536\u6807\u51C6',
      '- "requiredCapabilities": \u5B57\u7B26\u4E32\u6570\u7EC4\uFF08\u4ECE\u4E0A\u8FF0 Bot \u80FD\u529B\u6807\u7B7E\u4E2D\u6311\u9009\uFF09',
      '- "dependsOn": \u53EF\u9009\uFF0C\u6574\u6570\u6570\u7EC4\uFF080-based \u524D\u7F6E\u4EFB\u52A1\u4E0B\u6807\uFF09',
      '- "verifyCommand": \u53EF\u9009\uFF0C\u4EFB\u52A1\u5B8C\u6210\u540E\u7528\u4E8E\u81EA\u52A8\u9A8C\u6536\u7684\u547D\u4EE4\uFF08\u65E0\u5219\u7701\u7565\uFF09',
      '- "requiresReview": \u53EF\u9009\u5E03\u5C14\u503C\uFF0C\u662F\u5426\u9700\u8981\u6D4B\u8BD5\u5BA1\u67E5 Bot \u4ECB\u5165\u590D\u6838',
      '- "requiresApproval": \u53EF\u9009\u5E03\u5C14\u503C\uFF0C\u5B8C\u6210\u540E\u662F\u5426\u9700\u8981\u4EBA\u5DE5\u5BA1\u6279\u786E\u8BA4\u518D\u89E3\u9501\u4E0B\u6E38'
    ].join("\n");
    this.store.updateRun(run.id, { liveActivity: "\u603B Bot \u6B63\u5728\u8BFB\u53D6\u4E0A\u4E0B\u6587\u5E76\u62C6\u89E3 DAG \u4EFB\u52A1..." });
    masterAgent.followup(makeUserMessage(planningPrompt));
    await sessions?.flush?.(masterAgent.session).catch(() => false);
    const planPoll = setInterval(() => {
      try {
        if (typeof masterAgent.session?.snapshotEvents === "function") {
          const prog = extractLiveProgress(masterAgent.session.snapshotEvents(), startOffset);
          this.store.updateRun(run.id, { liveActivity: `\u89C4\u5212\u4E2D \xB7 ${prog.activity}` });
        }
      } catch {
      }
    }, 450);
    if (typeof planPoll.unref === "function") planPoll.unref();
    try {
      await masterAgent.whenIdle();
    } finally {
      clearInterval(planPoll);
    }
    this.store.updateRun(run.id, { liveActivity: void 0 });
    if (ctrl.masterAbort.signal.aborted) return;
    const events = typeof masterAgent.session?.snapshotEvents === "function" ? masterAgent.session.snapshotEvents() : [];
    const planUsage = extractTokenUsage(events, startOffset);
    if (planUsage.totalTokens > 0) this.store.addRunTokens(run.id, planUsage);
    const planText = blocksToText(extractFinalAssistantBlocks(events));
    if (isUpstreamFilterBlocked(planText)) {
      throw new Error("\u603B Bot \u4EFB\u52A1\u62C6\u89E3\u8BF7\u6C42\u88AB\u4E0A\u6E38\u6A21\u578B\u5B89\u5168\u8FC7\u6EE4\u62E6\u622A\uFF08blocked by filters\uFF09\uFF0C\u672A\u751F\u6210\u5B50\u4EFB\u52A1\uFF1B\u8BF7\u66F4\u6362\u6A21\u578B\u6216\u8865\u5168\u5177\u4F53\u63CF\u8FF0\u540E\u91CD\u8BD5\u3002");
    }
    const planned = parsePlannedTasks(planText, run.goal);
    const tasks = this.store.createTasks(run.id, planned, run.taskTimeoutMs, Boolean(run.requireApproval));
    this.store.updateRun(run.id, { status: "running" });
    const blockedCount = tasks.filter((t) => t.status === "BLOCKED").length;
    this.store.recordEvent({
      runId: run.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: masterBot?.name ?? "\u603B Bot",
      actorRole: "master",
      type: "PLAN_READY",
      message: `\u603B Bot \u5B8C\u6210 DAG \u62C6\u89E3\uFF1A\u5171 ${tasks.length} \u4E2A\u4EFB\u52A1\uFF08\u5176\u4E2D ${blockedCount} \u4E2A\u4F9D\u8D56\u524D\u7F6E\u89E3\u9501\uFF09\uFF0C\u5DF2\u79FB\u4EA4\u5206\u914D Bot \u8C03\u5EA6`
    });
    await this.scheduleReadyTasks(run.id);
  }
  async scheduleReadyTasks(runId) {
    const run = this.store.getRun(runId);
    if (!run || run.status === "cancelled" || run.status === "completed" || run.status === "failed") return;
    const ctrl = this.activeRuns.get(runId);
    if (!ctrl || ctrl.masterAbort.signal.aborted) return;
    if (run.tokenBudget && (run.tokenUsage?.totalTokens ?? 0) >= run.tokenBudget) {
      const queuedOrBlocked = this.store.listTasksForRun(runId).filter((t) => t.status === "BLOCKED" || t.status === "QUEUED");
      for (const t of queuedOrBlocked) {
        this.store.updateTaskCas(t.id, t.revision, {
          status: "CANCELLED",
          error: `\u5DF2\u8FBE\u5230\u5355\u6B21\u8FD0\u884C Token \u9884\u7B97\u4E0A\u9650 (${run.tokenBudget})`,
          finishedAt: Date.now()
        });
      }
      if (queuedOrBlocked.length > 0) {
        this.store.recordEvent({
          runId,
          actorBotId: MASTER_BOT_ID,
          actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
          actorRole: "master",
          type: "BUDGET_EXCEEDED",
          message: `\u8FBE\u5230 Token \u9884\u7B97\u4E0A\u9650 (${run.tokenUsage?.totalTokens}/${run.tokenBudget})\uFF0C\u5DF2\u7194\u65AD\u672A\u6D3E\u53D1\u4EFB\u52A1`
        });
      }
      await this.checkRunCompletion(runId);
      return;
    }
    const allTasks = this.store.listTasksForRun(runId);
    const taskById = new Map(allTasks.map((t) => [t.id, t]));
    for (const task of allTasks) {
      if (task.status !== "BLOCKED") continue;
      const deps = task.dependsOn.map((id) => taskById.get(id)).filter((d) => Boolean(d));
      const failedDep = deps.find((d) => d.status === "FAILED" || d.status === "CANCELLED");
      if (failedDep) {
        const failed = this.store.updateTaskCas(task.id, task.revision, {
          status: "FAILED",
          error: `\u524D\u7F6E\u4EFB\u52A1\u300C${failedDep.title}\u300D\u672A\u80FD\u6210\u529F\u5B8C\u6210\uFF0C\u5DF2\u7EA7\u8054\u963B\u65AD`,
          finishedAt: Date.now()
        });
        taskById.set(failed.id, failed);
        this.store.recordEvent({
          runId,
          taskId: failed.id,
          actorBotId: DISPATCHER_BOT_ID,
          actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? "\u5206\u914D Bot",
          actorRole: "dispatcher",
          type: "TASK_FAILED",
          message: `\u56E0\u524D\u7F6E\u4F9D\u8D56\u300C${failedDep.title}\u300D\u5931\u8D25\uFF0C\u7EA7\u8054\u963B\u65AD\u300C${failed.title}\u300D`
        });
        continue;
      }
      const allDone = deps.every((d) => d.status === "SUCCEEDED");
      if (allDone) {
        const unlocked = this.store.updateTaskCas(task.id, task.revision, {
          status: "QUEUED",
          dispatchReason: "\u524D\u7F6E\u4F9D\u8D56\u5DF2\u5168\u90E8\u6EE1\u8DB3\uFF0C\u7B49\u5F85\u5206\u914D Bot \u6D3E\u5355"
        });
        taskById.set(unlocked.id, unlocked);
        this.store.recordEvent({
          runId,
          taskId: unlocked.id,
          actorBotId: DISPATCHER_BOT_ID,
          actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? "\u5206\u914D Bot",
          actorRole: "dispatcher",
          type: "TASK_UNLOCKED",
          message: `\u524D\u7F6E\u4F9D\u8D56\u5168\u90E8\u5C31\u7EEA\uFF0C\u89E3\u9501\u4EFB\u52A1\u300C${unlocked.title}\u300D\u8FDB\u5165\u6D3E\u5355\u961F\u5217`
        });
      }
    }
    const refreshedTasks = this.store.listTasksForRun(runId);
    const queued = refreshedTasks.filter((t) => t.status === "QUEUED");
    for (const task of queued) {
      const decision = this.dispatcher.selectWorker(task, ctrl.preferredBotId);
      if ("queuedReason" in decision) {
        if (task.dispatchReason !== decision.queuedReason) {
          this.store.updateTaskCas(task.id, task.revision, { dispatchReason: decision.queuedReason });
        }
        continue;
      }
      const dispatched = this.store.updateTaskCas(task.id, task.revision, {
        status: "DISPATCHED",
        assignedByBotId: DISPATCHER_BOT_ID,
        assignedToBotId: decision.bot.id,
        dispatchReason: decision.reason,
        attempt: task.attempt + 1
      });
      this.store.bumpBotStat(decision.bot.id, "assigned");
      this.store.recordEvent({
        runId,
        taskId: dispatched.id,
        actorBotId: DISPATCHER_BOT_ID,
        actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? "\u5206\u914D Bot",
        actorRole: "dispatcher",
        targetBotId: decision.bot.id,
        targetBotName: decision.bot.name,
        type: "TASK_DISPATCHED",
        message: `\u5206\u914D Bot \u5C06\u300C${dispatched.title}\u300D\u6D3E\u7ED9\u300C${decision.bot.name}\u300D\uFF1A${decision.reason}`
      });
      void this.executeTask(dispatched.id, decision.bot);
    }
    await this.checkRunCompletion(runId);
  }
  async executeTask(taskId, workerBot) {
    const current = this.store.getTask(taskId);
    if (!current) return;
    const run = this.store.getRun(current.runId);
    if (!run || run.status === "cancelled") return;
    const ctrl = this.activeRuns.get(run.id);
    if (!ctrl) return;
    const taskAbort = new AbortController();
    ctrl.taskAborts.set(taskId, taskAbort);
    let progressTimer;
    try {
      let execCwd = current.worktreePath || run.cwd;
      let worktreePath = current.worktreePath;
      let worktreeBranch = current.worktreeBranch;
      if (run.isolateWorktree && !worktreePath) {
        const gitRoot = detectGitRoot(run.cwd);
        if (gitRoot) {
          const wt = createTaskWorktree(gitRoot, run.id, current.id);
          if (wt) {
            worktreePath = wt.worktreePath;
            worktreeBranch = wt.branch;
            execCwd = wt.worktreePath;
            this.store.recordEvent({
              runId: run.id,
              taskId: current.id,
              actorBotId: workerBot.id,
              actorBotName: workerBot.name,
              actorRole: workerBot.role,
              type: "WORKTREE_CREATED",
              message: `\u5DF2\u4E3A\u300C${current.title}\u300D\u5206\u914D\u9694\u79BB Git Worktree\uFF08\u5206\u652F ${wt.branch}\uFF09`
            });
          }
        }
      }
      const runningTask = this.store.updateTaskCas(current.id, current.revision, {
        status: "RUNNING",
        startedAt: Date.now(),
        liveOutput: void 0,
        worktreePath,
        worktreeBranch,
        error: void 0
      });
      this.store.recordEvent({
        runId: run.id,
        taskId: runningTask.id,
        actorBotId: workerBot.id,
        actorBotName: workerBot.name,
        actorRole: workerBot.role,
        type: "TASK_STARTED",
        message: `\u300C${workerBot.name}\u300D\u5DF2\u63A5\u5355\u5F00\u59CB\u6267\u884C\uFF1A${runningTask.title}\uFF08\u7B2C ${runningTask.attempt} \u6B21\u5C1D\u8BD5\uFF0C\u8FD4\u5DE5 ${runningTask.reworkCount} \u6B21\uFF09`
      });
      const masterAgent = await this.resolveLiveMasterAgent(run);
      const { subagents, sessions } = this.getDshServices();
      const allRunTasks = this.store.listTasksForRun(run.id);
      const upstreamContext = runningTask.dependsOn.map((depId) => allRunTasks.find((t) => t.id === depId)).filter((d) => Boolean(d)).map((d) => `- \u524D\u7F6E\u4EFB\u52A1\u300C${d.title}\u300D\u4EA4\u4ED8\u7ED3\u679C\uFF1A
${d.resultSummary || "\uFF08\u65E0\u6458\u8981\uFF09"}`).join("\n\n");
      this.taskSeq += 1;
      const safeName = sanitizeSubagentName(workerBot.id, runningTask.attempt, this.taskSeq);
      const workerChatSnippet = run.sourceChatBotId ? formatChatContextForPrompt(this.store.getChatMessages(run.sourceChatBotId, 4), 1200) : "";
      const workerPrompt = [
        `[\u89D2\u8272\u8EAB\u4EFD] \u4F60\u662F\u300C${workerBot.name}\u300D\uFF0C\u96B6\u5C5E\u4E8E\u603B Bot\uFF08${MASTER_BOT_ID}\uFF09\u7BA1\u7406\uFF0C\u5F53\u524D\u7531\u5206\u914D Bot \u6D3E\u5355\u7ED9\u4F60\u6267\u884C\u5B50\u4EFB\u52A1\u3002`,
        workerBot.systemPrompt ? `[\u89D2\u8272\u89C4\u8303] ${workerBot.systemPrompt}` : "",
        `[\u5DE5\u4F5C\u76EE\u5F55] ${execCwd}${worktreeBranch ? `\uFF08\u9694\u79BB\u5206\u652F\uFF1A${worktreeBranch}\uFF09` : ""}`,
        `[\u603B\u76EE\u6807] ${run.goal}`,
        workerChatSnippet ? `[\u6765\u6E90\u5BF9\u8BDD\u80CC\u666F\u6458\u8981]
${workerChatSnippet}` : "",
        `[\u5F53\u524D\u5B50\u4EFB\u52A1] ${runningTask.title}`,
        `[\u6267\u884C\u8981\u6C42]
${runningTask.description}`,
        upstreamContext ? `[\u4E0A\u6E38\u4F9D\u8D56\u4EA4\u4ED8\u4EA7\u7269]
${upstreamContext}` : "",
        runningTask.reworkFeedback ? `[\u4E0A\u8F6E\u9A8C\u6536/\u5BA1\u6279\u672A\u901A\u8FC7\uFF0C\u8BF7\u91CD\u70B9\u4FEE\u590D\u4EE5\u4E0B\u95EE\u9898]
${runningTask.reworkFeedback}` : "",
        "",
        "\u8BF7\u76F4\u63A5\u4E13\u6CE8\u4E8E\u5B8C\u6210\u8BE5\u5B50\u4EFB\u52A1\uFF0C\u6700\u540E\u7ED9\u51FA\u6E05\u6670\u3001\u53EF\u6838\u9A8C\u7684\u6267\u884C\u7ED3\u679C\u6458\u8981\u3002"
      ].filter(Boolean).join("\n");
      const agentOptions = workerBot.provider && workerBot.model ? {
        provider: workerBot.provider,
        model: workerBot.model,
        ...workerBot.reasoningEffort ? { reasoningEffort: workerBot.reasoningEffort } : {}
      } : void 0;
      const activation = await subagents.startActivation({
        provider: "spawn",
        label: `${workerBot.name}: ${runningTask.title.slice(0, 40)}`,
        name: safeName,
        cwd: execCwd,
        prompt: [{ type: "text", text: workerPrompt }],
        parent: masterAgent,
        signal: taskAbort.signal,
        delivery: "caller",
        ...agentOptions ? { agentOptions } : {}
      });
      const childSessionId = String(activation.childId);
      const latestBeforeChild = this.store.getTask(taskId);
      if (latestBeforeChild && latestBeforeChild.status === "RUNNING") {
        this.store.updateTaskCas(latestBeforeChild.id, latestBeforeChild.revision, {
          childSessionId
        });
      }
      progressTimer = setInterval(() => {
        try {
          const sess = sessions?.get?.(childSessionId);
          if (sess && typeof sess.snapshotEvents === "function") {
            const prog = extractLiveProgress(sess.snapshotEvents(), 0);
            this.store.setTaskLiveProgress(taskId, {
              output: prog.text || void 0,
              activity: prog.activity,
              steps: prog.steps
            });
          }
        } catch {
        }
      }, 400);
      if (typeof progressTimer.unref === "function") progressTimer.unref();
      const subResult = await activation.result;
      clearInterval(progressTimer);
      progressTimer = void 0;
      try {
        const childSess = sessions?.get?.(childSessionId);
        if (childSess && typeof childSess.snapshotEvents === "function") {
          const usage = extractTokenUsage(childSess.snapshotEvents(), 0);
          if (usage.totalTokens > 0) {
            this.store.addRunTokens(run.id, usage);
            const tNow = this.store.getTask(taskId);
            if (tNow && tNow.status === "RUNNING") {
              this.store.updateTaskCas(tNow.id, tNow.revision, { tokenUsage: usage });
            }
          }
        }
      } catch {
      }
      let summary = blocksToText(subResult.output) || subResult.diagnostic || "\u4EFB\u52A1\u5DF2\u6267\u884C\u5B8C\u6210\uFF08\u65E0\u6587\u672C\u8F93\u51FA\uFF09";
      if (worktreePath) {
        const wtDiff = summarizeWorktreeChanges(worktreePath);
        if (wtDiff) summary += `

[Worktree \u53D8\u66F4]
${wtDiff}`;
      }
      const afterChild = this.store.getTask(taskId);
      if (!afterChild || afterChild.status === "CANCELLED" || taskAbort.signal.aborted) return;
      if (afterChild.status !== "RUNNING") return;
      if (isUpstreamFilterBlocked(summary)) {
        throw new Error("\u4E0A\u6E38\u6A21\u578B\u62E6\u622A\u4E86\u672C\u6B21\u5B50\u4EFB\u52A1\u8BF7\u6C42\uFF08blocked by filters\uFF09");
      }
      if (subResult.stopReason && subResult.stopReason !== "completed" && subResult.stopReason !== "end_turn") {
        throw new Error(subResult.diagnostic || `\u5B50\u4EFB\u52A1\u4EE5\u72B6\u6001 ${subResult.stopReason} \u7ED3\u675F`);
      }
      const needsVerify = Boolean(
        afterChild.verifyCommand || (run.autoVerify || afterChild.requiresReview) && workerBot.id !== REVIEWER_BOT_ID
      );
      if (needsVerify) {
        const verifyingTask = this.store.updateTaskCas(afterChild.id, afterChild.revision, {
          status: "VERIFYING",
          liveOutput: void 0,
          resultSummary: summary.slice(0, 4e3)
        });
        let verifyPassed = true;
        let verifyFailureMsg = "";
        if (verifyingTask.verifyCommand) {
          const cmdRes = await runVerifyShellCommand(verifyingTask.verifyCommand, execCwd, taskAbort.signal);
          if (!cmdRes.ok) {
            verifyPassed = false;
            verifyFailureMsg = `\u9A8C\u8BC1\u547D\u4EE4\u5931\u8D25\uFF08${verifyingTask.verifyCommand}\uFF09\uFF1A
${cmdRes.output.slice(0, 1200)}`;
          }
        }
        if (verifyPassed && (run.autoVerify || verifyingTask.requiresReview) && workerBot.id !== REVIEWER_BOT_ID) {
          const reviewerBot = this.store.getBot(REVIEWER_BOT_ID);
          if (reviewerBot && reviewerBot.enabled) {
            try {
              this.taskSeq += 1;
              const reviewActivation = await subagents.startActivation({
                provider: "spawn",
                label: `\u9A8C\u6536\u5BA1\u67E5: ${verifyingTask.title.slice(0, 32)}`,
                name: sanitizeSubagentName(REVIEWER_BOT_ID, verifyingTask.attempt, this.taskSeq),
                cwd: execCwd,
                prompt: [
                  {
                    type: "text",
                    text: [
                      `\u4F60\u662F\u300C${reviewerBot.name}\u300D\uFF0C\u8BF7\u5BF9\u4EFB\u52A1\u300C${verifyingTask.title}\u300D\u7684\u4EA4\u4ED8\u6210\u679C\u505A\u8D28\u91CF\u9A8C\u6536\u3002`,
                      `\u6267\u884C\u8981\u6C42\uFF1A${verifyingTask.description}`,
                      `\u4EFB\u52A1 Bot \u8F93\u51FA\u6458\u8981\uFF1A
${summary.slice(0, 2e3)}`,
                      "",
                      '\u8BF7\u7B2C\u4E00\u884C\u4E25\u683C\u4EE5 "VERDICT: PASS" \u6216 "VERDICT: FAIL: <\u5177\u4F53\u539F\u56E0>" \u5F00\u5934\u3002'
                    ].join("\n")
                  }
                ],
                parent: masterAgent,
                signal: taskAbort.signal,
                delivery: "caller",
                ...reviewerBot.provider && reviewerBot.model ? {
                  agentOptions: {
                    provider: reviewerBot.provider,
                    model: reviewerBot.model,
                    ...reviewerBot.reasoningEffort ? { reasoningEffort: reviewerBot.reasoningEffort } : {}
                  }
                } : {}
              });
              const revRes = await reviewActivation.result;
              const revText = blocksToText(revRes.output);
              if (/^VERDICT:\s*FAIL/i.test(revText.trim())) {
                verifyPassed = false;
                verifyFailureMsg = revText.trim();
              }
            } catch {
            }
          }
        }
        const latestAfterVerify = this.store.getTask(taskId);
        if (!latestAfterVerify || latestAfterVerify.status !== "VERIFYING") return;
        if (!verifyPassed) {
          this.store.recordEvent({
            runId: run.id,
            taskId: latestAfterVerify.id,
            actorBotId: REVIEWER_BOT_ID,
            actorBotName: this.store.getBot(REVIEWER_BOT_ID)?.name ?? "\u9A8C\u6536\u95E8\u7981",
            actorRole: "worker",
            targetBotId: workerBot.id,
            targetBotName: workerBot.name,
            type: "TASK_VERIFY_FAILED",
            message: `\u300C${latestAfterVerify.title}\u300D\u672A\u901A\u8FC7\u8D28\u91CF\u9A8C\u6536\u95E8\u7981\uFF1A${verifyFailureMsg.slice(0, 180)}`
          });
          if (latestAfterVerify.reworkCount < latestAfterVerify.maxRework) {
            this.store.updateTaskCas(latestAfterVerify.id, latestAfterVerify.revision, {
              status: "QUEUED",
              assignedToBotId: null,
              reworkCount: latestAfterVerify.reworkCount + 1,
              reworkFeedback: verifyFailureMsg,
              dispatchReason: `\u9A8C\u6536\u672A\u901A\u8FC7\uFF0C\u89E6\u53D1\u7B2C ${latestAfterVerify.reworkCount + 1} \u6B21\u81EA\u52A8\u8FD4\u5DE5`
            });
            this.store.recordEvent({
              runId: run.id,
              taskId: latestAfterVerify.id,
              actorBotId: DISPATCHER_BOT_ID,
              actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? "\u5206\u914D Bot",
              actorRole: "dispatcher",
              type: "TASK_REWORK",
              message: `\u300C${latestAfterVerify.title}\u300D\u8FDB\u5165\u7B2C ${latestAfterVerify.reworkCount + 1} \u6B21\u81EA\u52A8\u8FD4\u5DE5\u961F\u5217`
            });
            return;
          }
          throw new Error(`\u8D28\u91CF\u9A8C\u6536\u672A\u901A\u8FC7\uFF08\u5DF2\u8FBE\u6700\u5927\u8FD4\u5DE5\u6B21\u6570 ${latestAfterVerify.maxRework}\uFF09\uFF1A${verifyFailureMsg}`);
        }
      }
      const finalTarget = this.store.getTask(taskId);
      if (!finalTarget || finalTarget.status !== "RUNNING" && finalTarget.status !== "VERIFYING") return;
      if (finalTarget.requiresApproval) {
        this.store.updateTaskCas(finalTarget.id, finalTarget.revision, {
          status: "WAIT_APPROVAL",
          liveOutput: void 0,
          resultSummary: summary.slice(0, 4e3)
        });
        this.store.recordEvent({
          runId: run.id,
          taskId: finalTarget.id,
          actorBotId: workerBot.id,
          actorBotName: workerBot.name,
          actorRole: workerBot.role,
          targetBotId: MASTER_BOT_ID,
          targetBotName: "\u4EBA\u5DE5\u5BA1\u6279",
          type: "TASK_WAIT_APPROVAL",
          message: `\u300C${finalTarget.title}\u300D\u5DF2\u5B8C\u6210\u6267\u884C\u4E0E\u6821\u9A8C\uFF0C\u7B49\u5F85\u4EBA\u5DE5\u5BA1\u6279\u786E\u8BA4\uFF08\u6279\u51C6\u540E\u89E3\u9501\u4E0B\u6E38\uFF09`
        });
        return;
      }
      this.store.updateTaskCas(finalTarget.id, finalTarget.revision, {
        status: "SUCCEEDED",
        liveOutput: void 0,
        resultSummary: summary.slice(0, 4e3),
        finishedAt: Date.now()
      });
      this.store.bumpBotStat(workerBot.id, "succeeded");
      this.store.recordEvent({
        runId: run.id,
        taskId: finalTarget.id,
        actorBotId: workerBot.id,
        actorBotName: workerBot.name,
        actorRole: workerBot.role,
        targetBotId: MASTER_BOT_ID,
        targetBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
        type: "TASK_SUCCEEDED",
        message: `\u300C${workerBot.name}\u300D\u5B8C\u6210\u4EFB\u52A1\u300C${finalTarget.title}\u300D\u5E76\u901A\u8FC7\u9A8C\u6536\uFF0C\u5DF2\u89E3\u9501\u4E0B\u6E38\u4F9D\u8D56`
      });
    } catch (error) {
      const latest = this.store.getTask(taskId);
      if (latest && (latest.status === "RUNNING" || latest.status === "VERIFYING")) {
        const msg = error instanceof Error ? error.message : String(error);
        const nextFailedIds = Array.from(/* @__PURE__ */ new Set([...latest.failedBotIds ?? [], workerBot.id]));
        this.store.bumpBotStat(workerBot.id, "failed");
        if (!taskAbort.signal.aborted && latest.attempt < latest.maxAttempts && !msg.includes("\u6700\u5927\u8FD4\u5DE5\u6B21\u6570")) {
          this.store.updateTaskCas(latest.id, latest.revision, {
            status: "QUEUED",
            assignedToBotId: null,
            liveOutput: void 0,
            failedBotIds: nextFailedIds,
            reworkFeedback: `\u524D\u6B21\u5728\u300C${workerBot.name}\u300D\u6267\u884C\u5931\u8D25\uFF1A${msg.slice(0, 400)}`,
            dispatchReason: `\u5931\u8D25\u81EA\u52A8\u6545\u969C\u8F6C\u79FB\uFF1A\u907F\u5F00\u300C${workerBot.name}\u300D\u91CD\u65B0\u6D3E\u5355`
          });
          this.store.recordEvent({
            runId: run.id,
            taskId: latest.id,
            actorBotId: DISPATCHER_BOT_ID,
            actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? "\u5206\u914D Bot",
            actorRole: "dispatcher",
            type: "TASK_FAILED",
            message: `\u300C${workerBot.name}\u300D\u6267\u884C\u5931\u8D25\uFF0C\u5206\u914D Bot \u5C06\u81EA\u52A8\u6539\u6D3E\u91CD\u8DD1\uFF1A${msg.slice(0, 140)}`
          });
        } else {
          this.store.updateTaskCas(latest.id, latest.revision, {
            status: "FAILED",
            liveOutput: void 0,
            failedBotIds: nextFailedIds,
            error: msg.slice(0, 1e3),
            finishedAt: Date.now()
          });
          this.store.recordEvent({
            runId: run.id,
            taskId: latest.id,
            actorBotId: workerBot.id,
            actorBotName: workerBot.name,
            actorRole: workerBot.role,
            targetBotId: DISPATCHER_BOT_ID,
            targetBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? "\u5206\u914D Bot",
            type: "TASK_FAILED",
            message: `\u300C${workerBot.name}\u300D\u6267\u884C\u300C${latest.title}\u300D\u5931\u8D25\uFF1A${msg.slice(0, 160)}`
          });
        }
      }
    } finally {
      if (progressTimer) clearInterval(progressTimer);
      ctrl.taskAborts.delete(taskId);
      await this.scheduleReadyTasks(run.id);
    }
  }
  async approveTask(taskId) {
    const task = this.store.getTask(taskId);
    if (!task) throw new Error(`\u672A\u627E\u5230\u4EFB\u52A1: ${taskId}`);
    if (task.status !== "WAIT_APPROVAL") {
      throw new Error("\u4EC5\u5904\u4E8E WAIT_APPROVAL \u72B6\u6001\u7684\u4EFB\u52A1\u53EF\u5BA1\u6279");
    }
    const updated = this.store.updateTaskCas(task.id, task.revision, {
      status: "SUCCEEDED",
      finishedAt: Date.now()
    });
    if (task.assignedToBotId) this.store.bumpBotStat(task.assignedToBotId, "succeeded");
    this.store.recordEvent({
      runId: task.runId,
      taskId: updated.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: "\u4EBA\u5DE5\u5BA1\u6279",
      actorRole: "system",
      type: "TASK_APPROVED",
      message: `\u4EBA\u5DE5\u5DF2\u6279\u51C6\u300C${updated.title}\u300D\uFF0C\u4EFB\u52A1\u6B63\u5F0F\u9A8C\u6536\u901A\u8FC7`
    });
    if (!this.activeRuns.has(task.runId)) {
      this.activeRuns.set(task.runId, { masterAbort: new AbortController(), taskAborts: /* @__PURE__ */ new Map() });
    }
    await this.scheduleReadyTasks(task.runId);
    return this.store.getTask(updated.id) ?? updated;
  }
  async rejectTask(taskId, feedback) {
    const task = this.store.getTask(taskId);
    if (!task) throw new Error(`\u672A\u627E\u5230\u4EFB\u52A1: ${taskId}`);
    if (task.status !== "WAIT_APPROVAL") {
      throw new Error("\u4EC5\u5904\u4E8E WAIT_APPROVAL \u72B6\u6001\u7684\u4EFB\u52A1\u53EF\u9A73\u56DE");
    }
    const reason = feedback?.trim() || "\u4EBA\u5DE5\u5BA1\u6279\u9A73\u56DE\uFF0C\u8BF7\u91CD\u65B0\u68C0\u67E5\u5E76\u5B8C\u5584\u4EA4\u4ED8\u4EA7\u7269";
    const updated = this.store.updateTaskCas(task.id, task.revision, {
      status: "QUEUED",
      assignedToBotId: null,
      reworkCount: task.reworkCount + 1,
      reworkFeedback: reason,
      dispatchReason: `\u4EBA\u5DE5\u5BA1\u6279\u9A73\u56DE\u8FD4\u5DE5\uFF1A${reason.slice(0, 80)}`
    });
    this.store.recordEvent({
      runId: task.runId,
      taskId: updated.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: "\u4EBA\u5DE5\u5BA1\u6279",
      actorRole: "system",
      type: "TASK_REJECTED",
      message: `\u4EBA\u5DE5\u9A73\u56DE\u300C${updated.title}\u300D\u8FDB\u5165\u8FD4\u5DE5\uFF1A${reason}`
    });
    if (!this.activeRuns.has(task.runId)) {
      this.activeRuns.set(task.runId, { masterAbort: new AbortController(), taskAborts: /* @__PURE__ */ new Map() });
    }
    await this.scheduleReadyTasks(task.runId);
    return this.store.getTask(updated.id) ?? updated;
  }
  mergeWorktree(taskId) {
    const task = this.store.getTask(taskId);
    if (!task) throw new Error(`\u672A\u627E\u5230\u4EFB\u52A1: ${taskId}`);
    if (!task.worktreePath || !task.worktreeBranch) {
      throw new Error("\u8BE5\u4EFB\u52A1\u672A\u542F\u7528 Git Worktree \u9694\u79BB\u5206\u652F");
    }
    const run = this.store.getRun(task.runId);
    if (!run) throw new Error("\u672A\u627E\u5230\u6240\u5C5E Run");
    const res = mergeTaskWorktree(run.cwd, task.worktreePath, task.worktreeBranch, task.title);
    if (!res.ok) {
      throw new Error(res.message);
    }
    const updated = this.store.updateTaskCas(task.id, task.revision, {
      worktreeMerged: true
    });
    this.store.recordEvent({
      runId: run.id,
      taskId: task.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
      actorRole: "master",
      type: "WORKTREE_MERGED",
      message: res.message
    });
    return { ok: true, message: res.message, task: updated };
  }
  cleanupWorktree(taskId) {
    const task = this.store.getTask(taskId);
    if (!task) throw new Error(`\u672A\u627E\u5230\u4EFB\u52A1: ${taskId}`);
    if (!task.worktreePath) {
      throw new Error("\u8BE5\u4EFB\u52A1\u6CA1\u6709\u9700\u8981\u6E05\u7406\u7684 Worktree \u76EE\u5F55");
    }
    const run = this.store.getRun(task.runId);
    if (!run) throw new Error("\u672A\u627E\u5230\u6240\u5C5E Run");
    const res = cleanupTaskWorktree(run.cwd, task.worktreePath, task.worktreeBranch);
    if (!res.ok) throw new Error(res.message);
    const updated = this.store.updateTaskCas(task.id, task.revision, {
      worktreeCleaned: true
    });
    this.store.recordEvent({
      runId: run.id,
      taskId: task.id,
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
      actorRole: "master",
      type: "WORKTREE_CLEANED",
      message: res.message
    });
    return { ok: true, message: res.message, task: updated };
  }
  async checkRunCompletion(runId) {
    const run = this.store.getRun(runId);
    if (!run || run.status === "cancelled" || run.status === "completed" || run.status === "failed") return;
    const tasks = this.store.listTasksForRun(runId);
    if (tasks.length === 0) return;
    const pending = tasks.some(
      (t) => t.status === "CREATED" || t.status === "BLOCKED" || t.status === "QUEUED" || t.status === "DISPATCHED" || t.status === "RUNNING" || t.status === "VERIFYING" || t.status === "WAIT_APPROVAL"
    );
    if (pending) return;
    const failedTasks = tasks.filter((t) => t.status === "FAILED");
    this.store.updateRun(runId, { status: "aggregating" });
    try {
      const masterAgent = await this.resolveLiveMasterAgent(run);
      const { sessions } = this.getDshServices();
      const startOffset = typeof masterAgent.session?.snapshotEvents === "function" ? masterAgent.session.snapshotEvents().length : 0;
      const digest = tasks.map((t, idx) => {
        const botName = t.assignedToBotId ? this.store.getBot(t.assignedToBotId)?.name ?? t.assignedToBotId : "\u672A\u5206\u914D";
        return `${idx + 1}. [${t.status}] ${t.title}\uFF08\u6267\u884C Bot: ${botName}\uFF0C\u8FD4\u5DE5 ${t.reworkCount} \u6B21\uFF09
\u7ED3\u679C/\u9519\u8BEF: ${t.resultSummary || t.error || "\u65E0"}`;
      }).join("\n\n");
      const summaryPrompt = [
        "\u6240\u6709\u4E0B\u5C5E\u4EFB\u52A1 Bot \u5DF2\u5B8C\u6210\u6C47\u62A5\u3002\u8BF7\u4F60\u4F5C\u4E3A\u603B Bot \u5BF9\u672C\u6B21\u603B\u76EE\u6807\u505A\u6700\u7EC8\u9A8C\u6536\u4E0E\u6C47\u603B\uFF1A",
        `\u603B\u76EE\u6807\uFF1A${run.goal}`,
        "",
        "\u5404\u4EFB\u52A1\u6267\u884C\u7ED3\u679C\uFF1A",
        digest,
        "",
        "\u8BF7\u8F93\u51FA\u7B80\u660E\u6E05\u6670\u7684\u6700\u7EC8\u4EA4\u4ED8\u603B\u7ED3\uFF08\u5217\u51FA\u5DF2\u5B8C\u6210\u6210\u679C\u3001\u672A\u5B8C\u6210\u98CE\u9669\u9879\u53CA\u4E0B\u4E00\u6B65\u5EFA\u8BAE\uFF09\u3002"
      ].join("\n");
      this.store.updateRun(runId, { liveActivity: "\u603B Bot \u6B63\u5728\u9A8C\u6536\u5404\u4EFB\u52A1\u4EA7\u7269\u5E76\u751F\u6210\u6700\u7EC8\u6C47\u62A5..." });
      masterAgent.followup(makeUserMessage(summaryPrompt));
      await sessions?.flush?.(masterAgent.session).catch(() => false);
      const aggPoll = setInterval(() => {
        try {
          if (typeof masterAgent.session?.snapshotEvents === "function") {
            const prog = extractLiveProgress(masterAgent.session.snapshotEvents(), startOffset);
            this.store.updateRun(runId, { liveActivity: `\u6C47\u603B\u4E2D \xB7 ${prog.activity}` });
          }
        } catch {
        }
      }, 450);
      if (typeof aggPoll.unref === "function") aggPoll.unref();
      try {
        await masterAgent.whenIdle();
      } finally {
        clearInterval(aggPoll);
      }
      const events = typeof masterAgent.session?.snapshotEvents === "function" ? masterAgent.session.snapshotEvents() : [];
      const sumUsage = extractTokenUsage(events, startOffset);
      if (sumUsage.totalTokens > 0) this.store.addRunTokens(runId, sumUsage);
      const finalReport = blocksToText(extractFinalAssistantBlocks(events)) || digest;
      const finalStatus = failedTasks.length === tasks.length ? "failed" : "completed";
      this.store.updateRun(runId, {
        status: finalStatus,
        liveActivity: void 0,
        finalReport,
        finishedAt: Date.now()
      });
      if (finalStatus === "completed") {
        const memory = this.store.getProjectMemory(run.cwd);
        const succeededTitles = tasks.filter((t) => t.status === "SUCCEEDED").map((t) => t.title).join("\u3001");
        const milestone = `[${(/* @__PURE__ */ new Date()).toISOString().slice(0, 16).replace("T", " ")}] ${run.goal.slice(0, 60)}\uFF08\u5B8C\u6210\uFF1A${succeededTitles}\uFF09`;
        this.store.upsertProjectMemory(run.cwd, {
          completedMilestones: [...memory.completedMilestones, milestone],
          openIssues: failedTasks.map((f) => `${f.title}: ${f.error || "\u5931\u8D25"}`).slice(0, 10)
        });
      }
      this.store.recordEvent({
        runId,
        actorBotId: MASTER_BOT_ID,
        actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
        actorRole: "master",
        type: finalStatus === "completed" ? "RUN_COMPLETED" : "RUN_FAILED",
        message: finalStatus === "completed" ? `\u603B Bot \u5B8C\u6210\u6C47\u603B\u9A8C\u6536\u5E76\u66F4\u65B0\u9879\u76EE\u957F\u671F\u8BB0\u5FC6\uFF08\u6210\u529F ${tasks.length - failedTasks.length}/${tasks.length}\uFF09` : `\u672C\u6B21\u8FD0\u884C\u5168\u90E8\u5B50\u4EFB\u52A1\u5931\u8D25\uFF08${failedTasks.length}/${tasks.length}\uFF09`
      });
      if (run.sourceChatBotId) {
        const icon = finalStatus === "completed" ? "\u2705" : "\u274C";
        this.store.appendChatMessage(run.sourceChatBotId, {
          sender: "bot",
          dispatchedRunId: run.id,
          text: [
            `${icon} **\u56E2\u961F\u4EFB\u52A1\u5DF2\u5B8C\u6210\u9A8C\u6536**\uFF08Run: \`${run.id}\`\uFF0C\u6210\u529F ${tasks.length - failedTasks.length}/${tasks.length}\uFF09`,
            "",
            finalReport
          ].join("\n")
        });
      }
      if (run.sourceChatBotId) {
        const header = finalStatus === "completed" ? `\u{1F4CB} **\u56E2\u961F\u4EFB\u52A1\u5DF2\u5B8C\u6210\u9A8C\u6536**\uFF08Run: \`${run.id}\` \xB7 \u6210\u529F ${tasks.length - failedTasks.length}/${tasks.length}\uFF09` : `\u26A0\uFE0F **\u56E2\u961F\u4EFB\u52A1\u6267\u884C\u672A\u5168\u90E8\u6210\u529F**\uFF08Run: \`${run.id}\` \xB7 \u5931\u8D25 ${failedTasks.length}/${tasks.length}\uFF09`;
        this.store.appendChatMessage(run.sourceChatBotId, {
          sender: "bot",
          dispatchedRunId: run.id,
          text: `${header}

${finalReport.slice(0, 2800)}`
        });
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      this.store.updateRun(runId, {
        status: failedTasks.length > 0 ? "failed" : "completed",
        finalReport: tasks.map((t) => `- [${t.status}] ${t.title}: ${t.resultSummary || t.error || ""}`).join("\n"),
        error: msg,
        finishedAt: Date.now()
      });
    } finally {
      this.activeRuns.delete(runId);
    }
  }
  failRun(runId, message) {
    const run = this.store.getRun(runId);
    if (!run || run.status === "completed" || run.status === "cancelled") return;
    this.store.updateRun(runId, {
      status: "failed",
      error: message,
      finishedAt: Date.now()
    });
    this.store.recordEvent({
      runId,
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
      actorRole: "master",
      type: "RUN_FAILED",
      message: `\u603B Bot \u6267\u884C\u5F02\u5E38\uFF1A${message}`
    });
    this.activeRuns.delete(runId);
  }
  async retryTask(taskId) {
    const task = this.store.getTask(taskId);
    if (!task) throw new Error(`\u672A\u627E\u5230\u4EFB\u52A1: ${taskId}`);
    const run = this.store.getRun(task.runId);
    if (!run) throw new Error(`\u672A\u627E\u5230\u6240\u5C5E Run: ${task.runId}`);
    const updated = this.store.updateTaskCas(task.id, task.revision, {
      status: "QUEUED",
      assignedToBotId: null,
      liveOutput: void 0,
      failedBotIds: [],
      attempt: 0,
      reworkCount: 0,
      error: void 0,
      finishedAt: void 0,
      dispatchReason: "\u4EBA\u5DE5\u89E6\u53D1\u91CD\u8BD5\uFF0C\u7B49\u5F85\u5206\u914D Bot \u91CD\u65B0\u6D3E\u5355"
    });
    if (!this.activeRuns.has(run.id)) {
      this.activeRuns.set(run.id, {
        masterAbort: new AbortController(),
        taskAborts: /* @__PURE__ */ new Map()
      });
    }
    this.store.updateRun(run.id, { status: "running", finishedAt: void 0, error: void 0 });
    await this.scheduleReadyTasks(run.id);
    return this.store.getTask(updated.id) ?? updated;
  }
  async reassignTask(taskId, targetBotId) {
    const task = this.store.getTask(taskId);
    if (!task) throw new Error(`\u672A\u627E\u5230\u4EFB\u52A1: ${taskId}`);
    const targetBot = this.store.getBot(targetBotId);
    if (!targetBot || targetBot.role !== "worker" || !targetBot.enabled) {
      throw new Error("\u76EE\u6807 Bot \u4E0D\u5B58\u5728\u3001\u672A\u542F\u7528\u6216\u4E0D\u662F\u4EFB\u52A1 Bot");
    }
    const run = this.store.getRun(task.runId);
    if (!run) throw new Error(`\u672A\u627E\u5230\u6240\u5C5E Run: ${task.runId}`);
    let ctrl = this.activeRuns.get(run.id);
    if (!ctrl) {
      ctrl = { masterAbort: new AbortController(), taskAborts: /* @__PURE__ */ new Map() };
      this.activeRuns.set(run.id, ctrl);
    }
    ctrl.taskAborts.get(task.id)?.abort();
    const latest = this.store.getTask(task.id) ?? task;
    const dispatched = this.store.updateTaskCas(latest.id, latest.revision, {
      status: "DISPATCHED",
      assignedByBotId: DISPATCHER_BOT_ID,
      assignedToBotId: targetBot.id,
      liveOutput: void 0,
      attempt: latest.attempt + 1,
      error: void 0,
      finishedAt: void 0,
      dispatchReason: `\u4EBA\u5DE5\u6539\u6D3E\uFF1A\u7531\u300C${targetBot.name}\u300D\u63A5\u624B\u6267\u884C`
    });
    this.store.updateRun(run.id, { status: "running", finishedAt: void 0, error: void 0 });
    this.store.bumpBotStat(targetBot.id, "assigned");
    this.store.recordEvent({
      runId: run.id,
      taskId: dispatched.id,
      actorBotId: DISPATCHER_BOT_ID,
      actorBotName: this.store.getBot(DISPATCHER_BOT_ID)?.name ?? "\u5206\u914D Bot",
      actorRole: "dispatcher",
      targetBotId: targetBot.id,
      targetBotName: targetBot.name,
      type: "TASK_REASSIGNED",
      message: `\u4EFB\u52A1\u300C${dispatched.title}\u300D\u5DF2\u6539\u6D3E\u7ED9\u300C${targetBot.name}\u300D`
    });
    void this.executeTask(dispatched.id, targetBot);
    return dispatched;
  }
  buildMasterDispatchProtocol(cwd) {
    const workerRoster = this.store.listBots().filter((b) => b.role === "worker" && b.enabled).map((b) => `- ${b.name} (id=${b.id}, \u80FD\u529B=[${b.capabilities.join(", ")}], \u5E76\u53D1=${b.maxConcurrency}): ${b.description}`).join("\n");
    return [
      "[\u603B Bot \xB7 Commander \u6307\u6325\u5B98\u94C1\u5F8B\uFF08\u5FC5\u987B\u4E25\u683C\u9075\u5B88\uFF09]",
      "1. \u804C\u8D23\u9694\u79BB\uFF08\u7981\u6B62\u8D8A\u6743\u5199\u4EE3\u7801\uFF09\uFF1A\u4F60\u662F\u56E2\u961F\u603B\u6307\u6325\u4E0E\u89C4\u5212\u8005\uFF0C\u4E0D\u662F\u4E00\u7EBF\u5F00\u53D1\u3002\u53EA\u5141\u8BB8\u4F7F\u7528\u53EA\u8BFB\u65B9\u5F0F\u67E5\u770B\u4ED3\u5E93\u3001\u5206\u6790\u67B6\u6784\u3001\u56DE\u7B54\u95EE\u9898\u3002\u4E25\u7981\u5728\u5BF9\u8BDD\u4E2D\u4EB2\u81EA\u8C03\u7528\u7F16\u8F91/\u5199\u5165/\u547D\u4EE4\u884C\u5DE5\u5177\u53BB\u4FEE\u6539\u4E1A\u52A1\u4EE3\u7801\u6216\u66FF\u4EFB\u52A1 Bot \u6267\u884C\u5F00\u53D1\uFF01",
      "2. \u4F55\u65F6\u76F4\u63A5\u56DE\u590D\uFF1A\u5F53\u7528\u6237\u5728\u63D0\u95EE\u3001\u8C03\u7814\u3001\u4EE3\u7801\u5BA1\u8BA1\u6216\u63A2\u8BA8\u65B9\u6848\u65F6\uFF0C\u53EA\u505A\u53EA\u8BFB\u5206\u6790\u5E76\u7ED9\u51FA\u7ED3\u8BBA\uFF0C\u4E0D\u8981\u8F93\u51FA\u6D3E\u5355\u6307\u4EE4\u5757\u3002",
      "3. \u4F55\u65F6\u5FC5\u987B\u6D3E\u5175\uFF08\u771F\u6D3E\u5355\u534F\u8BAE\uFF09\uFF1A\u53EA\u8981\u7528\u6237\u4E0B\u8FBE\u4E86\u4EFB\u4F55\u5B9E\u65BD/\u6267\u884C/\u4FEE\u6539/\u4FEE\u590D/\u91CD\u6784/\u4F18\u5316/\u5F00\u53D1\u6307\u4EE4\uFF08\u4F8B\u5982\u300C\u6267\u884C\u9636\u6BB5\u4E8C\u300D\u300C\u5F00\u59CB\u4FEE\u590D\u300D\u300C\u5E2E\u6211\u6539\u6389\u300D\u300C\u628A\u8FD9\u4E9B\u843D\u5730\u300D\uFF09\uFF0C\u4F60\u7EDD\u5BF9\u4E0D\u80FD\u81EA\u5DF1\u52A8\u624B\u6539\u6587\u4EF6\uFF0C\u5FC5\u987B\u7ACB\u523B\u62C6\u89E3\u4E3A\u5B50\u4EFB\u52A1\u5E76\u5728\u56DE\u590D\u672B\u5C3E\u8F93\u51FA\u4EE5\u4E0B\u683C\u5F0F\u7684\u6D3E\u5355\u6307\u4EE4\u5757\uFF08\u5BBF\u4E3B\u4F1A\u62E6\u622A\u8BE5\u6307\u4EE4\u5757\u5E76\u771F\u6B63\u542F\u52A8\u5206\u914D Bot \u8C03\u5EA6\u56E2\u961F\u6267\u884C\uFF09\uFF1A",
      '[[DISPATCH_RUN:{"goal":"\u603B\u76EE\u6807","cwd":"\u76EE\u6807\u4ED3\u5E93\u7EDD\u5BF9\u8DEF\u5F84","isolateWorktree":false,"autoVerify":true,"tasks":[{"title":"\u5B50\u4EFB\u52A1\u6807\u9898","description":"\u5177\u4F53\u6539\u52A8\u6587\u4EF6\u3001\u6280\u672F\u7EC6\u8282\u4E0E\u9A8C\u6536\u6807\u51C6","requiredCapabilities":["code","python","implementation"],"dependsOn":[],"requiresReview":true}]}]]',
      "4. \u6D3E\u5355\u53C2\u6570\u8981\u6C42\uFF1A",
      `   - cwd \u586B\u5F53\u524D\u8BA8\u8BBA\u7684\u76EE\u6807\u9879\u76EE\u6839\u76EE\u5F55\uFF08\u5F53\u524D\u9ED8\u8BA4\u5DE5\u4F5C\u533A\uFF1A${cwd}\uFF1B\u82E5\u6B64\u524D\u5BF9\u8BDD\u5728\u5206\u6790\u5176\u4ED6\u76EE\u5F55\u5982 D:\\Development\\erp_zp\uFF0C\u52A1\u5FC5\u586B\u8BE5\u5B9E\u9645\u9879\u76EE\u8DEF\u5F84\uFF09\u3002`,
      "   - \u82E5\u76EE\u6807\u4ED3\u5E93\u5B58\u5728\u4ED6\u4EBA\u672A\u63D0\u4EA4\u534F\u540C\u6539\u52A8\uFF0CisolateWorktree \u8BBE\u4E3A false\uFF1B\u5426\u5219\u53EF\u8BBE\u4E3A true\u3002",
      "   - requiredCapabilities \u8BF7\u4ECE\u5F53\u524D\u53EF\u7528\u4EFB\u52A1 Bot \u80FD\u529B\u6807\u7B7E\u4E2D\u6311\u9009\uFF1A",
      workerRoster || "   - \uFF08\u6682\u65E0\u53EF\u7528\u4EFB\u52A1 Bot\uFF09"
    ].join("\n");
  }
  async chatWithBot(botId, messageText, cwdInput) {
    const text = messageText.trim();
    if (!text) throw new Error("\u6D88\u606F\u5185\u5BB9\u4E0D\u80FD\u4E3A\u7A7A");
    const bot = this.store.getBot(botId);
    if (!bot) throw new Error(`\u672A\u627E\u5230 Bot: ${botId}`);
    if (this.activeChats.has(bot.id)) {
      throw new Error(`\u300C${bot.name}\u300D\u6B63\u5728\u56DE\u590D\u4E0A\u4E00\u6761\u6D88\u606F\uFF0C\u8BF7\u7B49\u5F85\u5B8C\u6210\u6216\u70B9\u51FB\u300C\u505C\u6B62\u751F\u6210\u300D`);
    }
    const modelLabel = bot.provider && bot.model ? `${bot.provider}/${bot.model}${bot.reasoningEffort ? ` (${bot.reasoningEffort})` : ""}` : void 0;
    this.store.appendChatMessage(bot.id, {
      sender: "user",
      text
    });
    const chatCtrl = {
      abort: new AbortController(),
      startedAt: Date.now()
    };
    this.activeChats.set(bot.id, chatCtrl);
    this.liveChats.set(bot.id, { botId: bot.id, text: "", activity: "\u6B63\u5728\u8FDE\u63A5\u6A21\u578B\u601D\u8003...", steps: [], startedAt: chatCtrl.startedAt });
    try {
      const { sessionController, sessions } = this.getDshServices();
      const engine = await this.getEngineStatus();
      const cwd = cwdInput?.trim() || engine.defaultCwd;
      let sessionId = bot.chatSessionId;
      let isFirstTurn = false;
      if (!sessionId) {
        const created = await sessionController.create({ cwd });
        sessionId = String(created.sessionId);
        this.store.setBotChatSession(bot.id, sessionId);
        isFirstTurn = true;
      }
      let resolved = await sessionController.resolveAgent(sessionId);
      if (!resolved || "error" in resolved && resolved.error || !resolved.agent) {
        const created = await sessionController.create({ cwd });
        sessionId = String(created.sessionId);
        this.store.setBotChatSession(bot.id, sessionId);
        isFirstTurn = true;
        resolved = await sessionController.resolveAgent(sessionId);
        if (!resolved || !resolved.agent) {
          throw new Error(`\u65E0\u6CD5\u542F\u52A8 ${bot.name} \u7684\u5BF9\u8BDD\u4F1A\u8BDD`);
        }
      }
      const prevChatCwd = this.lastChatCwdByBot.get(bot.id);
      this.lastChatCwdByBot.set(bot.id, cwd);
      const turnText = !isFirstTurn && cwdInput?.trim() && prevChatCwd && normalizeFsPath(prevChatCwd) !== normalizeFsPath(cwd) ? `[\u5DE5\u4F5C\u76EE\u5F55\u5207\u6362\u63D0\u793A] \u7528\u6237\u5F53\u524D\u5728\u5DE5\u4F5C\u53F0\u9009\u62E9\u7684\u5DE5\u4F5C\u76EE\u5F55\u5DF2\u5207\u6362\u4E3A\uFF1A${cwd}

${text}` : text;
      chatCtrl.agent = resolved.agent;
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
        modelLabel
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const errReply = this.store.appendChatMessage(bot.id, {
        sender: "bot",
        text: `\u5BF9\u8BDD\u5931\u8D25\uFF1A${msg}`,
        error: msg,
        modelLabel
      });
      return { reply: errReply };
    } finally {
      this.activeChats.delete(bot.id);
      this.liveChats.delete(bot.id);
    }
  }
  abortBotChat(botId) {
    const ctrl = this.activeChats.get(botId);
    if (!ctrl) return false;
    ctrl.abort.abort();
    try {
      ctrl.agent?.abort?.();
      ctrl.agent?.cancel?.();
    } catch {
    }
    return true;
  }
  async runBotChatTurn(bot, agent, sessions, rawUserText, userText, sessionId, currentCwd, isFirstTurn, chatCtrl, modelLabel) {
    if (bot.provider && bot.model && typeof agent.model?.select === "function") {
      const selected = {
        provider: bot.provider,
        model: bot.model,
        ...bot.reasoningEffort ? { reasoningEffort: bot.reasoningEffort } : {}
      };
      const llm = this.ctx.get("llm");
      if (typeof llm?.resolveCallConfig === "function") {
        await llm.resolveCallConfig(selected);
      }
      agent.model.select(selected);
    }
    const baseOffset = typeof agent.session?.snapshotEvents === "function" ? agent.session.snapshotEvents().length : 0;
    let promptText = userText;
    if (isFirstTurn) {
      const dispatchHint = bot.role === "master" ? '\n\u5F53\u7528\u6237\u660E\u786E\u8981\u6C42\u4F60\u201C\u53BB\u6267\u884C/\u6D3E\u7ED9\u56E2\u961F\u505A/\u62C6\u89E3\u5E76\u5F00\u59CB\u5E72\u6D3B\u201D\u65F6\uFF0C\u53EF\u5728\u56DE\u590D\u672B\u5C3E\u9644\u5E26\u4E00\u884C [[DISPATCH_RUN:{"goal":"...","cwd":"...","tasks":[{"title":"...","description":"...","requiredCapabilities":["code"]}]}]]\uFF0C\u7CFB\u7EDF\u4F1A\u81EA\u52A8\u542F\u52A8\u771F\u5B9E\u56E2\u961F\u8C03\u5EA6\u3002' : "";
      const rosterSummary = bot.role === "master" ? "\n\u5F53\u524D\u4F60\u7BA1\u8F96\u7684\u4E0B\u5C5E Bot\uFF1A" + this.store.listBots().filter((b) => b.id !== bot.id).map((b) => `${b.name}(${b.role}, \u80FD\u529B: ${b.capabilities.join(",")})`).join("\uFF1B") + dispatchHint : `
\u4F60\u7684\u76F4\u5C5E\u4E0A\u7EA7\u662F\uFF1A${this.store.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot"}\u3002`;
      const masterProtocol = bot.role === "master" ? this.buildMasterDispatchProtocol(currentCwd) : "";
      if (bot.role === "master") this.masterProtocolInjectedSessions.add(sessionId);
      promptText = [
        `[\u7CFB\u7EDF\u8EAB\u4EFD] \u4F60\u662F\u300C${bot.name}\u300D\uFF08\u89D2\u8272\uFF1A${bot.role}\uFF09\u3002`,
        bot.description ? `[\u804C\u8D23] ${bot.description}` : "",
        bot.systemPrompt ? `[\u89C4\u8303] ${bot.systemPrompt}` : "",
        rosterSummary,
        masterProtocol ? `
${masterProtocol}` : "",
        "",
        `\u7528\u6237\u6D88\u606F\uFF1A${userText}`
      ].filter(Boolean).join("\n");
    } else if (bot.role === "master") {
      const prefixes = [];
      if (!this.masterProtocolInjectedSessions.has(sessionId)) {
        this.masterProtocolInjectedSessions.add(sessionId);
        prefixes.push(this.buildMasterDispatchProtocol(currentCwd));
      }
      if (looksLikeExecutionIntent(rawUserText)) {
        prefixes.push(
          "[Commander \u8C03\u5EA6\u786C\u7EA6\u675F] \u7528\u6237\u6B63\u5728\u4E0B\u8FBE\u6267\u884C/\u4FEE\u6539\u6307\u4EE4\u3002\u4E25\u7981\u4F60\u5728\u672C\u5BF9\u8BDD\u91CC\u76F4\u63A5\u8C03\u7528\u5199\u6587\u4EF6\u6216\u6539\u4EE3\u7801\u5DE5\u5177\u81EA\u5DF1\u5B8C\u6210\u5F00\u53D1\uFF01\u8BF7\u53EA\u8F93\u51FA\u7B80\u77ED\u62C6\u89E3\u8BF4\u660E\uFF0C\u5E76\u5728\u672B\u5C3E\u4E25\u683C\u9644\u4E0A [[DISPATCH_RUN:{...}]] \u6307\u4EE4\u5757\uFF0C\u7531\u8C03\u5EA6\u5668\u771F\u6B63\u6D3E\u5175\u7ED9\u4EFB\u52A1 Bot \u6267\u884C\u3002"
        );
      }
      if (prefixes.length > 0) {
        promptText = `${prefixes.join("\n\n")}

\u7528\u6237\u6D88\u606F\uFF1A${userText}`;
      }
    }
    agent.followup(makeUserMessage(promptText));
    await sessions?.flush?.(agent.session).catch(() => false);
    const streamPoll = setInterval(() => {
      try {
        if (typeof agent.session?.snapshotEvents === "function") {
          const prog = extractLiveProgress(agent.session.snapshotEvents(), baseOffset);
          this.liveChats.set(bot.id, {
            botId: bot.id,
            text: prog.text,
            activity: prog.activity,
            steps: prog.steps,
            startedAt: chatCtrl.startedAt
          });
        }
      } catch {
      }
    }, 250);
    if (typeof streamPoll.unref === "function") streamPoll.unref();
    const abortPromise = new Promise((resolve) => {
      if (chatCtrl.abort.signal.aborted) resolve("aborted");
      else chatCtrl.abort.signal.addEventListener("abort", () => resolve("aborted"), { once: true });
    });
    let aborted = false;
    try {
      const winner = await Promise.race([
        Promise.resolve(agent.whenIdle()).then(() => "idle"),
        abortPromise
      ]);
      aborted = winner === "aborted";
    } finally {
      clearInterval(streamPoll);
    }
    const events = typeof agent.session?.snapshotEvents === "function" ? agent.session.snapshotEvents().slice(baseOffset) : [];
    const partial = blocksToText(extractFinalAssistantBlocks(events)) || this.liveChats.get(bot.id)?.text || "";
    let replyText = aborted ? partial ? `${partial}

\uFF08\u5DF2\u505C\u6B62\u751F\u6210\uFF09` : "\uFF08\u5DF2\u505C\u6B62\u751F\u6210\uFF09" : partial || "\uFF08\u65E0\u6587\u672C\u56DE\u590D\uFF09";
    let dispatchedRun;
    if (!aborted && bot.role === "master") {
      const parsed = extractDispatchDirective(replyText);
      if (parsed) {
        const { directive, cleanedText } = parsed;
        const targetCwd = directive.cwd && fs3.existsSync(directive.cwd) ? directive.cwd : currentCwd;
        try {
          dispatchedRun = await this.startRun({
            goal: directive.goal || rawUserText,
            cwd: targetCwd,
            sourceChatBotId: bot.id,
            isolateWorktree: directive.isolateWorktree ?? false,
            autoVerify: directive.autoVerify ?? true,
            requireApproval: directive.requireApproval ?? false,
            prePlannedTasks: directive.tasks
          });
          const taskListLines = (directive.tasks ?? []).map((t, i) => `${i + 1}. **${t.title}**\uFF08\u80FD\u529B\u9700\u6C42: \`${t.requiredCapabilities.join(", ") || "general"}\`\uFF09`).join("\n");
          const dispatchSummary = [
            `\u2705 **\u603B Bot \u5DF2\u771F\u6B63\u6D3E\u5175\u7ED9\u56E2\u961F\u6267\u884C**\uFF08Run: \`${dispatchedRun.id}\` \xB7 \u5DE5\u4F5C\u76EE\u5F55\uFF1A\`${dispatchedRun.cwd}\`\uFF09`,
            taskListLines ? `
\u5DF2\u79FB\u4EA4\u300C\u5206\u914D Bot \xB7 Dispatcher\u300D\u8C03\u5EA6\u7684\u5B50\u4EFB\u52A1\uFF1A
${taskListLines}` : "\u5DF2\u79FB\u4EA4\u603B Bot \u89C4\u5212\u5E76\u7531\u5206\u914D Bot \u8C03\u5EA6\u6267\u884C\u3002"
          ].join("\n");
          replyText = [cleanedText, dispatchSummary].filter(Boolean).join("\n\n---\n\n");
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          replyText = [cleanedText, `\u26A0\uFE0F \u81EA\u52A8\u6D3E\u5355\u5931\u8D25\uFF1A${errMsg}`].filter(Boolean).join("\n\n");
        }
      }
    }
    const reply = this.store.appendChatMessage(bot.id, {
      sender: "bot",
      text: replyText,
      modelLabel,
      ...dispatchedRun ? { dispatchedRunId: dispatchedRun.id } : {}
    });
    return { reply, ...dispatchedRun ? { dispatchedRun } : {} };
  }
  cancelRun(runId) {
    const run = this.store.getRun(runId);
    if (!run) throw new Error(`\u672A\u627E\u5230 Run: ${runId}`);
    const ctrl = this.activeRuns.get(runId);
    if (ctrl) {
      ctrl.masterAbort.abort();
      for (const abort of ctrl.taskAborts.values()) abort.abort();
      this.activeRuns.delete(runId);
    }
    const tasks = this.store.listTasksForRun(runId);
    for (const t of tasks) {
      if (t.status === "BLOCKED" || t.status === "QUEUED" || t.status === "DISPATCHED" || t.status === "RUNNING" || t.status === "VERIFYING" || t.status === "WAIT_APPROVAL") {
        this.store.updateTaskCas(t.id, t.revision, {
          status: "CANCELLED",
          liveOutput: void 0,
          finishedAt: Date.now(),
          error: "\u7528\u6237\u624B\u52A8\u7EC8\u6B62\u8FD0\u884C"
        });
      }
    }
    const updated = this.store.updateRun(runId, {
      status: "cancelled",
      finishedAt: Date.now()
    });
    this.store.recordEvent({
      runId,
      actorBotId: MASTER_BOT_ID,
      actorBotName: this.store.getBot(MASTER_BOT_ID)?.name ?? "\u603B Bot",
      actorRole: "master",
      type: "TASK_CANCELLED",
      message: "\u7528\u6237\u624B\u52A8\u7EC8\u6B62\u4E86\u672C\u6B21 Run \u53CA\u76F8\u5173\u8FD0\u884C\u4E2D\u4EFB\u52A1 Bot"
    });
    return updated;
  }
};

// src/host/index.ts
var name = "deepseek-bot";
var inject = ["connection"];
var BASE_API = "/api/deepseek-bot";
function jsonOk(value) {
  return Response.json({ ok: true, value });
}
function jsonErr(message, status = 400) {
  return Response.json({ ok: false, error: { message } }, { status });
}
async function readJsonBody(request) {
  const ct = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
  if (ct && ct !== "application/json") {
    throw new Error("Content-Type must be application/json");
  }
  return await request.json();
}
function apply(ctx) {
  const homePaths = ctx.get("homePaths");
  const store = new BotControlStore(homePaths?.home);
  const orchestrator = new BotOrchestrator(ctx, store);
  ctx.effect(() => orchestrator.startWatchdog(1e3), "deepseek-bot timeout watchdog");
  const snap = async () => store.snapshot(await orchestrator.getEngineStatus(), orchestrator.getLiveChats());
  const registerRoute = (routePath, methods, handler) => {
    ctx.effect(
      () => ctx.connection.fetch.register({
        path: routePath,
        methods,
        requestBody: "buffered",
        fetch: async (req) => {
          try {
            return await handler(req);
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            return jsonErr(msg, 400);
          }
        }
      }),
      `deepseek-bot route ${routePath}`
    );
  };
  registerRoute(`${BASE_API}/snapshot`, ["GET"], async () => {
    return jsonOk(await snap());
  });
  registerRoute(`${BASE_API}/bots/upsert`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    const bot = store.upsertBot(body);
    return jsonOk({ bot, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/bots/delete`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.id) throw new Error("\u7F3A\u5C11 Bot id");
    store.deleteBot(body.id);
    return jsonOk({ snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/runs/start`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    const run = await orchestrator.startRun(body);
    return jsonOk({ run, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/runs/cancel`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.runId) throw new Error("\u7F3A\u5C11 runId");
    const run = orchestrator.cancelRun(body.runId);
    return jsonOk({ run, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/tasks/retry`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.taskId) throw new Error("\u7F3A\u5C11 taskId");
    const task = await orchestrator.retryTask(body.taskId);
    return jsonOk({ task, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/tasks/reassign`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.taskId || !body?.targetBotId) throw new Error("\u7F3A\u5C11 taskId \u6216 targetBotId");
    const task = await orchestrator.reassignTask(body.taskId, body.targetBotId);
    return jsonOk({ task, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/tasks/approve`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.taskId) throw new Error("\u7F3A\u5C11 taskId");
    const task = await orchestrator.approveTask(body.taskId);
    return jsonOk({ task, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/tasks/reject`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.taskId) throw new Error("\u7F3A\u5C11 taskId");
    const task = await orchestrator.rejectTask(body.taskId, body.feedback);
    return jsonOk({ task, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/tasks/merge-worktree`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.taskId) throw new Error("\u7F3A\u5C11 taskId");
    const res = orchestrator.mergeWorktree(body.taskId);
    return jsonOk({ ...res, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/tasks/cleanup-worktree`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.taskId) throw new Error("\u7F3A\u5C11 taskId");
    const res = orchestrator.cleanupWorktree(body.taskId);
    return jsonOk({ ...res, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/chat/send`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.botId || !body?.message) throw new Error("\u7F3A\u5C11 botId \u6216 message");
    const res = await orchestrator.chatWithBot(body.botId, body.message, body.cwd);
    return jsonOk({ reply: res.reply, ...res.dispatchedRun ? { dispatchedRun: res.dispatchedRun } : {}, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/chat/abort`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.botId) throw new Error("\u7F3A\u5C11 botId");
    const aborted = orchestrator.abortBotChat(body.botId);
    return jsonOk({ aborted, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/chat/clear`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.botId) throw new Error("\u7F3A\u5C11 botId");
    store.clearBotChat(body.botId);
    return jsonOk({ snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/memory/upsert`, ["POST"], async (req) => {
    const body = await readJsonBody(req);
    if (!body?.cwd) throw new Error("\u7F3A\u5C11 cwd");
    const memory = store.upsertProjectMemory(body.cwd, {
      architectureNotes: body.architectureNotes,
      completedMilestones: body.completedMilestones,
      openIssues: body.openIssues
    });
    return jsonOk({ memory, snapshot: await snap() });
  });
  registerRoute(`${BASE_API}/events/clear`, ["POST"], async () => {
    store.clearEvents();
    return jsonOk({ snapshot: await snap() });
  });
}
export {
  apply,
  inject,
  name
};
