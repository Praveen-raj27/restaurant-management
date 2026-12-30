import { createHash, randomBytes } from "node:crypto";
import prisma from "../../config/prisma.js";
import { emitEmployeeEmailVerified } from "../../config/socket.js";

const VERIFICATION_LIFETIME_MS = 24 * 60 * 60 * 1000;

const hashToken = (token) =>
  createHash("sha256").update(token).digest("hex");

const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[character]);

const getAppUrl = () =>
  (process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || "")
    .split(",")[0]
    .trim()
    .replace(/\/$/, "");

async function sendVerificationEmail({ email, name, token }) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  const appUrl = getAppUrl();

  if (!apiKey || !from || !appUrl) {
    throw new Error("EMAIL_DELIVERY_NOT_CONFIGURED");
  }

  const verificationUrl = new URL("/verify-email", appUrl);
  verificationUrl.searchParams.set("token", token);
  const safeName = escapeHtml(name || "there");
  const url = verificationUrl.toString();

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "Verify your Restora email",
      text: `Hello ${name || "there"}, verify your Restora email by opening this link: ${url}. This link expires in 24 hours.`,
      html: `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#292925"><p>Hello ${safeName},</p><h1 style="font-size:24px">Verify your email</h1><p>Confirm this address to sign in to Restora.</p><p><a href="${url}" style="display:inline-block;padding:12px 20px;background:#ad7e4c;color:white;text-decoration:none;border-radius:8px">Verify email</a></p><p style="color:#777">This link expires in 24 hours. If you did not create this account, you can ignore this email.</p></div>`,
    }),
    signal: AbortSignal.timeout(10000),
  });

  if (!response.ok) {
    console.error("Email verification delivery failed with status:", response.status);
    throw new Error("EMAIL_DELIVERY_FAILED");
  }
}

export async function issueEmailVerification({ userId, email, name }) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + VERIFICATION_LIFETIME_MS);

  await prisma.user.update({
    where: { id: userId },
    data: {
      emailVerifiedAt: null,
      emailVerificationTokenHash: hashToken(token),
      emailVerificationExpiresAt: expiresAt,
    },
  });

  try {
    await sendVerificationEmail({ email, name, token });
    return true;
  } catch (error) {
    console.error("Unable to send verification email:", error.message);
    return false;
  }
}

export async function requestEmailVerification(email) {
  const user = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, email: true, emailVerifiedAt: true },
  });

  if (!user || user.emailVerifiedAt) return;
  await issueEmailVerification({
    userId: user.id,
    email: user.email,
    name: user.name,
  });
}

export async function verifyUserEmail(token) {
  const tokenHash = hashToken(token);
  const now = new Date();
  const pendingUser = await prisma.user.findFirst({
    where: {
      emailVerificationTokenHash: tokenHash,
      emailVerificationExpiresAt: { gt: now },
      emailVerifiedAt: null,
    },
    select: {
      id: true,
      memberships: {
        where: {
          status: "ACTIVE",
          restaurant: { status: "ACTIVE" },
        },
        select: { restaurantId: true },
      },
    },
  });
  if (!pendingUser) return false;

  const result = await prisma.user.updateMany({
    where: {
      emailVerificationTokenHash: tokenHash,
      emailVerificationExpiresAt: { gt: now },
      emailVerifiedAt: null,
    },
    data: {
      emailVerifiedAt: now,
      emailVerificationTokenHash: null,
      emailVerificationExpiresAt: null,
    },
  });

  if (result.count !== 1) return false;

  emitEmployeeEmailVerified({
    userId: pendingUser.id,
    emailVerifiedAt: now,
    restaurantIds: pendingUser.memberships.map(({ restaurantId }) => restaurantId),
  });

  return true;
}
