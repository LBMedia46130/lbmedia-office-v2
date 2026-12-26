import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { googleBusinessCookie, googleBusinessCookieOptions, googleBusinessScope } from "@/lib/google-business-api";

export async function GET(request: NextRequest) {
  const clientId = process.env.GOOGLE_BUSINESS_CLIENT_ID;
  const redirectUri = process.env.GOOGLE_BUSINESS_REDIRECT_URI;
  if (!clientId || !redirectUri) {
    return NextResponse.json({ success: false, message: "La configuration OAuth de Google Business est incomplète." }, { status: 503 });
  }
  const state = randomBytes(32).toString("hex");
  const path = request.nextUrl.searchParams.get("return") ?? "/";
  const returnTo = /^\/(?:news|publications)\/[a-f0-9-]{36}$/i.test(path) ? path : "/";
  const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorization.search = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: "code", scope: googleBusinessScope,
    access_type: "offline", prompt: "consent", state,
  }).toString();
  const response = NextResponse.redirect(authorization);
  response.cookies.set(googleBusinessCookie, state + ":" + returnTo, { ...googleBusinessCookieOptions, maxAge: 600 });
  return response;
}
