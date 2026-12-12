import OpenAI from "openai";
import { openAIModels, unavailableOpenAIModel } from "@/lib/openai-models";
import { NextResponse } from "next/server";

import { readVisualRequest, storePublicationVisual, VisualInputError, visualSubjectDirection } from "@/lib/publication-visuals";
import { supabaseAdmin } from "@/lib/supabase-admin";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

const visualSceneDirections = [
  "une scène de terrain dans une entreprise locale, un commerce, un atelier ou un environnement professionnel réel, avec une activité crédible directement liée au sujet",
  "une interaction naturelle entre deux ou trois professionnels ou entre un professionnel et un client, dans une situation concrète directement liée au sujet",
  "une composition éditoriale centrée sur une action métier, des mains en action, des documents, des objets ou des éléments professionnels ayant un rapport direct avec le sujet",
  "une scène professionnelle en plan large montrant un véritable environnement de travail ou commercial, avec de la profondeur et plusieurs niveaux de lecture",
  "une scène extérieure ou semi-extérieure liée à une entreprise locale, un commerce, une vitrine, une activité ou un parcours client",
  "une composition principalement construite autour d'objets, de matières, de documents et d'éléments professionnels spécifiques au sujet, sans personnage principal",
  "une situation de réflexion ou de décision montrée par une scène collective ou un échange professionnel concret, sans personne seule face à un écran",
  "une métaphore visuelle crédible du problème ou de la décision évoquée dans l'article, intégrée dans un environnement professionnel cohérent",
];

const visualFramings = [
  "plan large avec environnement visible et profondeur",
  "plan moyen naturel avec une composition éditoriale travaillée",
  "cadrage légèrement décentré avec le sujet principal placé sur un tiers de l'image",
  "vue immersive avec premier plan, plan intermédiaire et arrière-plan",
  "cadrage rapproché sur une action, des mains, des documents ou des détails métier",
  "composition panoramique laissant respirer la scène",
];

const humanDirections = [
  "la présence humaine est possible mais ne doit pas être le sujet automatique de l'image",
  "privilégier une scène sans personnage principal lorsque l'idée peut être exprimée plus précisément par une situation, un lieu ou une action",
  "si des personnes apparaissent, privilégier une interaction réelle entre plusieurs personnes plutôt qu'une personne seule",
  "utiliser éventuellement une présence humaine partielle ou secondaire : mains, silhouettes, personnes de dos ou personnages en arrière-plan",
  "éviter les poses face caméra ; les personnes doivent sembler réellement occupées par une activité liée au sujet",
];

function getRandomItem<T>(
  items: T[]
): T {
  return items[
    Math.floor(
      Math.random() * items.length
    )
  ];
}

export async function POST(
  request: Request,
  context: RouteContext
) {
  const { id } =
    await context.params;

  try {
    const input = await readVisualRequest(request);
    const {
      data: news,
      error: newsError,
    } = await supabaseAdmin
      .from("news")
      .select(
        "id, title, content, image_url, updated_at"
      )
      .eq("id", id)
      .maybeSingle();

    if (newsError) {
      throw new Error(
        newsError.message
      );
    }

    if (!news) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Actualité introuvable.",
        },
        {
          status: 404,
        }
      );
    }

    if (
      !input.image && !news.title?.trim()
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Le titre est obligatoire avant de générer le visuel.",
        },
        {
          status: 400,
        }
      );
    }

    if (
      !input.image && !news.content?.trim()
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "L’article doit être rédigé avant de générer son visuel.",
        },
        {
          status: 400,
        }
      );
    }

    let image = input.image;
    if (!image) {
      const apiKey = process.env.OPENAI_API_KEY;
      if (!apiKey) return NextResponse.json({ success: false, message: "La clé API OpenAI n’est pas configurée." }, { status: 500 });

    const articleExcerpt =
      (news.content ?? "")
        .trim()
        .replace(/\s+/g, " ")
        .slice(0, 2200);

    const sceneDirection =
      getRandomItem(
        visualSceneDirections
      );

    const framingDirection =
      getRandomItem(
        visualFramings
      );

    const humanDirection =
      getRandomItem(
        humanDirections
      );

    const prompt = `
Créer UNE ILLUSTRATION ÉDITORIALE HORIZONTALE pour accompagner un article du site LBMedia.

SUJET DE L'ARTICLE :
${news.title?.trim()}

${visualSubjectDirection(input.instructions)}

CONTENU DE RÉFÉRENCE :
${articleExcerpt}

OBJECTIF :

Comprendre d'abord l'idée centrale de l'article.

Imaginer ensuite UNE situation visuelle précise qui représente cette idée.

Ne pas simplement illustrer les mots-clés.
Ne pas créer une scène professionnelle générique.

La scène doit avoir un rapport évident avec le problème, la décision, l'action ou la situation concrète abordée dans l'article.

DIRECTION VISUELLE POUR CETTE GÉNÉRATION :

- ${sceneDirection};
- ${framingDirection};
- ${humanDirection}.

STYLE VISUEL LBMEDIA PAR DÉFAUT (sauf consigne explicite sur le style) :

Créer une ILLUSTRATION NUMÉRIQUE ÉDITORIALE CONTEMPORAINE.

Le résultat doit être clairement identifiable comme une illustration créée pour un article de magazine ou un média professionnel.

CE N'EST PAS UNE PHOTOGRAPHIE.

Ne pas rechercher le photoréalisme.
Ne pas imiter une photographie professionnelle.
Ne pas imiter une banque d'images.
Ne pas produire un rendu de reportage photographique.

Le style doit associer :

- une représentation figurative et immédiatement compréhensible ;
- des personnages et objets reconnaissables mais volontairement stylisés ;
- des formes légèrement simplifiées ;
- des volumes doux et dessinés ;
- des matières et textures illustrées ;
- des contours subtils lorsque cela améliore la lisibilité ;
- une lumière graphique et éditoriale ;
- une profondeur construite par l'illustration ;
- une composition élégante proche d'une illustration de presse ou de magazine ;
- un niveau de détail intermédiaire : suffisamment riche pour être professionnel, suffisamment stylisé pour ne jamais ressembler à une photo.

La stylisation doit être immédiatement perceptible.

Les personnages ne doivent pas avoir une peau, des cheveux ou des vêtements reproduits avec un niveau de détail photographique.

Les lieux ne doivent pas donner l'impression d'avoir été photographiés.

Les ombres, matières, lumières et volumes doivent conserver une interprétation graphique.

Le résultat doit être adulte, élégant et professionnel.

NE PAS BASCULER VERS :

- le cartoon enfantin ;
- la bande dessinée ;
- le dessin humoristique ;
- l'illustration vectorielle plate ;
- les personnages corporate simplistes ;
- l'esthétique SaaS ;
- les pictogrammes ;
- la 3D plastique ;
- le rendu jouet ;
- le collage ;
- l'aquarelle traditionnelle ;
- la peinture classique.

IDENTITÉ VISUELLE LBMEDIA :

Les visuels doivent pouvoir être reconnus comme appartenant à une même collection éditoriale LBMedia.

Conserver d'une génération à l'autre :

- le même degré de stylisation ;
- une sophistication graphique comparable ;
- des compositions éditoriales modernes ;
- une ambiance professionnelle mais accessible ;
- une palette cohérente ;
- une utilisation récurrente et subtile des couleurs LBMedia.

La palette privilégie :

- bleu nuit profond ;
- bleu soutenu ;
- cyan / bleu lumineux ;
- blanc et tons clairs ;
- quelques couleurs naturelles complémentaires nécessaires à la scène.

Les couleurs LBMedia doivent structurer ou ponctuer l'image sans appliquer un filtre bleu uniforme.

Chaque illustration doit cependant rester différente dans son sujet, son environnement, son cadrage et sa composition.

DIVERSITÉ ÉDITORIALE :

Les illustrations LBMedia doivent former une collection variée tout en conservant cette même famille graphique.

Chaque article doit pouvoir avoir son propre univers visuel en fonction de son sujet.

Avant de composer l'image, identifier mentalement :

1. quel est le problème concret traité par l'article ;
2. quelle situation pourrait représenter visuellement ce problème ;
3. quels éléments permettraient de comprendre cette situation sans aucun texte.

Choisir cette situation plutôt qu'une représentation générique du travail de bureau.

ÉVITER EN PARTICULIER :

- une personne seule devant un ordinateur portable ;
- une personne qui regarde ou manipule simplement un smartphone ;
- un professionnel pensif devant son écran ;
- deux personnes regardant ensemble un ordinateur ou un téléphone sans autre action significative ;
- un portrait générique dans un bureau ;
- la composition classique personnage + laptop + tasse ;
- la composition personnage + smartphone + laptop ;
- les réunions génériques autour d'un ordinateur ;
- les scènes interchangeables de coworking ;
- les décors de bureau sans rapport précis avec l'article ;
- l'esthétique de photographie corporate de banque d'images ;
- le photoréalisme ;
- l'hyperréalisme ;
- les textures photographiques ;
- l'effet reportage photo ;
- les éclairages cinématographiques hyperréalistes ;
- la profondeur de champ photographique artificielle.

Un ordinateur ou un smartphone peut apparaître comme élément secondaire si la scène l'exige réellement, mais il ne doit pas constituer automatiquement le centre de l'image.

DIRECTION ARTISTIQUE :

- créer une véritable scène éditoriale illustrée ;
- rendu moderne, professionnel, élégant et clairement stylisé ;
- environnement cohérent avec le sujet ;

- le décor doit illustrer l’action traitée, indépendamment du métier du lecteur ;
- composition suffisamment riche mais aérée ;
- profondeur, perspective et véritable mise en scène ;
- 4 à 6 éléments visuels cohérents maximum ;
- faire comprendre l'idée principale par la scène ;
- utiliser les couleurs LBMedia comme accents et éléments de cohérence visuelle ;
- conserver quelques couleurs naturelles complémentaires afin que l'image reste vivante ;
- lumière douce interprétée graphiquement ;
- contrastes élégants ;
- détails riches mais simplifiés par l'illustration ;
- image adaptée au site d'une agence de communication ;
- suffisamment de personnalité pour attirer l'œil dans une page d'actualité ;
- éviter le rendu publicitaire artificiel ;
- éviter absolument le rendu photographique ;
- éviter absolument le rendu jouet, plastique, cartoon, pictogrammes 3D ou illustration SaaS ;
- éviter les compositions minimalistes constituées de quelques objets isolés sur un fond vide.

INTERDICTIONS ABSOLUES :

- AUCUN TEXTE ;
- AUCUNE LETTRE ;
- AUCUN MOT ;
- AUCUN CHIFFRE ;
- AUCUNE TYPOGRAPHIE ;
- AUCUN TITRE ;
- AUCUN SLOGAN ;
- AUCUNE LISTE ;
- AUCUNE INFOGRAPHIE ;
- AUCUN CALENDRIER ;
- AUCUN TABLEAU ;
- AUCUN GRAPHIQUE ;
- AUCUNE CARTE AVEC DU TEXTE ;
- AUCUNE INTERFACE UTILISATEUR ;
- AUCUN FAUX SITE INTERNET ;
- AUCUN ÉCRAN REMPLI D'ÉLÉMENTS ;
- AUCUN LOGO ;
- AUCUNE MARQUE ;
- AUCUN FILIGRANE ;
- AUCUN WIREFRAME ;
- AUCUNE MAQUETTE D'INTERFACE ;
- AUCUN SCHÉMA DE PAGE WEB ;
- AUCUN DESSIN D'INTERFACE SUR PAPIER ;
- AUCUNE CASE À COCHER ;
- AUCUNE COCHE ;
- AUCUN POINT D'INTERROGATION ;
- AUCUN SYMBOLE GRAPHIQUE ;
- AUCUN DIAGRAMME ;
- AUCUN SCHÉMA FONCTIONNEL ;
- éviter les accumulations d'icônes ;
- éviter les compositions en plusieurs panneaux ;
- si des documents, carnets ou feuilles apparaissent dans la scène, ils doivent rester vierges ou présenter uniquement des formes abstraites non interprétables.

IMPORTANT POUR LES DOCUMENTS ET OBJETS :

Un écran peut être au premier plan si son rôle permet d’identifier l’action numérique. Utilise des formes abstraites pour suggérer cette action, sans reproduire une interface ou afficher du texte lisible.

Le résultat doit être une véritable ILLUSTRATION ÉDITORIALE.

Elle doit donner envie de lire l'article et représenter UNE idée forte issue du contenu, plutôt que chercher à résumer l'ensemble de l'article.

Format horizontal.
Composition équilibrée.
Image suffisamment riche mais aérée.
Facilement recadrable.

IMPORTANT :

Le concept de l'image doit être choisi à partir du contenu réel de l'article.

Ne pas utiliser une scène de bureau générique comme solution par défaut.

Applique les instructions personnalisées de style lorsqu’elles sont présentes. Sans consigne, conserve le style d’illustration numérique éditoriale LBMedia.
`.trim();

      const result = await new OpenAI({ apiKey }).images.generate({
        model: openAIModels.image, prompt, size: "1536x1024", quality: "medium",
      });
      const base64 = result.data?.[0]?.b64_json;
      if (!base64) throw new Error("OpenAI n’a retourné aucun visuel exploitable.");
      image = { bytes: Buffer.from(base64, "base64"), mime: "image/png", kind: "png" };
    }

    const imageUrl = await storePublicationVisual(id, image);
    const { data: updatedNews, error: updateError } = await supabaseAdmin.rpc("update_news_shared_visual", {
      p_news_id: id, p_expected_updated_at: news.updated_at, p_image_url: imageUrl,
    });
    if (updateError || !updatedNews) {
      const code = updateError?.message ?? "";
      const messages: Record<string, string> = {
        NEWS_VISUAL_STALE: "L’actualité a changé pendant la préparation du visuel. Recharge la fiche puis réessaie.",
        NEWS_VISUAL_BUSY: "Une diffusion Facebook vient d’être tentée. Vérifie son résultat avant de remplacer le visuel.",
        NEWS_VISUAL_BREVO: "Une campagne Brevo existe déjà pour cette actualité. Vérifie ce brouillon avant de remplacer le visuel commun.",
        LI_DISABLED: "Le parcours LinkedIn est suspendu. Le visuel commun ne peut pas être remplacé.",
        LI_VISUAL_LOCKED: "Le visuel est verrouillé par une diffusion LinkedIn.",
        LI_ATTEMPT_IN_PROGRESS: "Vérifie le résultat de la diffusion LinkedIn avant de remplacer le visuel.",
      };
      return NextResponse.json({ success: false, message: messages[code] ??
        "Le nouveau visuel n’a pas pu être appliqué aux supports." }, { status: messages[code] ? 409 : 500 });
    }
    return NextResponse.json({
      success: true, image_url: imageUrl, news: updatedNews,
      message: input.image ? "Visuel importé et synchronisé." : "Visuel généré et synchronisé.",
    });
  } catch (error) {
    const unavailable = unavailableOpenAIModel(error, openAIModels.image);
    if (unavailable) return unavailable;
    if (error instanceof VisualInputError) return NextResponse.json({ success: false, message: error.message }, { status: 400 });
    console.error(
      "Visual generation error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          "Le visuel n’a pas pu être préparé. Le visuel actuel est conservé.",
      },
      {
        status: 500,
      }
    );
  }
}
