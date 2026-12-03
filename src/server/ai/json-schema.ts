// Turns a Zod schema into a JSON Schema that strict structured-output modes accept (OpenAI and
// Groq): every property required, no additional properties, and no validation keywords those modes
// reject. The removed limits are still enforced, because model output is always parsed with Zod.
import { z } from 'zod';

const UNSUPPORTED = new Set(['$schema', 'minLength', 'maxLength', 'minItems', 'maxItems', 'pattern', 'format', 'minimum', 'maximum', 'exclusiveMinimum', 'exclusiveMaximum', 'default']);

function tidy(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(tidy);
  if (typeof node !== 'object' || node === null) return node;
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (UNSUPPORTED.has(key)) continue;
    out[key] = tidy(value);
  }
  if (out['type'] === 'object' && typeof out['properties'] === 'object' && out['properties'] !== null) {
    out['required'] = Object.keys(out['properties']);
    out['additionalProperties'] = false;
  }
  return out;
}

export function strictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  return tidy(z.toJSONSchema(schema, { io: 'output', unrepresentable: 'any' })) as Record<string, unknown>;
}
