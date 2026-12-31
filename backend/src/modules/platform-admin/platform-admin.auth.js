import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";

export async function loginPlatformAdmin({ email, password }) {
  const configuredEmail = (process.env.PLATFORM_ADMIN_EMAIL || "").trim().toLowerCase();
  const passwordHash = process.env.PLATFORM_ADMIN_PASSWORD_HASH;
  const normalizedEmail = email.trim().toLowerCase();

  if (!configuredEmail || !passwordHash || !process.env.JWT_ACCESS_SECRET) {
    throw new Error("PLATFORM_ADMIN_NOT_CONFIGURED");
  }

  const passwordMatches = await bcrypt.compare(password, passwordHash);
  if (normalizedEmail !== configuredEmail || !passwordMatches) {
    throw new Error("INVALID_PLATFORM_ADMIN_CREDENTIALS");
  }

  const accessToken = jwt.sign(
    { scope: "platform-admin" },
    process.env.JWT_ACCESS_SECRET,
    {
      subject: normalizedEmail,
      expiresIn: process.env.PLATFORM_ADMIN_SESSION_EXPIRES_IN || "8h",
    },
  );

  return { accessToken, email: normalizedEmail };
}

export function authenticatePlatformAdmin(req, res, next) {
  try {
    const accessToken = req.headers.authorization?.replace(/^Bearer\s+/i, "");
    if (!accessToken) {
      return res.status(401).json({ success: false, message: "Admin sign-in is required." });
    }

    const decoded = jwt.verify(accessToken, process.env.JWT_ACCESS_SECRET);
    const configuredEmail = (process.env.PLATFORM_ADMIN_EMAIL || "").trim().toLowerCase();
    if (decoded.scope !== "platform-admin" || decoded.sub !== configuredEmail) {
      return res.status(403).json({ success: false, message: "Platform admin access is not allowed." });
    }

    req.platformAdmin = { email: decoded.sub };
    return next();
  } catch (error) {
    if (["JsonWebTokenError", "TokenExpiredError"].includes(error.name)) {
      return res.status(401).json({ success: false, message: "Admin session expired. Sign in again." });
    }
    return next(error);
  }
}
