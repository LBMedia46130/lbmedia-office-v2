import { timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { connectGoogleBusiness, googleBusinessCookie, googleBusinessCookieOptions } from "@/lib/google-business-api";

export async function GET(request: NextRequest) {
  const [expected = "", path = "/"] = (request.cookies.get(googleBusinessCookie)?.value ?? "").split(":");
  const state = request.nextUrl.searchParams.get("state") ?? "";
  const safePath = /^\/(?:news|publications)\/[a-f0-9-]{36}$/i.test(path) ? path : "/";
  const result = (status: string) => {
    const url = new URL(safePath, request.url);
    url.searchParams.set("google_business", status);
    const response = NextResponse.redirect(url);
    response.cookies.set(googleBusinessCookie, "", { ...googleBusinessCookieOptions, maxAge: 0 });
    return response;
  };
  if (!/^[a-f0-9]{64}$/.test(expected) || !/^[a-f0-9]{64}$/.test(state) ||
      !timingSafeEqual(Buffer.from(state), Buffer.from(expected))) return result("invalid_state");
  const code = request.nextUrl.searchParams.get("code");
  const redirectUri = process.env.GOOGLE_BUSINESS_REDIRECT_URI;
  if (request.nextUrl.searchParams.has("error") || !code || !redirectUri) return result("denied");
  try {
    await connectGoogleBusiness(code, redirectUri);
    return result("connected");
  } catch {
    return result("unavailable");
  }
}
