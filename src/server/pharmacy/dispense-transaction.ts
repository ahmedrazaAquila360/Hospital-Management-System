import {stockContext} from "./stock-context";
import "server-only";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";

/** Internal transaction: the server action authorizes and validates dispensing. */
export async function dispensePrescription(data: { medicineId: string; batchId: string; quantity: number }, actorId: string) {
  return prisma.$transaction(async (tx) => {
    await stockContext(tx,actorId,"DISPENSE",data.medicineId);
    await tx.$queryRaw`SELECT id FROM "PrescriptionMedicine" WHERE id = ${data.medicineId} FOR UPDATE`;
    const previous = await tx.dispensing.findUnique({ where: { medicineId: data.medicineId } });
    if (previous) {
      if (previous.batchId !== data.batchId || previous.quantity !== data.quantity)
        throw new Error("This prescription line was already dispensed with different details.");
      return previous;
    }
    const settings = await tx.clinicSettings.findFirst({ select: { timeZone: true } });
    const today = new Date(
      new Intl.DateTimeFormat("en-CA", {
        timeZone: settings?.timeZone ?? "UTC",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date()),
    );
    const rx = await tx.prescriptionMedicine.findUniqueOrThrow({
      where: { id: data.medicineId },
      include: { prescription: true },
    });
    const batch = await tx.pharmacyBatch.update({
      where: {
        id: data.batchId,
        expiry: { gte: today },
        quantity: { gte: data.quantity },
        medication: {
          kind:"MEDICINE",
          OR: [
            { generic: { equals: rx.medicineName, mode: "insensitive" } },
            { brand: { equals: rx.medicineName, mode: "insensitive" } },
          ],
        },
      },
      data: { quantity: { decrement: data.quantity } },
      include: { medication: true },
    });
    const stockThreshold=(await (await import("@/server/billing/config")).financialConfig(tx)).stockLowThreshold;
    if (batch.quantity < stockThreshold && batch.quantity + data.quantity >= stockThreshold) {
      const recipients = await tx.user.findMany({ where: { status:"ACTIVE", role: { name: { in: ["PHARMACIST","INVENTORY_MANAGER","ADMIN"] } } }, select: { id:true } });
      await tx.notification.createMany({ data: recipients.map(r=>({ userId:r.id,type:"SYSTEM",title:"Low pharmacy stock",message:`${batch.medication.generic} · Lot ${batch.lot} · ${batch.quantity} units remaining`,link:"/pharmacy" })) });
    }
    const total = batch.price.mul(data.quantity);
    const consolidated=rx.prescription.encounterId&&(await tx.encounter.findUnique({where:{id:rx.prescription.encounterId},select:{consolidatedBilling:true}}))?.consolidatedBilling;
    const episode=consolidated?await (await import("@/server/billing/episode")).addEpisodeLine(tx,{encounterId:rx.prescription.encounterId!,patientId:rx.prescription.patientId,doctorId:rx.prescription.dentistId,actorId,source:"PH-"+rx.id,category:"PHARMACY",description:`${batch.medication.brand} ${batch.medication.strength} · ${batch.lot}`,price:batch.price,quantity:data.quantity}):null;
    const invoice = episode?.invoice??await tx.invoice.create({
      data: {
        invoiceNumber: `PH-${randomUUID()}`,
        patientId: rx.prescription.patientId,
        dentistId: rx.prescription.dentistId,
        createdById: actorId,
        total,
        subtotal: total,
        status: total.isZero() ? "PAID" : "UNPAID",
        items: {
          create: {
            description: `${batch.medication.brand} ${batch.medication.strength} · ${batch.lot}`,
            quantity: data.quantity,
            unitPrice: batch.price,
            amount: total,
          },
        },
      },
    });
    const invoiceItemId=episode?.item.id??(await tx.invoiceItem.findFirstOrThrow({where:{invoiceId:invoice.id}})).id;
    const fill = await tx.dispensing.create({
      data: { medicineId: rx.id, batchId: batch.id, invoiceId: invoice.id, invoiceItemId,quantity: data.quantity },
    });
    await tx.activityLog.create({
      data: { userId: actorId, action: "DISPENSE", entityType: "Dispensing", entityId: fill.id },
    });
    return fill;
  });
}
