import "server-only";

export const openAIModels = {
  editorial: "gpt-6.1-terra",
  followUp: "gpt-6-luna",
  image: "gpt-image-2",
} as const;

export function unavailableOpenAIModel(error: unknown, model: string) {
  if (!error || typeof error !== "object") return null;

  const { status, code } = error as { status?: number; code?: string };
  if (status !== 404 && code !== "model_not_found" && code !== "model_deprecated" && code !== "model_not_available") {
    return null;
  }

  console.error("OpenAI model unavailable", { model, status, code });
  const message = model === openAIModels.image
    ? "Le modèle OpenAI utilisé pour les visuels est indisponible. Réessaie plus tard."
    : "Le modèle de rédaction ou d’analyse d’OpenAI est indisponible. Réessaie plus tard.";

  return Response.json({ success: false, message }, { status: 502 });
}
