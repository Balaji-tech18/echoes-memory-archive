// Kiro SessionStart hook: prints a short project status for the agent. It reports the Node version
// check, which AI configuration variables are present (names only, never values), git state and
// the next open spec tasks.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { recordRun } from './lib/hook-io.ts';

const AI_VARIABLES = [
  'GROQ_API_KEY',
  'OPENAI_API_KEY',
  'AI_TRANSCRIPTION_API_KEY',
  'AI_GENERATION_API_KEY',
  'AI_EMBEDDINGS_API_KEY',
  'DATABASE_URL',
];

export function configuredNames(envFileText: string, env: NodeJS.ProcessEnv): string[] {
  const fromFile = new Set(
    envFileText
      .split(/\r?\n/)
      .map((line) => line.match(/^\s*([A-Z][A-Z0-9_]*)\s*=\s*(\S.*)?$/))
      .flatMap((m) => (m?.[1] && m[2]?.trim() ? [m[1]] : [])),
  );
  return AI_VARIABLES.filter((name) => fromFile.has(name) || Boolean(env[name]));
}

export function openTasks(tasksMarkdown: string, limit: number): string[] {
  return tasksMarkdown
    .split(/\r?\n/)
    .filter((line) => /^\s+- \[ \] \d+\.\d+ /.test(line))
    .slice(0, limit)
    .map((line) => line.trim().replace(/^- \[ \] /, ''));
}

function git(args: string[]): string {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

function main(): void {
  recordRun('session-context', { file: null, ok: true, report: 'session started' });
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { engines?: { node?: string } };
  const major = Number(process.versions.node.split('.')[0]);
  const nodeLine = `Node ${process.version} (project requires ${pkg.engines?.node ?? 'n/a'})${major >= 24 ? '' : ' — TOO OLD, upgrade before running anything'}`;
  const envText = existsSync('.env') ? readFileSync('.env', 'utf8') : '';
  const names = configuredNames(envText, process.env);
  const tasks = existsSync('.kiro/specs/echoes/tasks.md') ? openTasks(readFileSync('.kiro/specs/echoes/tasks.md', 'utf8'), 5) : [];
  const changes = git(['status', '--porcelain']).split('\n').filter(Boolean).length;
  console.log(
    [
      'Echoes session context (from .kiro/hooks/session-context.json):',
      `- ${nodeLine}`,
      `- AI/DB variables present (values hidden): ${names.length ? names.join(', ') : 'none — AI features will use their manual paths'}`,
      `- Git: branch ${git(['branch', '--show-current']) || 'unknown'}, last commit "${git(['log', '-1', '--format=%s'])}", ${changes} uncommitted change(s)`,
      `- Next open tasks: ${tasks.length ? '\n  - ' + tasks.join('\n  - ') : 'none'}`,
    ].join('\n'),
  );
}

if (import.meta.main) main();
