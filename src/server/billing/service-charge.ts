import type { Prisma } from "@/generated/prisma/client";

export async function invoiceService(
  tx: Prisma.TransactionClient,
  source: string,
  patientId: string,
  doctorId: string,
  staffId: string,
  description: string,
  price: Prisma.Decimal,
  quantity = 1,
  encounterId?: string,
  category = "SERVICE",
) {
  if(encounterId&&(await tx.encounter.findUnique({where:{id:encounterId},select:{consolidatedBilling:true}}))?.consolidatedBilling){
    const {addEpisodeLine}=await import('./episode');return (await addEpisodeLine(tx,{encounterId,patientId,doctorId,actorId:staffId,source,category,description,price,quantity})).invoice;
  }
  const total = price.mul(quantity);
  return tx.invoice.upsert({
    where: { invoiceNumber: source },
    update: {},
    create: {
      invoiceNumber: source,
      patientId,
      dentistId: doctorId,
      createdById: staffId,
      total,
      subtotal: total,
      status: total.isZero() ? "PAID" : "UNPAID",
      items: { create: { description, unitPrice: price, amount: total, quantity } },
    },
  });
}
