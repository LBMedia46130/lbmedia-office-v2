import {
  supabaseAdmin,
} from "@/lib/supabase-admin";

export type AuditProspectionStatus =
  | "draft"
  | "ready"
  | "sent"
  | "follow_up"
  | "replied"
  | "stopped";

export type AuditProspectionProposalType =
  | "optimization"
  | "optimization_redesign"
  | "redesign"
  | "new_website";

export type AuditProspection = {
  id: string;
  company_id: string;
  website_audit_id: string | null;
  dot_opportunity_id?: string | null;

  status: AuditProspectionStatus;

  proposal_type:
    AuditProspectionProposalType | null;

  recipient_email: string | null;
  recipient_name: string | null;

  subject: string | null;
  email_content: string | null;

  sales_angle: string | null;

  before_image_url: string | null;
  after_image_url: string | null;
  attachment_url: string | null;

  sent_at: string | null;
  follow_up_at: string | null;
  replied_at: string | null;

  sent_subject: string | null;
  sent_email_content: string | null;
  sent_html_content: string | null;
  sent_client_report_attached: boolean;
  sent_attachment_url: string | null;
  smtp_message_id: string | null;

  created_at: string;
  updated_at: string;
};

type CreateAuditProspectionInput = {
  companyId: string;
  websiteAuditId: string;

  proposalType?:
    AuditProspectionProposalType | null;

  recipientEmail?: string | null;
  recipientName?: string | null;
};

type UpdateAuditProspectionInput = {
  status?: AuditProspectionStatus;

  proposalType?:
    AuditProspectionProposalType | null;

  recipientEmail?: string | null;
  recipientName?: string | null;

  subject?: string | null;
  emailContent?: string | null;

  salesAngle?: string | null;

  beforeImageUrl?: string | null;
  afterImageUrl?: string | null;
  attachmentUrl?: string | null;

  sentAt?: string | null;
  followUpAt?: string | null;
  repliedAt?: string | null;

  sentSubject?: string | null;
  sentEmailContent?: string | null;
  sentHtmlContent?: string | null;
  sentAttachmentUrl?: string | null;
  smtpMessageId?: string | null;
};

const auditProspectionSelect = `
  id,
  company_id,
  website_audit_id,
  dot_opportunity_id,
  status,
  proposal_type,
  recipient_email,
  recipient_name,
  subject,
  email_content,
  sales_angle,
  before_image_url,
  after_image_url,
  attachment_url,
  sent_at,
  follow_up_at,
  replied_at,
  sent_subject,
  sent_email_content,
  sent_html_content,
  sent_client_report_attached,
  sent_attachment_url,
  smtp_message_id,
  created_at,
  updated_at
`;

const AUDIT_PROSPECTION_BUCKET =
  "audit-prospection-assets";

export async function getAuditProspections(): Promise<
  AuditProspection[]
> {
  const {
    data,
    error,
  } = await supabaseAdmin
    .from("audit_prospections")
    .select(
      auditProspectionSelect
    )
    .order(
      "created_at",
      {
        ascending: false,
      }
    );

  if (error) {
    throw new Error(
      `Impossible de charger les prospections : ${error.message}`
    );
  }

  return (
    data ?? []
  ) as AuditProspection[];
}

export async function getAuditProspectionByAuditId(
  websiteAuditId: string
): Promise<AuditProspection | null> {
  const {
    data,
    error,
  } = await supabaseAdmin
    .from("audit_prospections")
    .select(
      auditProspectionSelect
    )
    .eq(
      "website_audit_id",
      websiteAuditId
    )
    .maybeSingle();

  if (error) {
    throw new Error(
      `Impossible de charger la prospection liée à l’audit : ${error.message}`
    );
  }

  if (!data) {
    return null;
  }

  return data as AuditProspection;
}

export async function getAuditProspectionById(
  prospectionId: string
): Promise<AuditProspection | null> {
  const {
    data,
    error,
  } = await supabaseAdmin
    .from("audit_prospections")
    .select(
      auditProspectionSelect
    )
    .eq(
      "id",
      prospectionId
    )
    .not("website_audit_id","is",null)
    .maybeSingle();

  if (error) {
    throw new Error(
      `Impossible de charger la prospection : ${error.message}`
    );
  }

  if (!data) {
    return null;
  }

  return data as AuditProspection;
}

export async function getCompanyAuditProspections(
  companyId: string
): Promise<AuditProspection[]> {
  const {
    data,
    error,
  } = await supabaseAdmin
    .from("audit_prospections")
    .select(
      auditProspectionSelect
    )
    .eq(
      "company_id",
      companyId
    )
    .order(
      "created_at",
      {
        ascending: false,
      }
    );

  if (error) {
    throw new Error(
      `Impossible de charger les prospections de l’entreprise : ${error.message}`
    );
  }

  return (
    data ?? []
  ) as AuditProspection[];
}

export async function createAuditProspection(
  input: CreateAuditProspectionInput
): Promise<AuditProspection> {
  const {
    data: existing,
    error: existingError,
  } = await supabaseAdmin
    .from("audit_prospections")
    .select(
      auditProspectionSelect
    )
    .eq(
      "website_audit_id",
      input.websiteAuditId
    )
    .maybeSingle();

  if (existingError) {
    throw new Error(
      `Impossible de vérifier la prospection existante : ${existingError.message}`
    );
  }

  if (existing) {
    if (existing.company_id !== input.companyId) throw new Error("Entreprise incompatible avec cet audit.");
    return existing as AuditProspection;
  }

  const {
    data,
    error,
  } = await supabaseAdmin
    .from("audit_prospections")
    .insert({
      company_id:
        input.companyId,

      website_audit_id:
        input.websiteAuditId,

      proposal_type:
        input.proposalType ??
        null,

      recipient_email:
        input.recipientEmail ??
        null,

      recipient_name:
        input.recipientName ??
        null,
    })
    .select(
      auditProspectionSelect
    )
    .single();

  if (error?.code === "23505") {
    const concurrent = await getAuditProspectionByAuditId(input.websiteAuditId);
    if (concurrent?.company_id === input.companyId) return concurrent;
  }
  if (error) {
    throw new Error(
      `Impossible de créer la prospection : ${error.message}`
    );
  }

  return data as AuditProspection;
}

export async function updateAuditProspection(
  prospectionId: string,
  input: UpdateAuditProspectionInput
): Promise<AuditProspection> {
  const payload: Record<
    string,
    unknown
  > = {
    updated_at:
      new Date().toISOString(),
  };

  if (
    input.status !== undefined
  ) {
    payload.status =
      input.status;
  }

  if (
    input.proposalType !==
    undefined
  ) {
    payload.proposal_type =
      input.proposalType;
  }

  if (
    input.recipientEmail !==
    undefined
  ) {
    payload.recipient_email =
      input.recipientEmail;
  }

  if (
    input.recipientName !==
    undefined
  ) {
    payload.recipient_name =
      input.recipientName;
  }

  if (
    input.subject !== undefined
  ) {
    payload.subject =
      input.subject;
  }

  if (
    input.emailContent !==
    undefined
  ) {
    payload.email_content =
      input.emailContent;
  }

  if (
    input.salesAngle !==
    undefined
  ) {
    payload.sales_angle =
      input.salesAngle;
  }

  if (
    input.beforeImageUrl !==
    undefined
  ) {
    payload.before_image_url =
      input.beforeImageUrl;
  }

  if (
    input.afterImageUrl !==
    undefined
  ) {
    payload.after_image_url =
      input.afterImageUrl;
  }

  if (
    input.attachmentUrl !==
    undefined
  ) {
    payload.attachment_url =
      input.attachmentUrl;
  }

  if (
    input.sentAt !== undefined
  ) {
    payload.sent_at =
      input.sentAt;
  }

  if (
    input.followUpAt !==
    undefined
  ) {
    payload.follow_up_at =
      input.followUpAt;
  }

  if (
    input.repliedAt !==
    undefined
  ) {
    payload.replied_at =
      input.repliedAt;
  }

  if (
    input.sentSubject !==
    undefined
  ) {
    payload.sent_subject =
      input.sentSubject;
  }

  if (
    input.sentEmailContent !==
    undefined
  ) {
    payload.sent_email_content =
      input.sentEmailContent;
  }

  if (
    input.sentHtmlContent !==
    undefined
  ) {
    payload.sent_html_content =
      input.sentHtmlContent;
  }

  if (
    input.sentAttachmentUrl !==
    undefined
  ) {
    payload.sent_attachment_url =
      input.sentAttachmentUrl;
  }

  if (
    input.smtpMessageId !==
    undefined
  ) {
    payload.smtp_message_id =
      input.smtpMessageId;
  }

  const {
    data,
    error,
  } = await supabaseAdmin
    .from("audit_prospections")
    .update(payload)
    .not("website_audit_id","is",null)
    .eq(
      "id",
      prospectionId
    )
    .select(
      auditProspectionSelect
    )
    .single();

  if (error) {
    throw new Error(
      `Impossible de mettre à jour la prospection : ${error.message}`
    );
  }

  return data as AuditProspection;
}

export async function markAuditProspectionAsSent(
  prospectionId: string,
  input: {
    subject: string;
    emailContent: string;
    htmlContent: string;
    attachmentUrl?: string | null;
    smtpMessageId?: string | null;
  }
): Promise<AuditProspection> {
  const sentAt =
    new Date().toISOString();

  return updateAuditProspection(
    prospectionId,
    {
      status: "sent",

      sentAt,

      sentSubject:
        input.subject,

      sentEmailContent:
        input.emailContent,

      sentHtmlContent:
        input.htmlContent,

      sentAttachmentUrl:
        input.attachmentUrl ??
        null,

      smtpMessageId:
        input.smtpMessageId ??
        null,
    }
  );
}

export async function deleteAuditProspection(
  prospectionId: string
): Promise<void> {
  const {
    data: prospection,
    error: loadError,
  } = await supabaseAdmin
    .from("audit_prospections")
    .select(
      `
        id,
        company_id
      `
    )
    .not("website_audit_id","is",null)
    .eq(
      "id",
      prospectionId
    )
    .maybeSingle();

  if (loadError) {
    throw new Error(
      `Impossible de charger la prospection à supprimer : ${loadError.message}`
    );
  }

  if (!prospection) {
    return;
  }

  const storageFolder =
    `${prospection.company_id}/${prospection.id}`;

  const {
    data: files,
    error: listError,
  } = await supabaseAdmin
    .storage
    .from(
      AUDIT_PROSPECTION_BUCKET
    )
    .list(
      storageFolder,
      {
        limit: 100,
      }
    );

  if (listError) {
    throw new Error(
      `Impossible de lire les fichiers de la prospection : ${listError.message}`
    );
  }

  const filePaths =
    (files ?? [])
      .filter(
        (file) =>
          Boolean(
            file.name
          )
      )
      .map(
        (file) =>
          `${storageFolder}/${file.name}`
      );

  if (
    filePaths.length > 0
  ) {
    const {
      error: removeError,
    } = await supabaseAdmin
      .storage
      .from(
        AUDIT_PROSPECTION_BUCKET
      )
      .remove(
        filePaths
      );

    if (removeError) {
      throw new Error(
        `Impossible de supprimer les fichiers de la prospection : ${removeError.message}`
      );
    }
  }

  const {
    error: deleteError,
  } = await supabaseAdmin
    .from("audit_prospections")
    .delete()
    .eq(
      "id",
      prospectionId
    );

  if (deleteError) {
    throw new Error(
      `Impossible de supprimer la prospection : ${deleteError.message}`
    );
  }
}
