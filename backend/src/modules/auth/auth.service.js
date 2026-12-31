import bcrypt from "bcrypt";
import prisma from "../../config/prisma.js";
import crypto from "node:crypto";
import { performance } from "node:perf_hooks";
import { PASSWORD_HASH_ROUNDS } from "../../config/password.js";
import { issueEmailVerification } from "./email-verification.service.js";
import { getIO } from "../../config/socket.js";
import {
  generateAccessToken,
  generateRefreshToken,
  hashRefreshToken,
} from "../../utils/token.js";


const roles = [
  {
    name: "OWNER",
    description: "Full restaurant access",
    permissions: null,
  },
  {
    name: "MANAGER",
    description: "Restaurant operations management",
    permissions: [
      "dashboard.view",
      "employees.view",
      "employees.manage",
      "tables.view",
      "tables.manage",
      "tables.status.update",
      "menu.view",
      "menu.manage",
      "orders.view",
      "orders.create",
      "orders.manage",
      "orders.update_status",
      "kitchen.view",
      "kitchen.manage",

      // Waiter management
      "waiters.view",
      "waiters.manage",
      "waiters.availability.update",
      "waiters.orders.view",
      "waiters.orders.claim",
      "waiters.orders.pickup",
      "waiters.orders.serve",

      "payments.view",
      "payments.process",
      "reports.view",
    ],
  },
  {
    name: "KITCHEN_STAFF",
    description: "Kitchen order management",
    permissions: [
      "dashboard.view",
      "orders.view",
      "orders.update_status",
      "kitchen.view",
      "kitchen.manage",
    ],
  },
  {
    name: "WAITER",
    description: "Table and customer order management",
    permissions: [
      "dashboard.view",
      "tables.view",
      "tables.status.update",
      "orders.view",
      "orders.create",

      // Waiter operations
      "waiters.availability.update",
      "waiters.orders.view",
      "waiters.orders.claim",
      "waiters.orders.pickup",
      "waiters.orders.serve",
    ],
  },
  {
    name: "CASHIER",
    description: "Billing and payment management",
    permissions: [
      "dashboard.view",
      "orders.view",
      "payments.view",
      "payments.process",
      "reports.view",
    ],
  },
];


export const registerOwner = async ({
  name,
  email,
  password,
  restaurantName,
  upiId,
  upiPayeeName,
  upiEnabled,
  billingInterval = "MONTHLY",
}) => {
  // 1. Hash password before storing it
  const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_ROUNDS);

  const registration = await prisma.$transaction(async (tx) => {
    // 3. Create user
    const user = await tx.user.create({
      data: {
        name,
        email,
        passwordHash,
      },
    });

    // 4. Generate a URL-friendly restaurant slug
    const baseSlug = restaurantName
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");

    // 5. Create restaurant with optional UPI configuration
    const restaurant = await tx.restaurant.create({
      data: {
        name: restaurantName,
        slug: `${baseSlug}-${crypto.randomUUID().slice(0, 8)}`,
        waiterAssignmentMode: "OPEN",

        upiId: upiId || null,
        upiPayeeName: upiPayeeName || null,
        upiEnabled: Boolean(
          upiEnabled && upiId && upiPayeeName
        ),
      },
    });

    await tx.restaurantSubscription.create({
      data: {
        restaurantId: restaurant.id,
        billingInterval,
      },
    });

    // 6. Fetch global permissions
    const allPermissions = await tx.permission.findMany();

    if (allPermissions.length === 0) {
      throw new Error(
        "Permission catalogue is empty. Run database seed first."
      );
    }

    const permissionMap = new Map(
      allPermissions.map((permission) => [
        permission.key,
        permission.id,
      ])
    );

    // 7. Create restaurant-specific roles and mappings
    const createdRoles = {};

    for (const roleConfig of roles) {
      const role = await tx.role.create({
        data: {
          restaurantId: restaurant.id,
          name: roleConfig.name,
          description: roleConfig.description,
        },
      });

      const permissionKeys =
        roleConfig.permissions ??
        allPermissions.map((permission) => permission.key);

      const rolePermissionData = permissionKeys.map((key) => {
        const permissionId = permissionMap.get(key);

        if (!permissionId) {
          throw new Error(`Permission not found: ${key}`);
        }

        return {
          roleId: role.id,
          permissionId,
        };
      });

      await tx.rolePermission.createMany({
        data: rolePermissionData,
      });

      createdRoles[roleConfig.name] = role.id;
    }

    // 8. Create owner membership
    const membership = await tx.restaurantMembership.create({
      data: {
        userId: user.id,
        restaurantId: restaurant.id,
        roleId: createdRoles.OWNER,
      },
      include: {
        role: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    // 9. Return the created account details. The owner signs in separately.
    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
      },
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        slug: restaurant.slug,
      },
      membership: {
        id: membership.id,
        status: membership.status,
        role: {
          id: membership.role.id,
          name: membership.role.name,
        },
      },
    };
  });

  const verificationEmailSent = await issueEmailVerification({
    userId: registration.user.id,
    email: registration.user.email,
    name: registration.user.name,
  });
  return { ...registration, verificationEmailSent };
};


export const loginUser = async ({ email, password }) => {
  const serverTimings = {};
  // 1. Validate refresh-token expiration configuration
  const refreshTokenDays = Number(process.env.REFRESH_TOKEN_EXPIRES_DAYS || 7);

  if (!Number.isInteger(refreshTokenDays) || refreshTokenDays <= 0) {
    throw new Error("Invalid refresh token expiration configuration");
  }

  // 2. Find user by email
  const userLookupStartedAt = performance.now();
  const user = await prisma.user.findUnique({
    where: { email },
    select: {
      id: true,
      name: true,
      email: true,
      emailVerifiedAt: true,
      passwordHash: true,
      isActive: true,
      memberships: {
        where: {
          status: "ACTIVE",
          restaurant: {
            status: "ACTIVE",
          },
        },
        take: 1,
        select: {
          id: true,
          status: true,
          restaurantId: true,
          restaurant: {
            select: {
              id: true,
              name: true,
              slug: true,
            },
          },
          role: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      },
    },
  });
  serverTimings.userLookup = performance.now() - userLookupStartedAt;

  // 3. Validate credentials
  if (!user || !user.isActive) {
    throw new Error("INVALID_CREDENTIALS");
  }

  const passwordCheckStartedAt = performance.now();
  const isPasswordValid = await bcrypt.compare(password, user.passwordHash);
  serverTimings.passwordCheck = performance.now() - passwordCheckStartedAt;

  if (!isPasswordValid) {
    throw new Error("INVALID_CREDENTIALS");
  }

  if (!user.emailVerifiedAt) {
    throw new Error("EMAIL_NOT_VERIFIED");
  }

  // 4. Check active restaurant memberships
  if (user.memberships.length === 0) {
    throw new Error("NO_ACTIVE_MEMBERSHIP");
  }

  // Upgrade older hashes after a successful login. This applies the target
  // cost once per existing account without changing login credentials.
  const storedPasswordRounds = bcrypt.getRounds(user.passwordHash);
  if (storedPasswordRounds > PASSWORD_HASH_ROUNDS) {
    const passwordUpgradeStartedAt = performance.now();
    try {
      const upgradedPasswordHash = await bcrypt.hash(
        password,
        PASSWORD_HASH_ROUNDS
      );
      await prisma.user.updateMany({
        where: {
          id: user.id,
          passwordHash: user.passwordHash,
        },
        data: { passwordHash: upgradedPasswordHash },
      });
      serverTimings.passwordUpgrade =
        performance.now() - passwordUpgradeStartedAt;
    } catch (error) {
      console.error("Unable to upgrade password hash cost:", error);
    }
  }

  // 5. Select membership
  // For now, automatically select the first active membership.
  // We'll support restaurant selection when users belong to multiple restaurants.
  let membership = user.memberships[0];

  // A waiter signing in starts their shift as available. They can change this
  // from their waiter page, and managers can adjust it from waiter management.
  if (membership.role.name === "WAITER") {
    const updatedMembership = await prisma.restaurantMembership.update({
      where: { id: membership.id },
      data: {
        waiterAvailability: "AVAILABLE",
        availabilityUpdatedAt: new Date(),
      },
      select: { waiterAvailability: true },
    });
    membership = { ...membership, ...updatedMembership };

    try {
      getIO().to(`restaurant:${membership.restaurantId}`).emit(
        "waiter:availability:updated",
        {
          id: membership.id,
          waiterAvailability: membership.waiterAvailability,
          availabilityUpdatedAt: new Date(),
        },
      );
    } catch (error) {
      console.error("Failed to emit waiter availability update:", error);
    }
  }

  // 6. Generate access token
  const accessToken = generateAccessToken({
    userId: user.id,
    restaurantId: membership.restaurantId,
    membershipId: membership.id,
  });

  // 7. Generate refresh token
  const refreshToken = generateRefreshToken();

  const tokenHash = hashRefreshToken(refreshToken);

  // 8. Store refresh token in database
  const tokenWriteStartedAt = performance.now();
  await prisma.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash,
      familyId: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + refreshTokenDays * 24 * 60 * 60 * 1000),
    },
  });
  serverTimings.refreshTokenWrite = performance.now() - tokenWriteStartedAt;

  // 9. Return authentication result
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
    },
    restaurant: {
      id: membership.restaurant.id,
      name: membership.restaurant.name,
      slug: membership.restaurant.slug,
    },
    membership: {
      id: membership.id,
      status: membership.status,
      role: {
        id: membership.role.id,
        name: membership.role.name,
      },
      ...(membership.role.name === "WAITER" && {
        waiterAvailability: membership.waiterAvailability,
      }),
    },
    accessToken,
    refreshToken,
    serverTimings,
  };
};

export const logoutUser = async (rawRefreshToken) => {
  if (!rawRefreshToken) {
    return;
  }

  const tokenHash = hashRefreshToken(rawRefreshToken);

  await prisma.refreshToken.updateMany({
    where: {
      tokenHash,
      revokedAt: null,
    },
    data: {
      revokedAt: new Date(),
    },
  });
};

export const refreshUserSession = async (rawRefreshToken) => {
  if (!rawRefreshToken) {
    throw new Error("INVALID_REFRESH_TOKEN");
  }

  const refreshTokenDays = Number(process.env.REFRESH_TOKEN_EXPIRES_DAYS || 7);

  if (!Number.isInteger(refreshTokenDays) || refreshTokenDays <= 0) {
    throw new Error("Invalid refresh token expiration configuration");
  }

  const tokenHash = hashRefreshToken(rawRefreshToken);
  const now = new Date();

  const result = await prisma.$transaction(
    async (tx) => {
      // 1. Find the stored refresh token
      const storedToken = await tx.refreshToken.findUnique({
        where: { tokenHash },
      });

      if (!storedToken) {
        return { error: "INVALID_REFRESH_TOKEN" };
      }

      // 2. Detect reuse of an already-revoked token
      if (storedToken.revokedAt) {
        await tx.refreshToken.updateMany({
          where: {
            familyId: storedToken.familyId,
            revokedAt: null,
          },
          data: {
            revokedAt: now,
          },
        });

        return { error: "REFRESH_TOKEN_REUSE" };
      }

      // 3. Reject expired tokens
      if (storedToken.expiresAt <= now) {
        await tx.refreshToken.updateMany({
          where: {
            id: storedToken.id,
            revokedAt: null,
          },
          data: { revokedAt: now },
        });

        return { error: "INVALID_REFRESH_TOKEN" };
      }

      // 4. Atomically revoke the old token
      const revoked = await tx.refreshToken.updateMany({
        where: {
          id: storedToken.id,
          revokedAt: null,
          expiresAt: { gt: now },
        },
        data: {
          revokedAt: now,
        },
      });

      if (revoked.count !== 1) {
        return { error: "INVALID_REFRESH_TOKEN" };
      }

      // 5. Validate the user and active memberships
      const user = await tx.user.findUnique({
        where: { id: storedToken.userId },
        include: {
          memberships: {
            where: {
              status: "ACTIVE",
              restaurant: {
                status: "ACTIVE",
              },
            },
            include: {
              restaurant: true,
              role: true,
            },
          },
        },
      });

      if (!user || !user.isActive || user.memberships.length === 0 || !user.emailVerifiedAt) {
        return { error: "INVALID_REFRESH_TOKEN" };
      }

      const membership = user.memberships[0];

      // 6. Generate new tokens
      const accessToken = generateAccessToken({
        userId: user.id,
        restaurantId: membership.restaurantId,
        membershipId: membership.id,
      });

      const newRefreshToken = generateRefreshToken();

      // 7. Store the new refresh token in the same family
      await tx.refreshToken.create({
        data: {
          userId: user.id,
          tokenHash: hashRefreshToken(newRefreshToken),
          familyId: storedToken.familyId,
          expiresAt: new Date(
            Date.now() + refreshTokenDays * 24 * 60 * 60 * 1000,
          ),
        },
      });

      return {
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
        },
        restaurant: {
          id: membership.restaurant.id,
          name: membership.restaurant.name,
          slug: membership.restaurant.slug,
        },
        membership: {
          id: membership.id,
          status: membership.status,
          role: {
            id: membership.role.id,
            name: membership.role.name,
          },
          ...(membership.role.name === "WAITER" && {
            waiterAvailability: membership.waiterAvailability,
          }),
        },
        accessToken,
        refreshToken: newRefreshToken,
      };
    },
    {
      isolationLevel: "Serializable",
    },
  );

  // Throw outside the transaction so security updates are committed.
  if (result.error) {
    throw new Error(result.error);
  }

  return result;
};
