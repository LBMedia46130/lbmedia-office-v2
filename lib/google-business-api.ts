import "server-only";
import { supabaseAdmin } from "@/lib/supabase-admin";

export const googleBusinessScope = "https://www.googleapis.com/auth/business.manage";
export const googleBusinessCookie = "google_business_oauth_state";
export const googleBusinessCookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/api/google-business/callback" } as const;
const tokenUrl = "https://oauth2.googleapis.com/token";
export const googleAccountsUrl = "https://mybusinessaccountmanagement.googleapis.com/v1/accounts";
export const googleInformationUrl = "https://mybusinessbusinessinformation.googleapis.com/v1";
export const googlePostsUrl = "https://mybusiness.googleapis.com/v4";
const connectionTable = "google_business_connection";

export type GoogleCredentials = {
  id: string; access_token: string; refresh_token: string | null; expires_at: string; scope: string | null; updated_at: string | null;
};
type TokenResponse = { access_token?: string; refresh_token?: string; expires_in?: number; scope?: string; token_type?: string; error?: string };

export class GoogleBusinessError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}

export function googleBusinessParent() {
  const parent = process.env.GOOGLE_BUSINESS_LOCATION?.trim();
  if (!parent || !/^accounts\/\d+\/locations\/\d+$/.test(parent)) {
    throw new GoogleBusinessError("Configure la fiche LBMedia dans GOOGLE_BUSINESS_LOCATION.", 503, "location_missing");
  }
  return parent;
}

export async function readGoogleCredentials(): Promise<GoogleCredentials | null> {
  const { data, error } = await supabaseAdmin.from(connectionTable)
    .select("id,access_token,refresh_token,expires_at,scope,updated_at").limit(2);
  if (error || !data || data.length > 1) throw new GoogleBusinessError("Impossible de déterminer la connexion Google Business dans Office.", 503);
  return data[0] ?? null;
}

export const googleTokenIsFresh = (row: GoogleCredentials) => !!row.access_token && Date.parse(row.expires_at) > Date.now() + 60_000;

async function requestToken(parameters: Record<string, string>) {
  const clientId = process.env.GOOGLE_BUSINESS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_BUSINESS_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new GoogleBusinessError("La configuration OAuth de Google Business est incomplète.", 503);
  const response = await fetch(tokenUrl, {
    method: "POST", body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...parameters }),
    headers: { "Content-Type": "application/x-www-form-urlencoded" }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
  }).catch(() => { throw new GoogleBusinessError("Google ne répond pas à la demande OAuth. Réessaie plus tard.", 502); });
  const result: TokenResponse | null = await response.json().catch(() => null);
  if (!response.ok || !result?.access_token) {
    if (result?.error === "invalid_grant") throw new GoogleBusinessError("Reconnecte le compte Google Business de LBMedia.", 401, "reconnect");
    throw new GoogleBusinessError(`Échec de l’authentification Google Business (HTTP ${response.status}).`, 502);
  }
  return { ...result, access_token: result.access_token };
}

function tokenValues(result: TokenResponse & { access_token: string }, previous?: GoogleCredentials) {
  const now = Math.max(Date.now(), (Date.parse(previous?.updated_at ?? "") || 0) + 1);
  const seconds = Number(result.expires_in);
  const scope = result.scope ?? previous?.scope ?? null;
  if (scope && !scope.split(/\s+/).includes(googleBusinessScope)) {
    throw new GoogleBusinessError("Le compte connecté n’a pas autorisé Google Business Profile.", 403, "reconnect");
  }
  return {
    access_token: result.access_token, refresh_token: result.refresh_token ?? previous?.refresh_token,
    expires_at: new Date(now + (Number.isFinite(seconds) && seconds > 0 ? seconds : 3600) * 1000).toISOString(),
    scope, token_type: result.token_type ?? "Bearer", updated_at: new Date(now).toISOString(),
  };
}

async function replaceCredentials(row: GoogleCredentials, values: ReturnType<typeof tokenValues>) {
  const update = supabaseAdmin.from(connectionTable).update(values).eq("id", row.id);
  const { data, error } = await (row.updated_at ? update.eq("updated_at", row.updated_at) : update.is("updated_at", null))
    .select("id").maybeSingle();
  if (error) throw new GoogleBusinessError("Office n’a pas pu enregistrer la connexion Google Business.", 503);
  return !!data;
}

export async function connectGoogleBusiness(code: string, redirectUri: string) {
  const result = await requestToken({ code, grant_type: "authorization_code", redirect_uri: redirectUri });
  if (!result.refresh_token) throw new GoogleBusinessError("Google n’a pas fourni l’accès hors ligne. Relance la connexion.", 409, "reconnect");
  const row = await readGoogleCredentials();
  const values = tokenValues({ ...result, scope: result.scope ?? googleBusinessScope });
  if (row) {
    if (!await replaceCredentials(row, values)) throw new GoogleBusinessError("La connexion a changé. Relance la connexion.", 409);
  } else {
    const { error } = await supabaseAdmin.from(connectionTable).insert(values);
    if (error) throw new GoogleBusinessError("Office n’a pas pu enregistrer la connexion Google Business.", 503);
  }
}

let refreshing: Promise<string> | undefined;

export async function googleBusinessToken() {
  const row = await readGoogleCredentials();
  if (!row) throw new GoogleBusinessError("Connecte le compte Google Business de LBMedia.", 401, "reconnect");
  if (googleTokenIsFresh(row)) return row.access_token;
  if (!row.refresh_token) throw new GoogleBusinessError("Reconnecte le compte Google Business de LBMedia.", 401, "reconnect");
  refreshing ??= (async () => {
    try {
      const current = await readGoogleCredentials();
      if (!current?.refresh_token) throw new GoogleBusinessError("Reconnecte le compte Google Business de LBMedia.", 401, "reconnect");
      if (googleTokenIsFresh(current)) return current.access_token;
      const result = await requestToken({ refresh_token: current.refresh_token, grant_type: "refresh_token" });
      if (await replaceCredentials(current, tokenValues(result, current))) return result.access_token;
      const latest = await readGoogleCredentials();
      if (latest && googleTokenIsFresh(latest)) return latest.access_token;
      throw new GoogleBusinessError("La connexion Google Business a changé. Réessaie le contrôle.", 409);
    } finally { refreshing = undefined; }
  })();
  return refreshing;
}

export async function googleBusinessRequest(url: string, token: string, method = "GET", body?: object): Promise<Response> {
  return fetch(url, {
    method, headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}), cache: "no-store", redirect: "error", signal: AbortSignal.timeout(8000),
  });
}

export function googleBusinessHttpError(status: number) {
  if (status === 401) return new GoogleBusinessError("Google a refusé la connexion. Reconnecte le compte LBMedia.", 401, "reconnect");
  if (status === 403) return new GoogleBusinessError("Google refuse l’accès. Vérifie le rôle sur la fiche et l’activation des API dans Google Cloud.", 403);
  if (status === 404) return new GoogleBusinessError("Google ne trouve pas la fiche ou la publication configurée.", 404);
  if (status === 429) return new GoogleBusinessError("Quota Google Business atteint. Vérifie les quotas Google Cloud.", 429);
  return new GoogleBusinessError(`Google Business a retourné HTTP ${status}.`, status >= 400 && status < 600 ? status : 502);
}
