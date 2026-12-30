
import { performance } from "node:perf_hooks";

import {
  registerOwner,
  loginUser,
  logoutUser,
  refreshUserSession,
} from "./auth.service.js";
import {
  requestEmailVerification,
  verifyUserEmail,
} from "./email-verification.service.js";

// Shared refresh-token cookie configuration
const refreshTokenCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite:
    process.env.NODE_ENV === "production" ? "none" : "lax",
  path: "/api/v1/auth",
};

// Set refresh-token cookie
const setRefreshTokenCookie = (res, refreshToken) => {
  const refreshTokenDays = Number(
    process.env.REFRESH_TOKEN_EXPIRES_DAYS || 7
  );

  res.cookie("refreshToken", refreshToken, {
    ...refreshTokenCookieOptions,
    maxAge: refreshTokenDays * 24 * 60 * 60 * 1000,
  });
};

// Register restaurant owner
export const register = async (req, res, next) => {
  try {
    const result = await registerOwner(req.body);

    return res.status(201).json({
      success: true,
      message: "Restaurant registered successfully",
      data: {
        user: result.user,
        restaurant: result.restaurant,
        membership: result.membership,
        verificationEmailSent: result.verificationEmailSent,
      },
    });
  } catch (error) {
    if (
      error.code === "P2002" &&
      error.meta?.target?.includes("email")
    ) {
      return res.status(409).json({
        success: false,
        message: "An account with this email already exists",
      });
    }

    next(error);
  }
};

export const verifyEmail = async (req, res, next) => {
  try {
    const verified = await verifyUserEmail(req.validatedBody.token);
    if (!verified) {
      return res.status(400).json({
        success: false,
        message: "This verification link is invalid or expired. Request a new one.",
      });
    }
    return res.status(200).json({ success: true, message: "Email verified. You can sign in now." });
  } catch (error) {
    next(error);
  }
};

export const resendVerification = async (req, res, next) => {
  try {
    await requestEmailVerification(req.validatedBody.email);
    return res.status(200).json({
      success: true,
      message: "If this email needs verification, a new link will be sent shortly.",
    });
  } catch (error) {
    next(error);
  }
};

// Login user
export const login = async (req, res, next) => {
  try {
    const result = await loginUser(req.body);

    const { serverTimings, ...loginResult } = result;
    if (serverTimings) {
      res.setHeader(
        "Server-Timing",
        Object.entries(serverTimings)
          .map(([name, duration]) => `${name};dur=${duration.toFixed(1)}`)
          .join(", ")
      );
    }

    setRefreshTokenCookie(res, loginResult.refreshToken);

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        user: loginResult.user,
        restaurant: loginResult.restaurant,
        membership: loginResult.membership,
        accessToken: loginResult.accessToken,
      },
    });
  } catch (error) {
    if (error.message === "EMAIL_NOT_VERIFIED") {
      return res.status(403).json({
        success: false,
        code: "EMAIL_NOT_VERIFIED",
        message: "Verify your email address before signing in.",
      });
    }

    if (
      error.message === "INVALID_CREDENTIALS" ||
      error.message === "NO_ACTIVE_MEMBERSHIP"
    ) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    next(error);
  }
};

// Refresh user session
export const refresh = async (req, res, next) => {
  const refreshStartedAt = performance.now();
  try {
    const rawRefreshToken = req.cookies?.refreshToken;

    const result = await refreshUserSession(rawRefreshToken);

    setRefreshTokenCookie(res, result.refreshToken);
    res.setHeader(
      "Server-Timing",
      `refreshSession;dur=${(performance.now() - refreshStartedAt).toFixed(1)}`,
    );

    return res.status(200).json({
      success: true,
      message: "Session refreshed successfully",
      data: {
        user: result.user,
        restaurant: result.restaurant,
        membership: result.membership,
        accessToken: result.accessToken,
      },
    });
  } catch (error) {
    res.setHeader(
      "Server-Timing",
      `refreshSession;dur=${(performance.now() - refreshStartedAt).toFixed(1)}`,
    );
    if (
      error.message === "INVALID_REFRESH_TOKEN" ||
      error.message === "REFRESH_TOKEN_REUSE"
    ) {
      res.clearCookie(
        "refreshToken",
        refreshTokenCookieOptions
      );

      return res.status(401).json({
        success: false,
        message:
          "Invalid or expired refresh token. Please log in again.",
      });
    }

    next(error);
  }
};

// Logout user
export const logout = async (req, res, next) => {
  try {
    const rawRefreshToken = req.cookies?.refreshToken;

    await logoutUser(rawRefreshToken);

    res.clearCookie(
      "refreshToken",
      refreshTokenCookieOptions
    );

    return res.status(200).json({
      success: true,
      message: "Logged out successfully",
    });
  } catch (error) {
    next(error);
  }
};
