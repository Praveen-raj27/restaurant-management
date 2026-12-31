const normalizeOrigin = (value) => {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
};

const configuredOrigins = (process.env.FRONTEND_URL || "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
if (process.env.PLATFORM_ADMIN_FRONTEND_URL?.trim()) {
  configuredOrigins.push(process.env.PLATFORM_ADMIN_FRONTEND_URL.trim());
}

const origins = new Set(["http://localhost:5173", "http://192.168.1.24:5173"]);
for (const value of configuredOrigins) {
  const origin = normalizeOrigin(value);
  if (!origin) throw new Error("FRONTEND_URL must contain valid HTTP or HTTPS URLs");
  origins.add(origin);
}

export const isAllowedOrigin = (origin) =>
  !origin || origins.has(origin);
