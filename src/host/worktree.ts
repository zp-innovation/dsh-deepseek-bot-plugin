import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

function runGit(cwd: string, args: string[]): { ok: boolean; stdout: string; stderr: string } {
  const res = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
  })
  return {
    ok: res.status === 0,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
  }
}

export function detectGitRoot(cwd: string): string | undefined {
  if (!cwd || !fs.existsSync(cwd)) return undefined
  const res = runGit(cwd, ['rev-parse', '--show-toplevel'])
  if (!res.ok || !res.stdout) return undefined
  const head = runGit(res.stdout, ['rev-parse', '--verify', 'HEAD'])
  return head.ok ? res.stdout : undefined
}

export function createTaskWorktree(
  gitRoot: string,
  runId: string,
  taskId: string,
): { worktreePath: string; branch: string } | undefined {
  // Ensure .dsbot-worktrees/ is locally excluded via .git/info/exclude without touching user's .gitignore
  const gitCommon = runGit(gitRoot, ['rev-parse', '--git-common-dir'])
  if (gitCommon.ok && gitCommon.stdout) {
    const excludeFile = path.resolve(gitRoot, gitCommon.stdout, 'info', 'exclude')
    try {
      fs.mkdirSync(path.dirname(excludeFile), { recursive: true })
      const cur = fs.existsSync(excludeFile) ? fs.readFileSync(excludeFile, 'utf8') : ''
      if (!cur.includes('.dsbot-worktrees')) {
        fs.appendFileSync(excludeFile, (cur && !cur.endsWith('\n') ? '\n' : '') + '.dsbot-worktrees/\n', 'utf8')
      }
    } catch {
      // Non-fatal
    }
  }
  const baseDir = path.join(gitRoot, '.dsbot-worktrees')
  fs.mkdirSync(baseDir, { recursive: true })
  const safeTask = taskId.replace(/[^a-zA-Z0-9_-]/g, '')
  const safeRun = runId.replace(/[^a-zA-Z0-9_-]/g, '')
  const worktreePath = path.join(baseDir, safeTask)
  const branch = `dsbot/${safeRun}/${safeTask}`

  if (fs.existsSync(worktreePath)) {
    return { worktreePath, branch }
  }

  const add = runGit(gitRoot, ['worktree', 'add', '-b', branch, worktreePath, 'HEAD'])
  if (!add.ok) {
    const retry = runGit(gitRoot, ['worktree', 'add', worktreePath, branch])
    if (!retry.ok) return undefined
  }
  return { worktreePath, branch }
}

export function summarizeWorktreeChanges(worktreePath: string): string {
  if (!fs.existsSync(worktreePath)) return ''
  const st = runGit(worktreePath, ['status', '--short'])
  const diff = runGit(worktreePath, ['diff', '--stat'])
  const parts: string[] = []
  if (st.ok && st.stdout) parts.push(`变更文件：\n${st.stdout}`)
  if (diff.ok && diff.stdout) parts.push(`统计：\n${diff.stdout}`)
  return parts.join('\n')
}

export function mergeTaskWorktree(
  mainRepoDir: string,
  worktreePath: string,
  branch: string,
  commitMessage: string,
): { ok: boolean; mergedCommit?: string; message: string } {
  const gitRoot = detectGitRoot(mainRepoDir)
  if (!gitRoot) {
    return { ok: false, message: '主目录不是有效的 Git 仓库，无法执行合并' }
  }
  if (!fs.existsSync(worktreePath)) {
    return { ok: false, message: `Worktree 目录不存在：${worktreePath}` }
  }

  // 1. Commit any uncommitted edits inside the isolated task worktree
  const wtStatus = runGit(worktreePath, ['status', '--porcelain'])
  if (wtStatus.ok && wtStatus.stdout.length > 0) {
    const addRes = runGit(worktreePath, ['add', '-A'])
    if (!addRes.ok) {
      return { ok: false, message: `暂存 Worktree 修改失败：${addRes.stderr}` }
    }
    const commitRes = runGit(worktreePath, ['commit', '-m', commitMessage])
    if (!commitRes.ok) {
      return { ok: false, message: `提交 Worktree 修改失败：${commitRes.stderr}` }
    }
  }

  // 2. Check main working tree cleanliness before merging
  const mainStatus = runGit(gitRoot, ['status', '--porcelain'])
  if (mainStatus.ok && mainStatus.stdout.length > 0) {
    return {
      ok: false,
      message: '主工作区存在未提交改动，请先提交或暂存后再合入任务分支（安全保护已阻止合并）',
    }
  }

  // 3. Merge branch into main branch with --no-ff; abort cleanly on conflict
  const mergeRes = runGit(gitRoot, ['merge', '--no-ff', branch, '-m', `merge(deepseek-bot): ${commitMessage}`])
  if (!mergeRes.ok) {
    runGit(gitRoot, ['merge', '--abort'])
    return {
      ok: false,
      message: `合并分支 ${branch} 发生冲突，已自动回滚（merge --abort）：${mergeRes.stderr || mergeRes.stdout}`,
    }
  }

  const head = runGit(gitRoot, ['rev-parse', '--short', 'HEAD'])
  return {
    ok: true,
    mergedCommit: head.stdout || undefined,
    message: `已将分支 ${branch} 安全合入主分支（${head.stdout || 'HEAD'}）`,
  }
}

export function cleanupTaskWorktree(
  mainRepoDir: string,
  worktreePath: string,
  branch?: string,
): { ok: boolean; message: string } {
  const gitRoot = detectGitRoot(mainRepoDir)
  if (!gitRoot) {
    return { ok: false, message: '主目录不是 Git 仓库' }
  }
  if (fs.existsSync(worktreePath)) {
    const rmRes = runGit(gitRoot, ['worktree', 'remove', '--force', worktreePath])
    if (!rmRes.ok) {
      try {
        fs.rmSync(worktreePath, { recursive: true, force: true })
        runGit(gitRoot, ['worktree', 'prune'])
      } catch (err) {
        return { ok: false, message: `清理 Worktree 目录失败：${err instanceof Error ? err.message : String(err)}` }
      }
    }
  }
  if (branch) {
    runGit(gitRoot, ['branch', '-D', branch])
  }
  return { ok: true, message: `已清理 Worktree 及临时分支 ${branch || ''}`.trim() }
}
