# deepseek-bot

带左侧栏入口的 DeepSeek Harness (DSH NEXT) 企业级三层 Bot 协同插件。

## 核心架构

1. **总 Bot（`bot-master`）**：接收目标、结合项目长期记忆拆解带依赖的 DAG 任务图、统管所有内置与自定义 Bot、完成最终验收与里程碑沉淀。
2. **分配工作 Bot（`bot-dispatcher`）**：基于能力标签匹配、并发槽位负载、历史成功率进行确定性调度，并在失败或超时时自动故障转移改派。
3. **任务 Bot 池（Workers）**：支持内置与用户自由新增的自定义任务 Bot（统一归属总 Bot 管辖），每个 Bot 可独立绑定模型与思考深度。

## 核心特性（对标行业最佳实践）

- **全屏自适应 Bot 对话工作台**：左侧 Bot 通讯录 + 右侧全宽 Markdown 沉浸式大聊天区，内置实时流式输出预览、**停止生成**、在线模型切换及一键「派发给团队执行」。
- **DAG 依赖调度与产物交接**：任务支持 `dependsOn` 前置依赖（`BLOCKED` → `TASK_UNLOCKED`），自动将上游交付摘要注入下游任务 Prompt。
- **Verify-Fix 质量验收闭环**：支持 `verifyCommand` 校验与 `测试审查 Bot` 自动复核，未通过自动打回返工（`TASK_REWORK`）。
- **人工审批闸门（HITL）**：支持任务完成后进入 `WAIT_APPROVAL`，人工确认「批准通过」或「驳回返工」后才解锁下游。
- **超时看门狗与故障转移**：后台看门狗检测卡死任务（`TASK_TIMEOUT`），自动中断并避开故障 Bot 改派执行。
- **Git Worktree 隔离 + 合入 + 清理闭环**：通过 `.git/info/exclude` 无侵入隔离，支持一键将任务分支安全合并回主分支（冲突自动 `merge --abort` 回滚）及清理临时目录。
- **项目长期记忆账本 & Token 预算追踪**：按工作区目录持久记录架构约定与已完成里程碑，并累计统计任务/Run 级 Token 消耗与预算熔断。

## 构建与测试

```bash
node scripts/build.mjs
node tests/verify-plugin.mjs
```
