import { deliveryLocks, facebookEnvironmentBlock } from "@/lib/delivery-locks";
import { scheduledBlock } from "@/lib/delivery-status";
import Link from "next/link";
import {
  notFound,
  redirect,
} from "next/navigation";
import { revalidatePath } from "next/cache";

import DeletePublicationButton from "@/components/news/DeletePublicationButton";
import PublicationEditor from "@/components/news/PublicationEditor";

import type {
  Publication,
  PublicationChannel,
} from "@/lib/news";

import { supabaseAdmin } from "@/lib/supabase-admin";

export const dynamic =
  "force-dynamic";

type PublicationPageProps = {
  params: Promise<{
    id: string;
  }>;
};

const channelLabels: Record<
  PublicationChannel,
  string
> = {
  website:
    "Actualité / WordPress",
  brevo: "Brevo",
  google_business:
    "Google Business",
  linkedin: "LinkedIn",
  facebook: "Facebook",
};

const statusLabels: Record<Publication["status"], string> = {
  draft: "Brouillon",
  ready: "Prêt",
  scheduled: "Programmé",
  published: "Publié",
  failed: "Échec",
};

export default async function PublicationPage({
  params,
}: PublicationPageProps) {
  const { id } =
    await params;

  const {
    data,
    error,
  } = await supabaseAdmin
    .from("publications")
    .select("*")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    throw new Error(
      `Impossible de charger la publication : ${error.message}`
    );
  }

  if (!data) {
    notFound();
  }

  const locks = deliveryLocks();
  const publication =
    data as Publication;
  const source = publication.source_publication_id
    ? await supabaseAdmin.from("publications").select("news_id").eq("id", publication.source_publication_id).maybeSingle()
    : null;

  if (
    publication.news_id
  ) {
    redirect(
      `/news/${publication.news_id}`
    );
  }

  if (
    publication.channel ===
    "website"
  ) {
    throw new Error(
      "Une publication WordPress doit être rattachée à une actualité."
    );
  }

  // Une même idée éditoriale peut avoir plusieurs brouillons,
  // chacun conservant son propre statut et ses actions.
  let linkedPublications: Pick<
    Publication,
    "id" | "channel" | "status" | "brevo_send_approved_at" | "google_business_delivery"
  >[] = [];

  if (publication.group_id) {
    const { data: linkedData, error: linkedError } =
      await supabaseAdmin
        .from("publications")
        .select("id, channel, status, google_business_delivery, brevo_send_approved_at")
        .eq("group_id", publication.group_id)
        .is("news_id", null);

    if (linkedError) {
      throw new Error(
        `Impossible de charger les supports associés : ${linkedError.message}`
      );
    }

    linkedPublications = (linkedData ?? []) as Pick<
      Publication,
      "id" | "channel" | "status" | "brevo_send_approved_at" | "google_business_delivery"
    >[];
  }

  async function deletePublication() {
    "use server";

    const {
      data: publicationToDelete,
      error: loadError,
    } = await supabaseAdmin
      .from("publications")
      .select("id, news_id")
      .eq("id", id)
      .maybeSingle();

    if (loadError) {
      throw new Error(
        `Impossible de vérifier la publication : ${loadError.message}`
      );
    }

    if (!publicationToDelete) {
      redirect("/news");
    }

    if (
      publicationToDelete.news_id
    ) {
      throw new Error(
        "Cette publication est rattachée à une actualité et ne peut pas être supprimée depuis cette page."
      );
    }

    const {
      error: deleteError,
    } = await supabaseAdmin
      .from("publications")
      .delete()
      .eq("id", id);

    if (deleteError) {
      throw new Error(
        `Impossible de supprimer la publication : ${deleteError.message}`
      );
    }

    revalidatePath("/");
    revalidatePath("/news");
    revalidatePath("/planning");

    redirect("/news");
  }

  return (
    <main className="min-h-screen bg-slate-50">
      <div className="mx-auto max-w-4xl px-6 py-10">
        <Link
          href="/"
          className="text-sm font-semibold text-slate-600 transition hover:text-slate-950"
        >
          ← Retour au pilotage
        </Link>

        <div className="mt-6">
          <p className="text-sm font-medium uppercase tracking-[0.18em] text-slate-500">
            LBMedia Office
          </p>

          <div className="mt-2 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h1 className="text-3xl font-semibold tracking-tight text-slate-950">
                {publication.source_publication_id ? "Relance" : "Publication"}{" "}
                {
                  channelLabels[
                    publication.channel
                  ]
                }
              </h1>

              <p className="mt-2 text-sm leading-6 text-slate-600">
                {source?.data?.news_id ? (
                  <Link className="font-semibold text-sky-700 underline" href={"/news/" + source.data.news_id + "?channel=linkedin"}>
                    Revenir à l’actualité source
                  </Link>
                ) : "Publication indépendante. Pénélope peut la rédiger, puis tu peux la valider et la planifier comme les autres contenus."}
              </p>
            </div>

            <DeletePublicationButton
              action={
                deletePublication
              }
            />
          </div>
        </div>

        {linkedPublications.length > 1 ? (
          <section
            aria-label="Déclinaisons de cette publication"
            className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
          >
            <h2 className="text-base font-semibold text-slate-950">
              Supports associés
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Ces brouillons partagent le même sujet. Chaque support
              possède son propre texte, son statut et sa programmation.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {linkedPublications.map((item) => {
                const isCurrent = item.id === publication.id;
                return (
                  <Link
                    key={item.id}
                    href={`/publications/${item.id}`}
                    aria-current={isCurrent ? "page" : undefined}
                    className={`rounded-xl border px-4 py-2.5 text-sm font-semibold transition ${
                      isCurrent
                        ? "border-blue-600 bg-blue-50 text-blue-800"
                        : "border-slate-200 bg-white text-slate-700 hover:border-blue-300 hover:bg-slate-50"
                    }`}
                  >
                    {channelLabels[item.channel]} · {scheduledBlock(item, locks) ? "Bloquée" : statusLabels[item.status]}
                    {isCurrent ? " (actuel)" : ""}
                  </Link>
                );
              })}
            </div>
            <p className="mt-3 text-xs text-slate-500">
              La suppression depuis cette page ne concerne que le brouillon affiché.
            </p>
          </section>
        ) : null}

        <div className="mt-8">
          <PublicationEditor
            locks={locks}
            facebookManualBlock={facebookEnvironmentBlock()}
            publication={
              publication
            }
            label={
              channelLabels[
                publication.channel
              ]
            }
          />
        </div>
      </div>
    </main>
  );
}