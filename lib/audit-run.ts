export type AuditRun = {
  id: string;
  company_id: string;
  website_url: string;
  audit_id: string | null;
  status: "running" | "completed" | "interrupted" | "failed";
  stage: "analysis" | "saving" | "saved";
  started_at: string;
  updated_at: string;
  error_message: string | null;
};

export function validId(id: unknown): id is string {
  return typeof id === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id);
}
