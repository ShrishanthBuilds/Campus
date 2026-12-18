import { createHash } from "node:crypto";
import type { AuditAction, Prisma, PrismaClient } from "@smartcampus/database";

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const rec = value as Record<string, unknown>;
  const keys = Object.keys(rec).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(rec[k])}`).join(",")}}`;
}

export function computeAuditRowHash(
  prevHash: string,
  entry: {
    readonly actorId: string | null;
    readonly action: string;
    readonly entityType: string;
    readonly entityId: string | null;
    readonly metadata: unknown;
    readonly createdAtIso: string;
  },
): string {
  const payload = `${prevHash}|${canonicalJson(entry)}`;
  return createHash("sha256").update(payload).digest("hex");
}

export async function appendChainedAuditLog(
  tx: Prisma.TransactionClient | PrismaClient,
  input: {
    readonly actorId: string | null;
    readonly action: AuditAction;
    readonly entityType: string;
    readonly entityId?: string | null;
    readonly metadata?: Prisma.InputJsonValue;
    readonly ipAddress?: string | null;
  },
): Promise<void> {
  const last = await tx.auditLog.findFirst({
    orderBy: { createdAt: "desc" },
    select: { rowHash: true },
  });
  const prevHash = last?.rowHash ?? "GENESIS";
  const createdAt = new Date();
  const rowHash = computeAuditRowHash(prevHash, {
    actorId: input.actorId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId ?? null,
    metadata: input.metadata ?? null,
    createdAtIso: createdAt.toISOString(),
  });

  await tx.auditLog.create({
    data: {
      actorId: input.actorId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
      ipAddress: input.ipAddress ?? null,
      prevHash,
      rowHash,
      createdAt,
    },
  });
}
