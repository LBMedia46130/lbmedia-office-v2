import { composeCommercialEmail, type SignatureVariant } from "@/lib/email-signature";

export default function CommercialEmailPreview({ body, variant }: {
  body: string;
  variant?: SignatureVariant;
}) {
  const { fragment } = composeCommercialEmail(body, "preview", variant);
  if (!fragment) return <p>Le contenu du message apparaîtra ici.</p>;
  // Seul le gabarit interne est HTML. Le corps est échappé par le compositeur.
  return <div className="min-w-0 rounded-xl bg-white p-3 sm:p-6"
    dangerouslySetInnerHTML={{ __html: fragment }} />;
}
