import {GUARDIAN_RULES} from "./rules";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

export const guardianConfigSchema = z.object({
  enabled: z.boolean().default(true),
  rules:z.record(z.string(),z.object({enabled:z.boolean(),severity:z.enum(["HIGH","MEDIUM","LOW"]).nullable().default(null),minImpact:z.number().nonnegative().nullable().default(null)})).default({}).refine(v=>Object.keys(v).every(k=>(GUARDIAN_RULES as readonly string[]).includes(k)),"Unknown Guardian rule"),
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
    if(!config.approvedByOperator){config.enabled=true;config.rules={};}
  }
  return config;
}
