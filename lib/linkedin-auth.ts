import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";

export type LinkedInActor = { source: "manual" | "scheduler"; userId: string | null };
export async function linkedInActor(request: Request, allowScheduler = false): Promise<LinkedInActor | null> {
  if (allowScheduler && process.env.CRON_SECRET &&
    request.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}`) {
    return { source: "scheduler", userId: null };
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const allowed = process.env.OFFICE_ALLOWED_USER_ID;
  if (!url || !key || !allowed) return null;
  try {
    const cookieStore = await cookies();
    const client = createServerClient(url, key, {
      cookies: { getAll: () => cookieStore.getAll(), setAll() {} },
    });
    const { data: { user }, error } = await client.auth.getUser();
    return !error && user?.id === allowed ? { source: "manual", userId: user.id } : null;
  } catch { return null; }
}
