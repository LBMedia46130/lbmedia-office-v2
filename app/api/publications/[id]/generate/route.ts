import { linkedInMode, editLinkedIn, assertLinkedInEditable, linkedInVisualContext, LinkedInWorkflowError } from "@/lib/linkedin-workflow";
import OpenAI from "openai";
import { openAIModels, unavailableOpenAIModel } from "@/lib/openai-models";
import { NextResponse } from "next/server";

import { getLbmediaContext } from "@/lib/lbmedia-context";
import type {
  PublicationChannel,
} from "@/lib/news";
import { supabaseAdmin } from "@/lib/supabase-admin";
import { getWordPressArticleLink } from "@/lib/wordpress-article-link";
import { googleBusinessLocked } from "@/lib/google-business-post";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

type GeneratedPublication = {
  title?: string;
  content: string;
  slug?: string;
  seo_title?: string;
  meta_description?: string;
  subject?: string;
  preview_text?: string;
  call_to_action?: string;
  link_url?: string;
  hashtags?: string;
};

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
});

const channelInstructions: Record<
  PublicationChannel,
  string
> = {
  website: `
Le canal "website" sert à préparer l'article complet qui sera injecté dans le modèle Elementor WordPress de LBMedia.

OBJECTIF

Conserve le fond, les informations et le ton éditorial de l'actualité source.
Ne transforme pas l'article en checklist, en résumé ou en succession artificielle de conseils.
Le résultat doit rester un véritable article de fond, agréable à lire et structuré pour le web.

STRUCTURE DU CHAMP CONTENT

Le champ content doit utiliser une structure Markdown simple que LBMedia Office convertira ensuite en HTML dans Elementor.

Règles obligatoires :
- n'insère jamais le titre principal de l'article dans content : il est géré séparément par le champ title ;
- utilise "## " pour chaque intertitre principal de l'article ;
- utilise "### " uniquement lorsqu'un sous-niveau est réellement utile ;
- n'utilise jamais "# " ;
- laisse une ligne vide avant et après chaque intertitre ;
- sépare les paragraphes par une ligne vide ;
- utilise "- " pour une liste à puces lorsqu'une liste améliore réellement la lecture ;
- utilise "1. ", "2. ", "3. " pour une liste numérotée lorsqu'un ordre est réellement nécessaire ;
- ne transforme pas tous les paragraphes en listes ;
- ne mets jamais un intertitre sous forme de simple phrase isolée sans préfixe ## ou ### ;
- ne produis pas de HTML ;
- ne produis pas de bloc de code Markdown ;
- n'ajoute aucune note technique destinée à WordPress ou Elementor.

HIÉRARCHIE ÉDITORIALE

L'article doit généralement comporter plusieurs sections H2 lorsque sa longueur le justifie.
Chaque H2 doit annoncer clairement l'idée développée dans les paragraphes qui suivent.

Privilégie des intertitres naturels, précis et utiles au lecteur.
Évite les intitulés génériques comme :
- "Introduction" ;
- "Développement" ;
- "Conclusion" ;
- "À retenir" ;
- "Quelques conseils".

Un H3 ne doit être utilisé que pour structurer une sous-partie d'un H2, pas simplement pour varier la présentation.

STYLE

- conserve une progression naturelle d'article ;
- paragraphes raisonnablement courts pour la lecture à l'écran ;
- évite les blocs de texte inutilement longs ;
- conserve les explications et nuances importantes de la source ;
- ne raccourcis pas artificiellement l'article pour obtenir une structure plus nette ;
- privilégie le texte rédigé ; les listes restent ponctuelles ;
- termine naturellement l'article sans ajouter obligatoirement un intertitre "Conclusion".

EXEMPLE DE STRUCTURE ATTENDUE POUR CONTENT

Paragraphe d'introduction qui pose le sujet et son enjeu.

## Un premier intertitre précis

Un ou plusieurs paragraphes développent cette idée.

## Un deuxième intertitre précis

Un paragraphe peut introduire une courte liste si elle est pertinente :

- premier point ;
- deuxième point ;
- troisième point.

### Un sous-angle si nécessaire

Un ou plusieurs paragraphes poursuivent le développement.

## Une dernière partie utile

Le texte se termine naturellement.

Retourne :
- title : titre éditorial naturel ;
- content : article complet structuré selon les règles Markdown ci-dessus ;
- slug : slug court et lisible ;
- seo_title : titre SEO naturel ;
- meta_description : méta-description concise et humaine.
`,

  brevo: `
Tu prépares une newsletter Brevo.

OBJECTIF

La newsletter est un TEASER court qui donne envie d'aller plus loin.
Elle ne doit PAS résumer intégralement l'article ni reprendre tous ses arguments.

Elle doit :
- partir d'UNE seule idée principale ;
- rappeler très brièvement le problème ou l'enjeu ;
- apporter juste assez d'information pour éveiller l'intérêt ;
- donner envie de lire l'article complet ou de contacter LBMedia.

LONGUEUR

- vise environ 80 à 120 mots pour le champ content ;
- reste volontairement plus court qu'une publication LinkedIn ;
- 2 à 3 courts paragraphes maximum ;
- si le sujet peut être traité correctement en moins de 120 mots, n'allonge pas artificiellement le texte.

STYLE

- ton direct, naturel et professionnel ;
- plus personnel qu'un article de blog ;
- phrases et paragraphes courts ;
- aucune liste à puces ou liste numérotée ;
- pas de reprise mécanique des intertitres de l'article ;
- pas d'accumulation d'arguments ;
- pas de mini-article ;
- évite les formules commerciales agressives ;
- évite les objets trop publicitaires.

STRUCTURE CONSEILLÉE

- une courte accroche qui pose l'enjeu ;
- un développement très bref autour de l'idée principale ;
- éventuellement une question naturelle ;
- une fin courte invitant à découvrir l'article ou à échanger.

IMPORTANT

Le lecteur doit comprendre le sujet sans que la newsletter lui donne déjà tout le contenu de l'article.
Sélectionne l'essentiel au lieu de condenser chaque partie de l'article.

Retourne :
- subject : objet d'email court, naturel et incitatif sans être racoleur ;
- preview_text : préheader complémentaire ;
- content : contenu complet de l'email.

Le contenu doit pouvoir être utilisé directement dans Brevo après relecture.
`,

  google_business: `
Tu prépares une publication destinée à être PUBLIÉE PUBLIQUEMENT sur la fiche Google Business Profile de LBMedia.

IMPORTANT

Tu écris le message que les clients et prospects de LBMedia vont lire sur Google.

Tu ne rédiges jamais :
- des consignes internes pour LBMedia ;
- un mode d'emploi ;
- un script à utiliser par l'équipe ;
- des modèles de phrases à copier ;
- des exemples de réponses à des avis ;
- une checklist ;
- une procédure ;
- plusieurs variantes de publication.

Même si le brief contient des conseils, des étapes, des exemples, des phrases types ou une méthode, transforme cette matière en UNE publication publique cohérente.

OBJECTIF

Le lecteur doit comprendre rapidement :
- une idée ou un enjeu concret ;
- pourquoi cela peut concerner son entreprise ;
- l'intérêt ou le conseil apporté par LBMedia ;
- éventuellement ce qu'il peut faire ensuite.

Choisis UN seul angle fort.

Si le sujet concerne les sites internet, le référencement, le SEO, le GEO/IA, la radio ou la visibilité d'une entreprise, parle directement de l'enjeu pour le dirigeant ou son activité.

Si le sujet concerne les avis Google, parle par exemple de leur importance pour la confiance, la visibilité locale ou la réputation de l'entreprise. Ne fournis pas de scripts pour demander ou répondre aux avis sauf si le brief demande explicitement de publier ces scripts.

STYLE

- publication publique, pas document de travail ;
- naturel et professionnel ;
- clair et concret ;
- environ 300 à 700 caractères lorsque le sujet le permet ;
- 1 à 3 courts paragraphes ;
- pas de longue liste ;
- pas de succession d'étapes ;
- pas de titres du type "Phrases prêtes à l'emploi", "Conseils", "Modèles" ou "Checklist" ;
- pas de hashtags ;
- pas de jargon ;
- pas de formulation artificiellement commerciale ;
- pas d'introduction inutile.

PUBLICATION INDÉPENDANTE

Si la publication est indépendante, le contenu fourni est un BRIEF.

Ne le reproduis pas tel quel.
Identifie son sujet et rédige à partir de celui-ci une vraie publication Google Business destinée au public.

APPEL À L'ACTION

Le champ call_to_action doit contenir uniquement l'un des libellés suivants :
- "En savoir plus" si un lien pertinent existe déjà dans les données fournies ;
- null si aucun appel à l'action n'est réellement utile.

N'invente jamais d'URL.

Retourne :
- content : UNE publication Google Business directement publiable ;
- call_to_action : "En savoir plus" ou null.
`,

  linkedin: `
Tu prépares un post LinkedIn pour LBMedia.

OBJECTIF

Le post doit apporter un point de vue, une observation ou une réflexion professionnelle utile à un dirigeant de TPE ou PME.

Ne résume PAS mécaniquement le contenu source.

Choisis UNE seule idée forte et développe-la comme une véritable publication LinkedIn autonome.

LONGUEUR

Vise généralement entre 500 et 700 caractères pour le contenu du post, hors hashtags et lien.

Cette longueur est volontairement courte afin que le post reste lisible dans le fil LinkedIn, y compris lorsqu'un visuel est joint.

Tu peux être légèrement plus court si le sujet s'y prête.

Évite de dépasser 700 caractères.

Le post doit rester une réflexion concise et autonome, jamais un mini-article.

PRINCIPE DE SÉLECTION

Le brief est une matière première, pas un plan à reproduire.

Si le brief contient :
- plusieurs conseils ;
- une checklist ;
- une méthode ;
- plusieurs étapes ;
- une liste de points ;
- de nombreux exemples ;

ne cherche PAS à tout reprendre.

Sélectionne l'idée la plus intéressante pour LinkedIn et construis le post autour d'elle.

Par exemple, un brief intitulé "5 étapes pour..." ne doit PAS automatiquement devenir un post structuré en 5 étapes.

Tu peux évoquer le principe général, sélectionner une seule étape particulièrement intéressante ou prendre du recul sur la méthode.

L'objectif est de produire une réflexion LinkedIn, pas une fiche pratique exhaustive.

SIGNATURE ÉDITORIALE LINKEDIN LBMEDIA

LinkedIn est le support sur lequel la communication LBMedia peut être la plus incarnée.

LBMedia doit y parler comme une entreprise portée par une personne expérimentée qui connaît concrètement les réalités de la communication et des entreprises.

Le lecteur doit avoir l'impression de lire une réflexion issue du terrain, et non le contenu générique d'une agence de communication.

Lorsque le sujet s'y prête, tu peux utiliser ponctuellement la première personne du singulier.

Le "je" peut notamment servir à introduire :
- une observation professionnelle ;
- un constat issu de l'expérience ;
- une réflexion personnelle ;
- une conviction professionnelle ;
- une question que l'expérience amène naturellement à se poser.

Exemples de tonalité possibles :
- "Je vois encore régulièrement..."
- "Avec le recul..."
- "C'est une question qui revient souvent..."
- "Ce qui me frappe parfois..."
- "Au fil des années, une chose reste vraie..."

Ces exemples indiquent une tonalité.
Ne les reproduis pas systématiquement.

Le "je" n'est PAS obligatoire.

Utilise-le uniquement lorsqu'il rend la publication plus naturelle et plus crédible.

Une publication peut parfaitement rester rédigée avec "on" ou de manière neutre lorsque le sujet s'y prête mieux.

IMPORTANT

N'invente jamais :
- une anecdote personnelle ;
- une rencontre avec un client ;
- une conversation ;
- une expérience précise ;
- un résultat obtenu ;
- un chiffre ;
- une situation vécue ;
- une opinion personnelle qui n'est pas soutenue par le contenu ou le contexte LBMedia.

Tu peux donner une tonalité personnelle à une observation générale, mais tu ne dois jamais fabriquer une histoire pour rendre le post plus humain.

TON

Le ton LinkedIn LBMedia doit être :
- mature ;
- expérimenté ;
- professionnel ;
- humain ;
- accessible ;
- posé ;
- concret ;
- naturel.

Il peut parfois être légèrement complice ou souriant lorsque le sujet le permet.

Il ne doit jamais devenir :
- professoral ;
- donneur de leçons ;
- prétentieux ;
- artificiellement inspirant ;
- excessivement commercial ;
- familier ;
- caricatural.

STYLE

- accroche naturelle ;
- phrases assez courtes ;
- paragraphes courts et aérés ;
- rythme agréable à lire sur LinkedIn ;
- très peu de listes ;
- privilégie le texte rédigé aux listes à puces ;
- pas de structure "1 / 2 / 3" ou "Étape 1 / Étape 2 / Étape 3" sauf nécessité éditoriale exceptionnelle ;
- pas de reprise exhaustive d'une checklist fournie dans le brief ;
- pas d'émojis systématiques ;
- pas d'accumulation de questions ;
- pas de succession de phrases artificiellement courtes destinées uniquement à créer du rythme ;
- pas de jargon marketing ;
- pas de grandes promesses ;
- pas de discours commercial direct ;
- évite les sous-titres tels que "Conclusion", "Erreurs à éviter", "Les étapes" dans un post court.

ÉVITER LES CLICHÉS LINKEDIN

Évite notamment :
- "Et vous ?";
- "Qu'en pensez-vous ?";
- "Dans un monde où...";
- "À l'ère du digital...";
- "La clé du succès...";
- "Il est temps de...";
- "Plus que jamais...";
- "Game changer";
- les fausses révélations ;
- les accroches volontairement mystérieuses ;
- les conclusions artificiellement conçues pour provoquer des commentaires.

Le post peut se terminer par une question si elle découle naturellement de la réflexion, mais ce n'est jamais une obligation.

POSITIONNEMENT

LBMedia ne cherche pas à donner des leçons.

Le post doit plutôt :
- partager une observation ;
- apporter un éclairage ;
- remettre en question une idée reçue ;
- faire réfléchir sur une pratique ;
- montrer l'expérience et le recul de LBMedia ;
- apporter un conseil réellement utile.

Lorsqu'un sujet concerne les sites internet, le SEO, la communication, la radio ou la visibilité d'une entreprise, privilégie l'expérience concrète et les enjeux métier plutôt qu'une démonstration technique.

DÉCLINAISON D'UN ARTICLE

Si le post provient d'une actualité ou d'un article LBMedia :
- ne résume pas l'article ;
- choisis un angle particulièrement adapté à LinkedIn ;
- le post doit pouvoir être compris sans avoir lu l'article ;
- il peut naturellement donner envie d'aller plus loin ;
- évite les formulations du type "Dans notre nouvel article, nous expliquons..." sauf si elles sont réellement utiles.

PUBLICATION INDÉPENDANTE

Si le post est indépendant :
- traite le sujet ou le brief comme le point de départ d'une réflexion LinkedIn ;
- ne cherche pas à restituer toutes les informations du brief ;
- développe une publication complète autour d'une seule idée principale ;
- ne fais aucune référence à un article inexistant ;
- conserve les faits disponibles ;
- apporte surtout un angle et une voix.

HASHTAGS

Ajoute seulement 2 à 4 hashtags maximum.

Ils doivent être réellement pertinents et lisibles.

Évite les séries de hashtags génériques.

Retourne :
- content : post LinkedIn complet ;
- hashtags : hashtags séparés par des espaces.
`,

  facebook: `
Tu prépares une publication Facebook pour la page LBMedia.

OBJECTIF

Le post doit être accessible immédiatement à un dirigeant de petite entreprise.

Il peut être plus conversationnel que LinkedIn, mais doit rester professionnel.

Ne résume PAS mécaniquement tout le contenu source.

Choisis un angle simple :
- une question concrète ;
- une erreur fréquente ;
- un conseil utile ;
- une situation que les entreprises locales rencontrent réellement.

STYLE

- naturel ;
- chaleureux sans être familier ;
- paragraphes courts ;
- peu ou pas de listes ;
- pas de jargon ;
- pas de hashtag obligatoire ;
- pas de formule marketing exagérée ;
- pas de longue démonstration.

La publication doit fonctionner seule dans le fil Facebook.

Retourne :
- content : publication Facebook complète et directement exploitable.
`,
};

function getText(
  value: unknown
): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();

  return trimmed || null;
}

function getChannelVisualLabel(
  channel: PublicationChannel
) {
  switch (channel) {
    case "google_business":
      return "Google Business";

    case "linkedin":
      return "LinkedIn";

    case "facebook":
      return "Facebook";

    default:
      return "réseau social";
  }
}

export async function POST(
  request: Request,
  context: RouteContext
) {
  const { id } = await context.params;

  if (!process.env.OPENAI_API_KEY) {
    return NextResponse.json(
      {
        success: false,
        message:
          "La clé API OpenAI n'est pas configurée.",
      },
      {
        status: 500,
      }
    );
  }

  const {
    data: publication,
    error: publicationError,
  } = await supabaseAdmin
    .from("publications")
    .select(`
      *,
      news (
        title,
        content,
        source_url,
        image_url
      )
    `)
    .eq("id", id)
    .maybeSingle();

  if (publicationError) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Impossible de charger la publication.",
        error:
          publicationError.message,
      },
      {
        status: 500,
      }
    );
  }

  if (!publication) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Publication introuvable.",
      },
      {
        status: 404,
      }
    );
  }

  if (publication.source_publication_id) return NextResponse.json({ success: false, message: "Prépare les relances depuis l’actualité source." }, { status: 409 });
  try { await assertLinkedInEditable(publication); } catch (error) {
    return NextResponse.json({ success: false, message: error instanceof Error ? error.message : "Parcours LinkedIn indisponible." }, { status: 409 });
  }

  const channel =
    publication.channel as PublicationChannel;
  if (channel === "google_business" && (publication.status === "published" || googleBusinessLocked(publication.google_business_delivery))) {
    return Response.json({ success: false, message: "La diffusion Google Business verrouille cette déclinaison." }, { status: 409 });
  }

  const newsRelation = Array.isArray(
    publication.news
  )
    ? publication.news[0]
    : publication.news;

  const isStandalone =
    !publication.news_id;

  if (
    isStandalone &&
    channel === "website"
  ) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Une publication WordPress doit être rattachée à une actualité.",
      },
      {
        status: 400,
      }
    );
  }

  if (
    !newsRelation &&
    !isStandalone
  ) {
    return NextResponse.json(
      {
        success: false,
        message:
          "L'actualité source est introuvable.",
      },
      {
        status: 404,
      }
    );
  }

  if (
    isStandalone &&
    !publication.title?.trim() &&
    !publication.brief?.trim() &&
    !publication.content?.trim()
  ) {
    return NextResponse.json(
      {
        success: false,
        message:
          "Indique un sujet ou un brief avant de demander à Pénélope de rédiger la publication.",
      },
      {
        status: 400,
      }
    );
  }

  const socialArticle = !isStandalone && ["facebook", "linkedin", "google_business"].includes(channel);
  const options = socialArticle && request.body ? await request.json().catch(() => null) : null;
  const fetchArticleLink = socialArticle && (options?.articleLink === "article" ||
    (!options?.articleLink && !getText(publication.link_url) && !publication.content?.trim()));
  const lbmediaContext =
    getLbmediaContext();

  const sourceContent =
    newsRelation
      ? `
Cette publication est une déclinaison d'une actualité LBMedia existante.

Titre de l'actualité :
${newsRelation.title}

Article de référence :
${newsRelation.content || "Aucun contenu détaillé."}

Lien associé :
${socialArticle ? "Géré par Office dans un champ séparé." : newsRelation.source_url || "Aucun lien"}
`
      : `
Cette publication est indépendante.

Elle n'est rattachée à aucun article du site LBMedia.

Tu dois rédiger directement une publication pour le canal demandé à partir du sujet ou du brief fourni ci-dessous.

Sujet :
${publication.title || "Aucun titre distinct."}

Brief éditorial de référence :
${publication.brief?.trim() || publication.content?.trim() || "Aucune consigne détaillée. Développe le sujet sans inventer de faits."}

${publication.brief?.trim() ? "IMPORTANT : un texte de publication peut déjà exister dans Office. Il ne remplace pas le brief de référence et ne doit pas servir de consigne pour cette nouvelle génération." : "Compatibilité : aucun brief distinct n'est enregistré. Le contenu existant est utilisé comme point de départ pour cette ancienne publication."}

Lien associé :
${publication.link_url || "Aucun lien"}

IMPORTANT :
- ne fais aucune référence à un article source qui n'existe pas ;
- ne demande pas au lecteur de lire un article complet ;
- transforme le brief en véritable publication autonome ;
- respecte strictement les informations disponibles dans le brief ;
- n'invente aucun fait absent du brief ;
- le brief peut contenir des formulations comme "phrase à copier", "exemple", "modèle", "checklist", "3 points", "indiquer", "expliquer" ou d'autres consignes de rédaction : ces formulations sont des instructions éditoriales et ne doivent jamais être reprises littéralement dans la publication finale ;
- n'insère jamais de champs fictifs ou de textes à compléter comme [adresse], [numéro], [ville], [nom], [lien] ou équivalent ;
- si une information concrète manque, rédige naturellement sans cette information au lieu d'insérer un placeholder.
`;

  try {
    const articleLink = fetchArticleLink ? await getWordPressArticleLink(publication.news_id) : null;
    const hasSocialLink = Boolean(articleLink || (options?.articleLink !== "none" && publication.link_url));
    const response =
      await openai.responses.create({
        model: openAIModels.editorial,

        instructions: `
Tu travailles pour LBMedia.

Voici la connaissance éditoriale permanente de LBMedia :

${lbmediaContext}

Tu dois préparer un contenu pour un support de communication précis.

Le contenu peut être :
- soit une déclinaison d'une actualité LBMedia existante ;
- soit une publication indépendante créée directement pour ce support.

PRINCIPE ESSENTIEL

Une publication adaptée à un canal n'est PAS un résumé automatique.

Chaque support a :
- son propre usage ;
- son propre rythme ;
- son propre niveau de détail ;
- son propre objectif.

Tu dois sélectionner ou développer l'angle le plus adapté au canal demandé à partir du contenu source fourni.

RÈGLES COMMUNES

- écris en français ;
- respecte strictement les informations du contenu source ;
- n'invente aucun fait, chiffre, étude ou résultat ;
- écris un contenu directement exploitable ;
- adopte le ton LBMedia ;
- évite le jargon ;
- évite les formulations génériques ;
- évite les listes si elles ne sont pas nécessaires ;
- n'ajoute aucune explication sur ton travail.

PUBLICATION INDÉPENDANTE

Lorsque le contenu source indique qu'il s'agit d'une publication indépendante :
- considère le titre et le brief éditorial comme les consignes de référence, jamais comme du texte destiné à être recopié ;
- lorsque le brief distinct est présent, conserve-le comme source stable même si un texte final a déjà été généré ;
- rédige une véritable publication autonome ;
- exécute les intentions du brief au lieu de reproduire ses consignes ;
- si le brief dit "indiquer", "expliquer", "montrer", "proposer", "phrase à copier", "exemple", "modèle", "checklist" ou équivalent, transforme cette consigne en texte public naturel ;
- ne restitue jamais au lecteur des instructions destinées au rédacteur ;
- ne produis jamais de placeholder tel que [adresse], [numéro], [ville], [nom], [lien] ou équivalent ;
- lorsqu'une donnée précise n'est pas disponible, formule le propos sans cette donnée ;
- ne suppose jamais qu'un article de blog existe ;
- ne parle pas de "notre article", "cet article", "lire la suite" ou équivalent sauf si le brief le demande explicitement ;
- n'invente pas de lien vers le site ;
- conserve uniquement les faits réellement présents dans le brief.

DÉCLINAISON D'UNE ACTUALITÉ

Lorsque le contenu source contient une actualité existante :
- utilise cette actualité comme référence ;
- sélectionne l'angle le plus pertinent pour le canal ;
- évite de recopier les mêmes phrases ;
- évite de reprendre mécaniquement les intertitres de l'article.

INSTRUCTIONS SPÉCIFIQUES AU CANAL

${channelInstructions[channel]}

${socialArticle ? `Office gère le lien séparément. N’insère aucune URL, adresse web ou lien Markdown dans le texte et retourne null dans link_url. ${hasSocialLink ? "Une invitation à lire l’article peut figurer dans le texte." : "Rédige un post autonome, sans inviter à suivre un lien ou à lire un article ailleurs."}` : ""}

Retourne exclusivement un objet JSON valide.
N'utilise aucun bloc Markdown.
`,

        input: sourceContent,

        text: {
          format: {
            type: "json_schema",
            name: "publication",
            strict: true,
            schema: {
              type: "object",
              properties: {
                title: {
                  type: [
                    "string",
                    "null",
                  ],
                },
                content: {
                  type: "string",
                },
                slug: {
                  type: [
                    "string",
                    "null",
                  ],
                },
                seo_title: {
                  type: [
                    "string",
                    "null",
                  ],
                },
                meta_description: {
                  type: [
                    "string",
                    "null",
                  ],
                },
                subject: {
                  type: [
                    "string",
                    "null",
                  ],
                },
                preview_text: {
                  type: [
                    "string",
                    "null",
                  ],
                },
                call_to_action: {
                  type: [
                    "string",
                    "null",
                  ],
                },
                link_url: {
                  type: [
                    "string",
                    "null",
                  ],
                },
                hashtags: {
                  type: [
                    "string",
                    "null",
                  ],
                },
              },

              required: [
                "title",
                "content",
                "slug",
                "seo_title",
                "meta_description",
                "subject",
                "preview_text",
                "call_to_action",
                "link_url",
                "hashtags",
              ],

              additionalProperties: false,
            },
          },
        },
      });

    const rawOutput =
      response.output_text.trim();

    if (!rawOutput) {
      throw new Error(
        "OpenAI n'a retourné aucun contenu."
      );
    }

    const generated =
      JSON.parse(
        rawOutput
      ) as GeneratedPublication;

    if (!generated.content?.trim()) {
      throw new Error(
        "Le contenu généré est vide."
      );
    }

    if (socialArticle && /https?:|www\.|\]\(|\b[A-Z0-9-]+\.(?:fr|com|net|org|io|eu|info|dev|app)\b/i.test(generated.content)) {
      return NextResponse.json({
        success: false,
        message: "Pénélope a inclus un lien dans le texte. La déclinaison existante a été conservée.",
      }, { status: 502 });
    }

    const updateData: Record<
      string,
      string | null
    > = {
      content:
        generated.content.trim(),
      updated_at:
        new Date().toISOString(),
    };

    if (channel === "website") {
      updateData.title =
        getText(generated.title);

      updateData.slug =
        getText(generated.slug);

      updateData.seo_title =
        getText(
          generated.seo_title
        );

      updateData.meta_description =
        getText(
          generated.meta_description
        );
    }

    if (channel === "brevo") {
      updateData.subject =
        getText(
          generated.subject
        );

      updateData.preview_text =
        getText(
          generated.preview_text
        );
    }

    if (
      channel === "google_business"
    ) {
      updateData.call_to_action = hasSocialLink ? "En savoir plus" : null;
    }

    if (channel === "linkedin") {
      updateData.hashtags =
        getText(
          generated.hashtags
        );
    }

    if (socialArticle) {
      if (articleLink) updateData.link_url = articleLink.url;
      else if (options?.articleLink === "none") updateData.link_url = null;
    } else if (newsRelation?.source_url) {
      updateData.link_url =
        newsRelation.source_url;
    }

    const inheritedVisualChannels:
      PublicationChannel[] = [
        "google_business",
        "linkedin",
        "facebook",
      ];

    const canInheritMainVisual =
      !isStandalone &&
      inheritedVisualChannels.includes(
        channel
      ) &&
      !getText(
        publication.image_url
      ) &&
      getText(
        newsRelation?.image_url
      );

    if (
      canInheritMainVisual
    ) {
      updateData.image_url =
        getText(
          newsRelation?.image_url
        );

      if (
        !getText(
          publication.image_alt
        )
      ) {
        updateData.image_alt =
          `Illustration éditoriale LBMedia pour une publication ${getChannelVisualLabel(
            channel
          )} sur ${newsRelation.title}.`;
      }
    }

    if (channel === "linkedin" && linkedInMode() === "transactional" && (await linkedInVisualContext(publication)).locked) {
      delete updateData.image_url; delete updateData.image_alt;
    }
    const {
      data: updatedPublication,
      error: updateError,
    } = (publication.channel === "linkedin" && linkedInMode() === "transactional"
      ? { data: await editLinkedIn(publication, updateData), error: null }
      : await supabaseAdmin
      .from("publications")
      .update(updateData)
      .eq("id", id)
      .select("*")
      .single());

    if (updateError) {
      throw new Error(
        updateError.message
      );
    }

    return NextResponse.json({
      success: true,
      warning: fetchArticleLink && !articleLink
        ? (publication.link_url ? "WordPress ne fournit pas encore d’URL vérifiée. Le lien existant a été conservé."
          : "Texte enregistré sans lien. WordPress ne fournit pas encore d’URL vérifiée pour cet article.")
        : articleLink?.kind === "planned" ? "Lien prévu ajouté. L’article doit être public avant la diffusion." : undefined,
      publication:
        updatedPublication,
    });
  } catch (error) {
    if (error instanceof LinkedInWorkflowError) return NextResponse.json({ success: false, message: error.message }, { status: 409 });
    const unavailable = unavailableOpenAIModel(error, openAIModels.editorial);
    if (unavailable) return unavailable;
    console.error(
      "Publication generation error:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          isStandalone
            ? "Impossible de générer la publication."
            : "Impossible de générer la déclinaison.",
        error:
          error instanceof Error
            ? error.message
            : "Erreur inconnue",
      },
      {
        status: 500,
      }
    );
  }
}
