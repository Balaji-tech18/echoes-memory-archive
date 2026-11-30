// Credential detection shared by `npm run check:secrets` and the Kiro `secret-guard` hook.
// Findings never include the matched value; only a redacted preview is reported.

export interface SecretFinding {
  rule: string;
  line: number;
  column: number;
  preview: string;
}

interface TokenRule {
  name: string;
  pattern: RegExp;
}

const TOKEN_RULES: readonly TokenRule[] = [
  { name: 'groq-api-key', pattern: /\bgsk_[A-Za-z0-9]{20,}/g },
  { name: 'openai-api-key', pattern: /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g },
  { name: 'anthropic-api-key', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}/g },
  { name: 'google-api-key', pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'aws-access-key-id', pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: 'github-token', pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/g },
  { name: 'slack-token', pattern: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { name: 'stripe-live-key', pattern: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}/g },
  { name: 'huggingface-token', pattern: /\bhf_[A-Za-z0-9]{30,}/g },
  { name: 'private-key', pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/g },
];

// NAME=value lines (dotenv, shell, YAML) and "NAME": "value" pairs (JSON) whose name says "secret".
const SECRET_NAME = String.raw`[A-Z][A-Z0-9_]*(?:API_KEY|APIKEY|SECRET|SECRET_KEY|ACCESS_KEY|ACCESS_KEY_ID|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|CLIENT_SECRET)[A-Z0-9_]*`;
const ASSIGNMENT_RULES: readonly TokenRule[] = [
  {
    name: 'secret-assignment',
    pattern: new RegExp(String.raw`(?:^|[\s;])(?:export\s+)?(${SECRET_NAME})\s*[=:]\s*["']?([^\s"'#,;]+)`, 'gm'),
  },
  {
    name: 'secret-json-field',
    pattern: new RegExp(String.raw`"(${SECRET_NAME})"\s*:\s*"([^"]+)"`, 'g'),
  },
];

const URL_PASSWORD = /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@'"]+:([^/\s:@'"]+)@/gi;

const PLACEHOLDER = new RegExp(
  [
    String.raw`^<[^>]*>$`,
    String.raw`^\$\{[^}]*\}$`,
    String.raw`^\$[A-Za-z_][A-Za-z0-9_]*$`,
    String.raw`^(?:process\.env|env)\b`,
    String.raw`^[x*.\-_]{3,}$`,
    String.raw`^(?:changeme|change-me|placeholder|example|redacted|none|null|undefined|true|false)$`,
    String.raw`not[-_]?real`,
    String.raw`^(?:your|my|some)[-_]`,
    String.raw`^(?:dummy|fake|sample|replace[-_]?me)`,
    String.raw`^(?:password|pass|secret|user|username)$`,
  ].join('|'),
  'i',
);

/** True when a value is clearly a placeholder rather than a real credential. */
export function isPlaceholder(value: string): boolean {
  return PLACEHOLDER.test(value.trim());
}

/** Plausible credential: long enough and not a placeholder or a code expression. */
function looksLikeCredential(value: string): boolean {
  const v = value.trim();
  if (v.length < 12 || isPlaceholder(v)) return false;
  // Code such as `randomBytes(32)` or `config.ai.key` is not a literal secret.
  if (/[()[\]{}]/.test(v) || /^[a-z_$][\w$]*(?:\.[\w$]+)+$/i.test(v)) return false;
  return /[A-Za-z]/.test(v) && /[0-9]/.test(v);
}

export function redact(value: string): string {
  const head = value.slice(0, Math.min(4, Math.floor(value.length / 4)));
  return `${head}… (${value.length} chars)`;
}

function positionOf(text: string, index: number): { line: number; column: number } {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < index; i++) {
    if (text.charCodeAt(i) === 10) {
      line++;
      lineStart = i + 1;
    }
  }
  return { line, column: index - lineStart + 1 };
}

/** Finds credentials in a block of text. Matches are reported redacted, never verbatim. */
export function findSecrets(text: string): SecretFinding[] {
  const findings: SecretFinding[] = [];
  const seen = new Set<string>();
  const add = (rule: string, index: number, value: string) => {
    const pos = positionOf(text, index);
    const key = `${pos.line}:${pos.column}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({ rule, ...pos, preview: redact(value) });
  };

  for (const { name, pattern } of TOKEN_RULES) {
    for (const match of text.matchAll(pattern)) {
      if (!isPlaceholder(match[0])) add(name, match.index, match[0]);
    }
  }
  for (const { name, pattern } of ASSIGNMENT_RULES) {
    for (const match of text.matchAll(pattern)) {
      const value = match[2] ?? '';
      if (looksLikeCredential(value)) add(name, match.index + match[0].indexOf(value), value);
    }
  }
  for (const match of text.matchAll(URL_PASSWORD)) {
    const password = match[1] ?? '';
    if (!isPlaceholder(password)) add('url-with-password', match.index, password);
  }
  return findings.sort((a, b) => a.line - b.line || a.column - b.column);
}
