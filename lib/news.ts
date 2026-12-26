import type { GoogleBusinessDelivery } from "@/lib/google-business-post";

export const newsStatuses = [
  "draft",
  "ready",
  "scheduled",
  "published",
] as const;

export type NewsStatus =
  (typeof newsStatuses)[number];

export type News = {
  id: string;
  title: string;
  content: string;
  status: NewsStatus;
  image_url: string | null;
  source_url: string | null;
  created_at: string;
  updated_at: string;
};

export type CreateNewsInput = {
  title: string;
  content?: string;
  status?: NewsStatus;
  image_url?: string | null;
  source_url?: string | null;
};

export type UpdateNewsInput = {
  title?: string;
  content?: string;
  status?: NewsStatus;
  image_url?: string | null;
  source_url?: string | null;
};

export const articleRevisionMetadataFields = [
  "title",
  "slug",
  "seo_title",
  "meta_description",
  "focus_keyword",
  "secondary_keywords",
  "image_alt",
] as const;

export type ArticleRevisionMetadataField =
  (typeof articleRevisionMetadataFields)[number];

export type ArticleRevisionVersion =
  Record<ArticleRevisionMetadataField, string> & { content: string };

export type ArticleRevisionChanges =
  Partial<ArticleRevisionVersion> & { content: string };

export const articleRevisionInstructionLimit = 2000;

export const publicationChannels = [
  "website",
  "brevo",
  "google_business",
  "linkedin",
  "facebook",
] as const;

export type PublicationChannel =
  (typeof publicationChannels)[number];

export const publicationStatuses = [
  "draft",
  "ready",
  "scheduled",
  "published",
  "failed",
] as const;

export type PublicationStatus =
  (typeof publicationStatuses)[number];

export type Publication = {
  source_publication_id?: string | null;
  id: string;
  google_business_delivery?: GoogleBusinessDelivery | null;
  linkedin_revision?: number;
  news_id: string | null;
  // Identifiant commun aux déclinaisons d’une publication ponctuelle.
  // Null pour les publications existantes et les actualités mensuelles.
  group_id?: string | null;
  channel: PublicationChannel;

  title: string | null;
  brief?: string | null;
  content: string;

  status: PublicationStatus;

  slug: string | null;
  seo_title: string | null;
  meta_description: string | null;

  focus_keyword: string | null;
  secondary_keywords: string | null;
  image_alt: string | null;
  image_url: string | null;

  subject: string | null;
  preview_text: string | null;

  call_to_action: string | null;
  link_url: string | null;
  hashtags: string | null;

  follow_up_text: string | null;

  scheduled_at: string | null;
  published_at: string | null;
  published_url: string | null;

  wordpress_post_id: number | null;
  brevo_campaign_id: number | null;
  brevo_send_approved_at: string | null;

  created_at: string;
  updated_at: string;
};

export type UpdatePublicationInput = {
  title?: string | null;
  brief?: string | null;
  content?: string;

  status?: PublicationStatus;

  slug?: string | null;
  seo_title?: string | null;
  meta_description?: string | null;

  focus_keyword?: string | null;
  secondary_keywords?: string | null;
  image_alt?: string | null;
  image_url?: string | null;

  subject?: string | null;
  preview_text?: string | null;

  call_to_action?: string | null;
  link_url?: string | null;
  hashtags?: string | null;

  follow_up_text?: string | null;

  scheduled_at?: string | null;

  brevo_send_approved_at?: string | null;
};
