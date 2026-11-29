import { z } from "zod";
import { prisma } from "@/lib/prisma";

export const guardianConfigSchema = z.object({
  enabled: z.boolean().default(true),
  discountAmount: z.number().nonnegative().nullable().default(null),
  discountPercent: z.number().min(0).max(100).nullable().default(null),
  refundAmount: z.number().nonnegative().nullable().default(null),
  approvedByOperator: z.boolean().default(false),
});
export type GuardianConfig = z.infer<typeof guardianConfigSchema>;
export async function getGuardianConfig(): Promise<GuardianConfig> {
  const settings = await prisma.clinicSettings.findFirst({ select: { guardianConfig: true } });
  const config=guardianConfigSchema.parse(settings?.guardianConfig ?? {});
  if(process.env.NODE_ENV==='production'){
    const {currentPilotGate}=await import('@/server/pilot/approval');
    config.approvedByOperator=await prisma.$transaction(async tx=>await currentPilotGate(tx,'GUARDIAN')&&await currentPilotGate(tx,'PRODUCTION_RELEASE'));
  }
  return config;
}
