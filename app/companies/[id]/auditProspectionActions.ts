"use server";
import { officeUser } from "@/lib/office-sales-user";
import { getWebsiteAuditById } from "@/lib/website-audits";

import {
  revalidatePath,
} from "next/cache";

import {
  createAuditProspection,
} from "@/lib/audit-prospections";

export async function prepareAuditProspection(
  companyId: string,
  websiteAuditId: string,
  recipientEmail: string | null
) {
  if (!await officeUser() || !await getWebsiteAuditById(websiteAuditId,companyId)) throw new Error("Audit inaccessible.");
  await createAuditProspection({
    companyId,
    websiteAuditId,
    recipientEmail,
  });

  revalidatePath(
    `/companies/${companyId}`
  );
}