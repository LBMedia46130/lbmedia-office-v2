import {
  GoogleBusinessError, googleBusinessParent, googleBusinessHttpError, googleBusinessRequest, googleBusinessToken,
  googleInformationUrl, googlePostsUrl, googleTokenIsFresh, readGoogleCredentials,
} from "@/lib/google-business-api";

export async function GET() {
  try {
    if (!process.env.GOOGLE_BUSINESS_CLIENT_ID || !process.env.GOOGLE_BUSINESS_CLIENT_SECRET || !process.env.GOOGLE_BUSINESS_REDIRECT_URI) {
      return Response.json({ state: "configuration", message: "La configuration OAuth de Google Business est incomplète." });
    }
    googleBusinessParent();
    const row = await readGoogleCredentials();
    if (!row) return Response.json({ state: "reconnect", message: "Connecte le compte Google Business de LBMedia." });
    if (!row.refresh_token) return Response.json({ state: "reconnect", message: "Reconnecte le compte LBMedia pour autoriser l’accès hors ligne." });
    return Response.json(googleTokenIsFresh(row)
      ? { state: "saved", message: "Connexion enregistrée. Vérifie l’accès à la fiche LBMedia." }
      : { state: "refresh", message: "Jeton expiré. Vérifie la connexion pour renouveler l’accès à la fiche LBMedia." });
  } catch (error) {
    return Response.json({ state: "configuration", message: error instanceof GoogleBusinessError ? error.message : "Connexion Google Business indisponible." });
  }
}

export async function POST() {
  try {
    const parent = googleBusinessParent();
    const token = await googleBusinessToken();
    const locationPath = parent.slice(parent.indexOf("/locations/"));
    const [location, posts] = await Promise.all([
      googleBusinessRequest(googleInformationUrl + locationPath + "?readMask=name,title,metadata", token),
      googleBusinessRequest(googlePostsUrl + "/" + parent + "/localPosts?pageSize=1", token),
    ]);
    if (!location.ok || !posts.ok) throw googleBusinessHttpError(!location.ok ? location.status : posts.status);
    const profile = await location.json();
    if (profile.metadata?.hasVoiceOfMerchant === false) {
      return Response.json({ state: "check", message: "La fiche est accessible. Vérifie son état dans Google Business Profile avant de publier." });
    }
    return Response.json({ state: "verified", message: "Accès à la fiche et aux publications Google confirmé.", title: profile.title });
  } catch (error) {
    return Response.json({
      state: error instanceof GoogleBusinessError && error.code === "reconnect" ? "reconnect" : "check",
      message: error instanceof GoogleBusinessError ? error.message : "Impossible de vérifier l’accès à Google Business.",
    });
  }
}
