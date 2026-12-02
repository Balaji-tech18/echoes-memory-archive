// Validates the custom agents in .kiro/agents (Req 51.4): the files parse, they load the steering
// documents, and their fs_write permissions give each agent a write scope that no other agent shares.
// Rules are evaluated the way Kiro documents them: a matching deny beats any allow, and `exclude`
// patterns carve exceptions out of a rule's `match`.
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { parse } from 'yaml';

interface Rule {
  capability: string;
  match?: string[];
  exclude?: string[];
  effect: 'allow' | 'ask' | 'deny' | 'evaluate';
}
interface AgentConfig {
  name: string;
  description: string;
  tools: string[];
  resources: string[];
  permissions: { rules: Rule[] };
  body: string;
}

const AGENT_DIR = '.kiro/agents';
const EXPECTED_AGENTS = ['echoes-ai', 'echoes-backend', 'echoes-frontend', 'echoes-qa', 'echoes-security-reviewer'];
const REQUIRED_STEERING = ['product-vision.md', 'architecture.md', 'privacy-and-security.md', 'coding-standards.md'];

function loadAgent(file: string): AgentConfig {
  const text = readFileSync(`${AGENT_DIR}/${file}`, 'utf8');
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/);
  if (!match?.[1]) throw new Error(`${file}: missing YAML front matter`);
  return { ...(parse(match[1]) as Omit<AgentConfig, 'body'>), body: match[2] ?? '' };
}

const agents = readdirSync(AGENT_DIR)
  .filter((f) => f.endsWith('.md'))
  .sort()
  .map(loadAgent);

const matches = (path: string, patterns: readonly string[] = []) =>
  patterns.some((p) => matchesGlob(path, p) || (!/[*?[{]/.test(p) && path.startsWith(`${p}/`)));

function decide(agent: AgentConfig, capability: string, path: string): 'allow' | 'deny' | 'none' {
  const effects = agent.permissions.rules
    .filter((r) => r.capability === capability)
    .filter((r) => (r.match ? matches(path, r.match) : true) && !matches(path, r.exclude))
    .map((r) => r.effect);
  if (effects.includes('deny')) return 'deny';
  if (effects.includes('allow')) return 'allow';
  return 'none';
}

// One representative path per area of the repository.
const PROBES: Record<string, string> = {
  client: 'src/client/features/vault/VaultPage.tsx',
  clientTest: 'src/client/components/ui/Button.test.tsx',
  server: 'src/server/services/vault.ts',
  serverRoute: 'src/server/routes/memories.ts',
  shared: 'src/shared/memory-date.ts',
  db: 'src/server/db/schema/memories.ts',
  migration: 'drizzle/0001_security.sql',
  ai: 'src/server/ai/gateway.ts',
  search: 'src/server/search/fusion.ts',
  relevance: 'tests/relevance/fixtures.ts',
  integration: 'tests/integration/memories.test.ts',
  fakes: 'tests/support/fake-providers.ts',
  e2e: 'tests/e2e/journey.spec.ts',
  reviews: 'docs/reviews/security-2026-12-01-auth.md',
  docs: 'docs/kiro-usage.md',
  spec: '.kiro/specs/echoes/tasks.md',
  hooks: '.kiro/hooks/secret-guard.json',
  agents: '.kiro/agents/echoes-qa.md',
  scripts: 'scripts/check-secrets.ts',
  packageJson: 'package.json',
  readme: 'README.md',
  envFile: '.env',
  nestedEnv: 'src/server/.env',
  envExample: '.env.example',
  gitConfig: '.git/config',
};

const OWNERSHIP: Record<string, string[]> = {
  'echoes-frontend': ['client', 'clientTest'],
  'echoes-backend': ['server', 'serverRoute', 'shared', 'db', 'migration'],
  'echoes-ai': ['ai', 'search', 'relevance'],
  'echoes-qa': ['integration', 'fakes', 'e2e'],
  'echoes-security-reviewer': ['reviews'],
};

// Areas only the main agent (the user's Kiro session) changes.
const MAIN_AGENT_ONLY = ['docs', 'spec', 'hooks', 'agents', 'scripts', 'packageJson', 'readme', 'envFile', 'nestedEnv', 'envExample', 'gitConfig'];

describe('custom agents (Req 51.4)', () => {
  it('defines exactly the five planned agents, named after their files', () => {
    expect(agents.map((a) => a.name)).toEqual(EXPECTED_AGENTS);
  });

  it.each(agents.map((a) => [a.name, a] as const))('%s has a description, tools, a system prompt and the core steering', (_name, agent) => {
    expect(agent.description.length).toBeGreaterThan(60);
    expect(agent.tools.length).toBeGreaterThan(0);
    expect(agent.body.trim().length).toBeGreaterThan(400);
    for (const doc of REQUIRED_STEERING) expect(agent.resources).toContain(`file://.kiro/steering/${doc}`);
    for (const resource of agent.resources) expect(existsSync(resource.replace(/^file:\/\//, ''))).toBe(true);
  });

  it.each(Object.entries(OWNERSHIP))('%s may write its own areas', (name, areas) => {
    const agent = agents.find((a) => a.name === name)!;
    for (const area of areas) expect(decide(agent, 'fs_write', PROBES[area]!), `${name} → ${area}`).toBe('allow');
  });

  it('gives every area at most one writing agent', () => {
    for (const [area, path] of Object.entries(PROBES)) {
      const writers = agents.filter((a) => decide(a, 'fs_write', path) === 'allow').map((a) => a.name);
      expect(writers.length, `${area} (${path}) writable by ${writers.join(', ')}`).toBeLessThanOrEqual(1);
    }
  });

  it('denies every agent the areas only the main agent changes, including secrets and git internals', () => {
    for (const agent of agents) {
      for (const area of MAIN_AGENT_ONLY) {
        expect(decide(agent, 'fs_write', PROBES[area]!), `${agent.name} → ${area}`).toBe('deny');
      }
    }
  });

  it('denies every agent reading .env files but allows .env.example', () => {
    for (const agent of agents) {
      expect(decide(agent, 'fs_read', '.env'), agent.name).toBe('deny');
      expect(decide(agent, 'fs_read', 'src/server/.env.local'), agent.name).toBe('deny');
      expect(decide(agent, 'fs_read', '.env.example'), agent.name).not.toBe('deny');
    }
  });

  it('denies nested dotfiles and dot-directories inside each agent\'s own scope (review F8)', () => {
    for (const [name, areas] of Object.entries(OWNERSHIP)) {
      const agent = agents.find((a) => a.name === name)!;
      const inside = PROBES[areas[0]!]!.replace(/[^/]+$/, '.hidden/x.ts');
      expect(decide(agent, 'fs_write', inside), `${name} → ${inside}`).toBe('deny');
    }
  });

  // Kiro shell patterns: `*` matches any sequence of characters, including `/` (kiro.dev/docs/permissions).
  const shellMatches = (command: string, pattern: string) =>
    new RegExp(`^${pattern.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 's').test(command);
  const shellDenied = (agent: AgentConfig, command: string) =>
    agent.permissions.rules.some((r) => r.capability === 'shell' && r.effect === 'deny' && (r.match ?? []).some((p) => shellMatches(command, p)));

  it.each([
    'git commit -m x',
    'git push origin main',
    'git restore src/server/app.ts',
    'git switch -c other',
    'git checkout -- src/client/app/App.tsx',
    'git merge feature',
    'git config core.hooksPath /dev/null',
    'npm install left-pad',
    'rm -rf src/server/db',
    'Remove-Item -Recurse -Force src/shared',
    'Set-Content src/server/x.ts hello',
    'Add-Content .kiro/hooks/x.json y',
    'Move-Item a.ts src/server/a.ts',
    'echo hi > src/server/x.ts',
  ])('denies every sub-agent the shell command %j (review F8)', (command) => {
    for (const agent of agents) expect(shellDenied(agent, command), agent.name).toBe(true);
  });

  it('still lets every sub-agent run its checks', () => {
    for (const agent of agents) {
      for (const command of ['npm run lint', 'npx vitest run src/x.test.ts', 'git status --short']) {
        expect(shellDenied(agent, command), `${agent.name}: ${command}`).toBe(false);
      }
    }
  });

  it('keeps the security reviewer read-only outside docs/reviews', () => {
    const reviewer = agents.find((a) => a.name === 'echoes-security-reviewer')!;
    for (const [area, path] of Object.entries(PROBES)) {
      expect(decide(reviewer, 'fs_write', path), area).toBe(area === 'reviews' ? 'allow' : 'deny');
    }
  });
});
