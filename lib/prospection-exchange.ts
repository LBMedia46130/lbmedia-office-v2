import "server-only";
import nodemailer from "nodemailer";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SIGNATURE_LOGO_FILE } from "@/lib/email-signature";

function getBooleanEnv(value: string | undefined) {
  return value?.trim().toLowerCase() === "true";
}

export function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function exchangeConfig() {
  const smtpHost = process.env.OVH_SMTP_HOST?.trim();
  const smtpPort = Number(process.env.OVH_SMTP_PORT ?? "587");
  const smtpSecure = getBooleanEnv(process.env.OVH_SMTP_SECURE);
  const smtpUser = process.env.OVH_SMTP_USER?.trim();
  const smtpPassword = process.env.OVH_SMTP_PASSWORD;
  const smtpFromName =
    process.env.OVH_SMTP_FROM_NAME?.trim() || "Laurent Barrès - LBMedia";

  return {
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPassword,
    smtpFromName,
  };
}

export function exchangeTransport({
  smtpHost,
  smtpPort,
  smtpSecure,
  smtpUser,
  smtpPassword,
}: ReturnType<typeof exchangeConfig>) {
  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpSecure,
    auth: {
      user: smtpUser,
      pass: smtpPassword,
    },
    tls: {
      minVersion: "TLSv1.2",
    },
  });

  return transporter;
}

export function signatureLogo() {
  return readFile(join(process.cwd(), "public", "brand", SIGNATURE_LOGO_FILE));
}
