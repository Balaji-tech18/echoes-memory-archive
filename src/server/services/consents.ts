// Consent records (Req 4.3–4.4, 42.3, 42.6). Every choice is a new row, so the history is kept; the
// current choice for a capability is its latest row.
import { and, desc, eq } from 'drizzle-orm';
import { CONSENT_CAPABILITIES, CONSENT_STATEMENT_VERSION, type ConsentCapability } from '#shared/vocab.ts';
import type { Db, Tx } from '../db/client.ts';
import { consentRecords } from '../db/schema.ts';
import { withUserTx } from '../db/tx.ts';

export interface ConsentState {
  capability: ConsentCapability;
  granted: boolean;
  decidedAt: string | null;
  statementVersion: string | null;
}

export async function currentConsents(tx: Tx, ownerId: string): Promise<Record<ConsentCapability, ConsentState>> {
  const rows = await tx
    .select()
    .from(consentRecords)
    .where(eq(consentRecords.ownerId, ownerId))
    .orderBy(desc(consentRecords.createdAt));
  const out = {} as Record<ConsentCapability, ConsentState>;
  for (const capability of CONSENT_CAPABILITIES) {
    const latest = rows.find((r) => r.capability === capability);
    out[capability] = {
      capability,
      granted: latest?.granted ?? false,
      decidedAt: latest ? latest.createdAt.toISOString() : null,
      statementVersion: latest?.statementVersion ?? null,
    };
  }
  return out;
}

export async function hasConsent(tx: Tx, ownerId: string, capability: ConsentCapability): Promise<boolean> {
  const [latest] = await tx
    .select({ granted: consentRecords.granted })
    .from(consentRecords)
    .where(and(eq(consentRecords.ownerId, ownerId), eq(consentRecords.capability, capability)))
    .orderBy(desc(consentRecords.createdAt))
    .limit(1);
  return latest?.granted ?? false;
}

export async function recordConsent(tx: Tx, ownerId: string, capability: ConsentCapability, granted: boolean, providerLabel: string | null): Promise<void> {
  await tx.insert(consentRecords).values({ ownerId, capability, granted, statementVersion: CONSENT_STATEMENT_VERSION, providerLabel });
}

export async function consentHistory(db: Db, ownerId: string) {
  return withUserTx(db, ownerId, async (tx) => {
    const rows = await tx.select().from(consentRecords).where(eq(consentRecords.ownerId, ownerId)).orderBy(desc(consentRecords.createdAt));
    return rows.map((r) => ({
      capability: r.capability,
      granted: r.granted,
      statementVersion: r.statementVersion,
      providerLabel: r.providerLabel,
      createdAt: r.createdAt.toISOString(),
    }));
  });
}
