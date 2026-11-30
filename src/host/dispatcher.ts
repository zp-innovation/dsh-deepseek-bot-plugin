import type { BotProfile, TaskRecord } from '../shared/types.ts'
import type { BotControlStore } from './store.ts'
import { DISPATCHER_BOT_ID } from './store.ts'

export interface DispatchDecision {
  bot: BotProfile
  reason: string
  score: number
}

/**
 * Deterministic capability + load + health dispatcher representing the Dispatcher Bot.
 * Supports failover exclusion so retries after failure/timeout pick healthy alternatives.
 */
export class TaskDispatcher {
  constructor(private readonly store: BotControlStore) {}

  selectWorker(
    task: Pick<TaskRecord, 'requiredCapabilities' | 'failedBotIds'>,
    preferredBotId?: string,
  ): DispatchDecision | { queuedReason: string } {
    const allBots = this.store.listBots()
    const workers = allBots.filter((b) => b.role === 'worker' && b.enabled)

    if (workers.length === 0) {
      return { queuedReason: '当前没有已启用的任务 Bot，请先启用或新建至少一个任务 Bot' }
    }

    const failedSet = new Set(task.failedBotIds ?? [])
    const nonFailedWorkers = workers.filter((w) => !failedSet.has(w.id))
    const candidatePool = nonFailedWorkers.length > 0 ? nonFailedWorkers : workers

    if (preferredBotId && !failedSet.has(preferredBotId)) {
      const preferred = candidatePool.find((w) => w.id === preferredBotId)
      if (preferred) {
        const active = this.store.getActiveTaskCount(preferred.id)
        if (active < preferred.maxConcurrency) {
          return {
            bot: preferred,
            score: 1000,
            reason: `指定优先派发给「${preferred.name}」（当前负载 ${active}/${preferred.maxConcurrency}）`,
          }
        }
      }
    }

    const available = candidatePool
      .map((bot) => ({ bot, active: this.store.getActiveTaskCount(bot.id) }))
      .filter(({ bot, active }) => active < bot.maxConcurrency)

    if (available.length === 0) {
      const summary = candidatePool
        .map((w) => `${w.name}(${this.store.getActiveTaskCount(w.id)}/${w.maxConcurrency})`)
        .join('、')
      return { queuedReason: `任务 Bot 并发槽位已满 [${summary}]，排队等待空闲槽位` }
    }

    const reqCaps = task.requiredCapabilities.map((c) => c.toLowerCase())
    let best: { bot: BotProfile; score: number; matched: string[]; active: number } | undefined

    for (const { bot, active } of available) {
      const botCaps = new Set(bot.capabilities.map((c) => c.toLowerCase()))
      const matched = reqCaps.filter((c) => botCaps.has(c))
      const freeRatio = (bot.maxConcurrency - active) / bot.maxConcurrency
      const total = bot.stats.totalAssigned
      const successRate = total > 0 ? bot.stats.succeeded / total : 0.8

      const taskNeedsReview = reqCaps.some((c) => ['test', 'review', 'qa', 'security', 'verification', 'audit'].includes(c))
      const isPureReviewer = botCaps.has('review') && !botCaps.has('code') && !botCaps.has('research')
      const mismatchPenalty = matched.length === 0 && reqCaps.length > 0 && isPureReviewer && !taskNeedsReview ? -5 : 0
      const score = matched.length * 20 + freeRatio * 6 + successRate * 3 + (botCaps.has('general') ? 1 : 0) + mismatchPenalty
      if (!best || score > best.score) {
        best = { bot, score, matched, active }
      }
    }

    if (!best) {
      return { queuedReason: '未能匹配到可用任务 Bot' }
    }

    const dispatcherName = this.store.getBot(DISPATCHER_BOT_ID)?.name ?? '分配 Bot'
    const capText =
      reqCaps.length > 0
        ? `需求 [${reqCaps.join(', ')}]，命中 ${best.matched.length}/${reqCaps.length} [${best.matched.join(', ') || '通用兜底'}]`
        : '通用任务路由'
    const failoverNote = failedSet.size > 0 ? '（自动避开前次失败 Bot）' : ''

    return {
      bot: best.bot,
      score: best.score,
      reason: `${dispatcherName} 派单${failoverNote}：${capText}，负载 ${best.active}/${best.bot.maxConcurrency}`,
    }
  }
}
