// Credential detection shared by `npm run check:secrets`, the Kiro `secret-guard` hook and the
// hook report recorder. Results never contain a matched value: findings carry the rule, position
// and length only, and `maskSecrets` replaces each value with a marker.

export interface SecretFinding {
  rule: string;
  line: number;
  column: number;
  preview: string;
}

interface SecretMatch {
  rule: string;
  /** Offset of the secret value in the scanned text. */
  index: number;
  value: string;
}

interface Rule {
  name: string;
  pattern: RegExp;
  /** Capture group that holds the secret value; 0 means the whole match. */
  valueGroup: number;
  check: (value: string) => boolean;
}

const notPlaceholder = (value: string) => !isPlaceholder(value);

const token = (name: string, pattern: RegExp): Rule => ({ name, pattern, valueGroup: 0, check: notPlaceholder });

const TOKEN_RULES: readonly Rule[] = [
  token('groq-api-key', /\bgsk_[A-Za-z0-9]{20,}/g),
  token('openai-api-key', /\bsk-(?:proj-|svcacct-|admin-)?[A-Za-z0-9_-]{20,}/g),
  token('anthropic-api-key', /\bsk-ant-[A-Za-z0-9_-]{20,}/g),
  token('google-api-key', /\bAIza[0-9A-Za-z_-]{35}\b/g),
  token('google-oauth-client-secret', /\bGOCSPX-[A-Za-z0-9_-]{20,}/g),
  token('aws-access-key-id', /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g),
  token('github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/g),
  token('slack-token', /\b(?:xox[abprs]-[A-Za-z0-9-]{10,}|xapp-\d-[A-Za-z0-9-]{10,})/g),
  token('stripe-key', /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}|\bwhsec_[A-Za-z0-9]{20,}/g),
  token('sendgrid-api-key', /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}/g),
  token('npm-token', /\bnpm_[A-Za-z0-9]{36,}/g),
  token('huggingface-token', /\bhf_[A-Za-z0-9]{30,}/g),
  token('azure-storage-key', /\bAccountKey=[A-Za-z0-9+/]{40,}={0,2}/g),
  token('json-web-token', /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g),
  token('private-key', /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY-----/g),
];

// Environment-style names (API_KEY, DATABASE_PASSWORD) in dotenv, shell, YAML and JSON.
const ENV_SECRET_NAME = String.raw`[A-Z][A-Z0-9_]*(?:API_KEY|APIKEY|SECRET|SECRET_KEY|ACCESS_KEY|ACCESS_KEY_ID|TOKEN|PASSWORD|PASSWD|PRIVATE_KEY|CLIENT_SECRET)[A-Z0-9_]*`;
// Code-style names (apiKey, client_secret, "accessToken"). They count only with a quoted literal
// value, so expressions such as `apiKey = config.ai.key` or `token = randomBytes(32)` never match.
// `password` is deliberately absent: test fixtures need literal passwords for sign-up tests.
const CODE_SECRET_NAME = String.raw`(?:[A-Za-z_$][\w$-]*?)?(?:api[_-]?key|secret|access[_-]?key|private[_-]?key|auth[_-]?token|access[_-]?token|refresh[_-]?token|bearer[_-]?token)`;

const NAME_RULES: readonly Rule[] = [
  {
    name: 'secret-assignment',
    // `[ \t]*`, not `\s*`: an empty `NAME=` must not take the next line as its value.
    pattern: new RegExp(String.raw`(?:^|[\s;])(?:export[ \t]+)?(${ENV_SECRET_NAME})[ \t]*[=:][ \t]*["']?([^\s"'#,;]+)`, 'gmd'),
    valueGroup: 2,
    check: looksLikeCredential,
  },
  {
    name: 'secret-json-field',
    pattern: new RegExp(String.raw`"(${ENV_SECRET_NAME})"\s*:\s*"([^"]+)"`, 'gd'),
    valueGroup: 2,
    check: looksLikeCredential,
  },
  {
    name: 'secret-literal',
    pattern: new RegExp(String.raw`\b(${CODE_SECRET_NAME})["']?\s*[:=]\s*(["'\x60])([^"'\x60\s]{12,})\2`, 'gid'),
    valueGroup: 3,
    check: looksLikeCredential,
  },
  {
    name: 'url-with-password',
    pattern: /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@'"]+:([^/\s:@'"]+)@/gid,
    valueGroup: 1,
    check: notPlaceholder,
  },
];

const PLACEHOLDER = new RegExp(
  [
    String.raw`^<[^>]*>$`,
    String.raw`^\$\{[^}]*\}$`,
    String.raw`^\$[A-Za-z_][A-Za-z0-9_]*$`,
    String.raw`^(?:process\.env|env)\b`,
    String.raw`^[x*.\-_]{3,}$`,
    String.raw`^(?:changeme|change-me|placeholder|example|redacted|none|null|undefined|true|false)$`,
    String.raw`not[-_](?:a[-_])?real`,
    String.raw`^(?:your|my|some)[-_]`,
    String.raw`^(?:dummy|fake|sample|test|example|replace[-_]?me)[-_]`,
    String.raw`^(?:password|pass|secret|user|username)$`,
  ].join('|'),
  'i',
);

/** True when a value is clearly a placeholder rather than a real credential. */
export function isPlaceholder(value: string): boolean {
  return PLACEHOLDER.test(value.trim());
}

/** Shannon entropy in bits per character. */
function entropy(value: string): number {
  const counts = new Map<string, number>();
  for (const ch of value) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let bits = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    bits -= p * Math.log2(p);
  }
  return bits;
}

/** Plausible credential: long enough, not a placeholder or code, and mixed or high-entropy. */
function looksLikeCredential(value: string): boolean {
  const v = value.trim();
  if (v.length < 12 || isPlaceholder(v)) return false;
  // Code such as `randomBytes(32)` or `config.ai.key` is not a literal secret.
  if (/[()[\]{}]/.test(v) || /^[a-z_$][\w$]*(?:\.[\w$]+)+$/i.test(v)) return false;
  const lettersAndDigits = /[A-Za-z]/.test(v) && /[0-9]/.test(v);
  return lettersAndDigits || (v.length >= 20 && entropy(v) >= 3.5);
}

/** A preview that reveals nothing about the value except its length. */
export function redact(value: string): string {
  return `(${value.length} chars)`;
}

function scan(text: string): SecretMatch[] {
  const byOffset = new Map<number, SecretMatch>();
  for (const rule of [...TOKEN_RULES, ...NAME_RULES]) {
    for (const match of text.matchAll(rule.pattern)) {
      const value = match[rule.valueGroup];
      const index = rule.valueGroup === 0 ? match.index : match.indices?.[rule.valueGroup]?.[0];
      if (value === undefined || index === undefined || !rule.check(value)) continue;
      if (!byOffset.has(index)) byOffset.set(index, { rule: rule.name, index, value });
    }
  }
  return [...byOffset.values()].sort((a, b) => a.index - b.index);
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
  return scan(text).map((m) => ({ rule: m.rule, ...positionOf(text, m.index), preview: redact(m.value) }));
}

/** Returns the text with every credential replaced by `[redacted <rule>]`. */
export function maskSecrets(text: string): string {
  let masked = '';
  let last = 0;
  for (const m of scan(text)) {
    if (m.index < last) continue;
    masked += `${text.slice(last, m.index)}[redacted ${m.rule}]`;
    last = m.index + m.value.length;
  }
  return masked + text.slice(last);
}
