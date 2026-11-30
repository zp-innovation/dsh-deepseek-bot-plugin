export const NS = 'deepseekBot'

export const zh = {
  panel: 'DeepSeek Bot',
  title: 'DeepSeek Bot 总控台',
  subtitle: '总 Bot 统筹 · 分配 Bot 调度 · 任务 Bot 并行执行（所有新增 Bot 统一归总 Bot 管辖）',
} as const

export const en = {
  panel: 'DeepSeek Bot',
  title: 'DeepSeek Bot Control Tower',
  subtitle: 'Master Bot · Dispatcher Bot · Task Bots (All custom bots are governed by the Master Bot)',
} as const

export type DeepSeekBotLocaleKey = keyof typeof zh
