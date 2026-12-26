import "server-only";
import { linkedInMode } from "@/lib/linkedin-workflow";
import type { DeliveryLocks } from "@/lib/delivery-status";

export function facebookEnvironmentBlock() {
  return process.env.VERCEL_ENV === "production"
    ? null
    : "La diffusion Facebook est réservée à l’environnement de production.";
}

export function deliveryLocks(): DeliveryLocks {
  return {
    website:
      process.env.ALLOW_WORDPRESS_PUBLISHING === "true"
        ? null
        : "La publication automatique WordPress est désactivée dans Office. Vérifie l’état de l’article sur WordPress avant toute reprise.",
    facebook:
      facebookEnvironmentBlock() ??
      (process.env.ALLOW_FACEBOOK_PUBLISHING === "true"
        ? null
        : "La publication automatique Facebook est désactivée par sécurité."),
    brevo:
      process.env.ALLOW_BREVO_PUBLISHING === "true"
        ? null
        : "L’envoi par le planificateur Office est désactivé. Vérifie la campagne dans Brevo avant toute reprise, car une programmation externe peut rester active.",
    linkedin:
      linkedInMode() === "paused"
        ? "La diffusion LinkedIn est suspendue par sécurité."
        : null,
    google_business: process.env.ALLOW_GOOGLE_BUSINESS_PUBLISHING === "true" && process.env.GOOGLE_BUSINESS_LOCATION
      ? null : "La diffusion Google Business est désactivée ou la fiche reste à configurer.",
  };
}
