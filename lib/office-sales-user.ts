import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
export async function officeUser() {
  const allowed = process.env.OFFICE_ALLOWED_USER_ID;
  const jar = await cookies();
  const auth = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: { getAll: () => jar.getAll(), setAll() {} },
    },
  );
  const {
    data: { user },
    error,
  } = await auth.auth.getUser();
  return !!allowed && !error && user?.id === allowed;
}
