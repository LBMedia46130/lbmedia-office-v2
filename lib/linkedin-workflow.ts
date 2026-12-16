import { supabaseAdmin } from "@/lib/supabase-admin";
import { isRevision, linkedInMessage, type LinkedInMode } from "@/lib/linkedin-contract";
import type { Publication } from "@/lib/news";

export function linkedInMode(): LinkedInMode {
  const mode = process.env.LINKEDIN_WORKFLOW_MODE ?? "legacy";
  return mode === "legacy" || mode === "transactional" ? mode : "paused";
}
export class LinkedInWorkflowError extends Error {
  readonly code: string;
  constructor(error: unknown) {
    super(linkedInMessage(error));
    const raw = typeof error === "object" && error !== null && "message" in error ? String(error.message) : "";
    this.code = raw.match(/\bLI_[A-Z_]+\b/)?.[0] ?? "LI_UNAVAILABLE";
  }
}
export async function linkedInRpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabaseAdmin.rpc(name, args);
  if (error) throw new LinkedInWorkflowError(error);
  return data as T;
}
export async function editLinkedIn(publication: Pick<Publication, "id" | "linkedin_revision">,
  patch: Record<string, unknown>, revision: unknown = publication.linkedin_revision): Promise<Publication> {
  if (linkedInMode() === "paused") throw new LinkedInWorkflowError({ message: "LI_DISABLED" });
  if (!isRevision(revision)) throw new LinkedInWorkflowError({ message: "LI_STALE_REVISION" });
  const clean = { ...patch };
  delete clean.updated_at;
  return linkedInRpc<Publication>("edit_linkedin_publication", {
    p_publication_id: publication.id, p_expected_revision: revision, p_patch: clean,
  });
}
export async function linkedInVisualContext(publication: Pick<Publication, "id" | "group_id" | "channel" | "linkedin_revision">) {
  if (linkedInMode() !== "transactional") {
    let locked = linkedInMode() === "paused" && publication.channel === "linkedin";
    if (linkedInMode() === "paused" && publication.group_id) {
      const { data, error } = await supabaseAdmin.from("publications").select("id")
        .eq("group_id", publication.group_id).eq("channel", "linkedin").limit(1);
      if (error) throw new LinkedInWorkflowError(error);
      locked = !!data?.length;
    }
    return { revisions: null, locked };
  }
  let members: { id: string; linkedin_revision: number }[] = [];
  if (publication.group_id) {
    const { data, error } = await supabaseAdmin.from("publications").select("id,linkedin_revision")
      .eq("group_id", publication.group_id).eq("channel", "linkedin");
    if (error) throw new LinkedInWorkflowError(error);
    members = data ?? [];
  } else if (publication.channel === "linkedin") {
    const { data, error } = await supabaseAdmin.from("publications").select("id,linkedin_revision").eq("id", publication.id).single();
    if (error) throw new LinkedInWorkflowError(error);
    members = [data];
  }
  if (!members.length) return { revisions: null, locked: false };
  if (publication.channel === "linkedin" && (!isRevision(publication.linkedin_revision) ||
    members.some(member => member.id === publication.id && member.linkedin_revision !== publication.linkedin_revision))) {
    throw new LinkedInWorkflowError({ message: "LI_STALE_REVISION" });
  }
  const { data: locks, error: lockError } = await supabaseAdmin.from("linkedin_visual_locks")
    .select("scope_id").eq("scope_kind", publication.group_id ? "group" : "publication")
    .eq("scope_id", publication.group_id || publication.id);
  const { data: attempts, error: attemptError } = await supabaseAdmin.from("linkedin_publication_attempts")
    .select("id").in("publication_id", members.map(m => m.id)).in("state", ["reserved", "sending", "uncertain"]);
  if (lockError || attemptError) throw new LinkedInWorkflowError(lockError || attemptError);
  return { revisions: Object.fromEntries(members.map(m => [m.id, m.linkedin_revision])), locked: !!locks?.length || !!attempts?.length };
}

export async function assertLinkedInEditable(publication: { id: string; channel: string; status: string }) {
  if (publication.channel === "linkedin" && linkedInMode() === "transactional" && publication.status === "published") {
    throw new LinkedInWorkflowError({ message: "LI_RESET_REQUIRED" });
  }
  await assertLinkedInAvailable(publication);
}

export async function assertLinkedInAvailable(publication: { id: string; channel: string }) {
  if (publication.channel !== "linkedin" || linkedInMode() === "legacy") return;
  if (linkedInMode() === "paused") throw new LinkedInWorkflowError({ message: "LI_DISABLED" });
  const { data, error } = await supabaseAdmin.from("linkedin_publication_attempts").select("id")
    .eq("publication_id", publication.id).in("state", ["reserved", "sending", "uncertain"]).limit(1);
  if (error) throw new LinkedInWorkflowError(error);
  if (data?.length) throw new LinkedInWorkflowError({ message: "LI_ATTEMPT_IN_PROGRESS" });
}
