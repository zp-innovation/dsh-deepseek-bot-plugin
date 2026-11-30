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
  // Verify repo has at least one commit (HEAD exists) so worktree add works
  const head = runGit(res.stdout, ['rev-parse', '--verify', 'HEAD'])
  return head.ok ? res.stdout : undefined
}

export function createTaskWorktree(
  gitRoot: string,
  runId: string,
  taskId: string,
): { worktreePath: string; branch: string } | undefined {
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
