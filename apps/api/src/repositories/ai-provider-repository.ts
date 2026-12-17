import type { PrismaClient } from "@smartcampus/database";
import type { DiscoveredAiModel } from "../services/ai-drivers.js";

export async function findActiveAdminUserIds(prisma: PrismaClient): Promise<string[]> {
  const admins = await prisma.user.findMany({
    where: { isActive: true, accountStatus: "active", role: { name: "admin" } },
    select: { id: true },
    take: 20,
  });
  return admins.map((a) => a.id);
}

export async function persistDiscoveredProviderModels(
  prisma: PrismaClient,
  providerId: string,
  discovered: readonly DiscoveredAiModel[],
): Promise<void> {
  const discoveredIds = new Set(discovered.map((m) => m.modelId));
  for (const model of discovered) {
    await prisma.aiModelConfig.upsert({
      where: { providerId_modelId: { providerId, modelId: model.modelId } },
      create: {
        providerId,
        modelId: model.modelId,
        displayName: model.displayName,
        capabilities: model.capabilities as unknown as object,
        contextWindow: model.contextWindow,
        isAvailable: true,
        isEnabled: true,
        isManual: false,
      },
      update: {
        displayName: model.displayName,
        capabilities: model.capabilities as unknown as object,
        contextWindow: model.contextWindow,
        isAvailable: true,
      },
    });
  }

  if (discovered.length > 0) {
    await prisma.aiModelConfig.updateMany({
      where: {
        providerId,
        isManual: false,
        modelId: { notIn: [...discoveredIds] },
      },
      data: { isAvailable: false },
    });
  }
}
