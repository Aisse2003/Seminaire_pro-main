import { regionOf } from "../utils/places";
import { prisma } from "../config/db";
import {
  hashPassword,
  verifyPassword,
  generateToken,
  createPasswordToken,
  readPasswordTokenUserId,
  isPasswordTokenValid,
  TokenPayload,
} from "../utils/auth";
import { RegisterOrgInput, RegisterHotelInput, LoginInput } from "../dtos";
import { env } from "../config/env";
import { badRequest, conflict, forbidden, unauthorized } from "../utils/errors";
import { MailService } from "./mail.service";

/** Fields that may leave the server. Never the password hash nor the 2FA secret. */
const publicUser = { id: true, email: true, phone: true, firstName: true, lastName: true, globalRole: true, status: true } as const;

/** The token is in the URL fragment so that it is never sent to a server nor logged. */
export const passwordLink = (token: string) => `${env.FRONTEND_URL}/nouveau-mot-de-passe#${token}`;

const withMemberships = {
  organizationUsers: { include: { organization: { select: { status: true } } } },
  establishmentUsers: { include: { establishment: { select: { status: true } } } },
} as const;

type Membership = { status: string };

/** Why this account may not use the site, or null when it may. Same rule at sign-in and on each request. */
function accessRefusal(user: { status: string; globalRole: string }, organization?: Membership, hotel?: Membership): string | null {
  if (user.status === "DEACTIVATED" || user.status === "SUSPENDED") return "Votre compte a été désactivé ou suspendu.";
  // A suspended hotel can still sign in to see why; a closed account cannot
  const closed = (organization && ["SUSPENDED", "DEACTIVATED"].includes(organization.status)) || hotel?.status === "DEACTIVATED";
  if (user.globalRole === "USER" && closed) return "Le compte de votre structure a été suspendu ou fermé. Contactez l'équipe SeminairePro.";
  return null;
}

export class AuthService {
  /**
   * Checks a decoded token against the database: a suspension, a removal or a new role applies at once.
   * Returns the current rights, or null when the session must end.
   */
  static async currentSession(token: TokenPayload): Promise<TokenPayload | null> {
    const user = await prisma.user.findUnique({ where: { id: token.userId }, include: withMemberships });
    if (!user) return null;
    // A new password ends the sessions opened with the previous one (token dates are in whole seconds)
    if (user.passwordChangedAt && (token.iat ?? 0) < Math.floor(user.passwordChangedAt.getTime() / 1000)) return null;
    const orgUser = user.organizationUsers.find((m) => m.organizationId === token.orgId);
    const hotelUser = user.establishmentUsers.find((m) => m.establishmentId === token.hotelId);
    if ((token.orgId && !orgUser) || (token.hotelId && !hotelUser)) return null;
    if (accessRefusal(user, orgUser?.organization, hotelUser?.establishment)) return null;
    return {
      userId: user.id,
      email: user.email,
      globalRole: user.globalRole,
      orgId: orgUser?.organizationId,
      orgRole: orgUser?.role,
      hotelId: hotelUser?.establishmentId,
      hotelRole: hotelUser?.role,
    };
  }

  /**
   * Registers a new corporate client organization along with its primary administrator account.
   */
  static async registerOrganization(input: RegisterOrgInput) {
    const existingUser = await prisma.user.findFirst({
      where: { OR: [{ email: input.email }, { phone: input.phone }] },
    });

    if (existingUser) {
      throw conflict("Un utilisateur avec cet email ou ce numéro de téléphone existe déjà.");
    }

    const hashedPassword = await hashPassword(input.password);

    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: input.email,
          phone: input.phone,
          passwordHash: hashedPassword,
          firstName: input.firstName,
          lastName: input.lastName,
          globalRole: "USER",
          status: "ACTIVE",
        },
        select: publicUser,
      });

      const org = await tx.organization.create({
        data: {
          legalName: input.legalName,
          ninea: input.ninea,
          tradeName: input.tradeName,
          address: input.address,
          city: input.city,
          country: input.country || "Sénégal",
          status: "ACTIVE",
        },
      });

      await tx.organizationUser.create({
        data: {
          organizationId: org.id,
          userId: user.id,
          role: "ORG_ADMIN",
        },
      });

      const token = generateToken({
        userId: user.id,
        email: user.email,
        globalRole: user.globalRole,
        orgId: org.id,
        orgRole: "ORG_ADMIN",
      });

      return { user, organization: org, token };
    });
  }

  /**
   * Registers a new partner hotel/establishment awaiting administrative validation.
   */
  static async registerHotel(input: RegisterHotelInput) {
    const existingUser = await prisma.user.findFirst({
      where: { OR: [{ email: input.email }, { phone: input.phone }] },
    });

    if (existingUser) {
      throw conflict("Un utilisateur avec cet email ou ce numéro de téléphone existe déjà.");
    }

    const hashedPassword = await hashPassword(input.password);

    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: input.email,
          phone: input.phone,
          passwordHash: hashedPassword,
          firstName: input.firstName,
          lastName: input.lastName,
          globalRole: "USER",
          status: "ACTIVE",
        },
        select: publicUser,
      });

      const establishment = await tx.establishment.create({
        data: {
          name: input.name,
          type: input.type,
          standingStars: input.standingStars,
          ninea: input.ninea,
          rccm: input.rccm,
          description: input.description,
          address: input.address,
          city: input.city,
          region: regionOf(input.city) ?? input.region,
          phone: input.phone,
          email: input.email,
          latitude: input.latitude,
          longitude: input.longitude,
          status: "PENDING_VALIDATION", // Requires admin signoff before public listing
        },
      });

      await tx.establishmentUser.create({
        data: {
          establishmentId: establishment.id,
          userId: user.id,
          role: "HOTEL_ADMIN",
        },
      });

      const token = generateToken({
        userId: user.id,
        email: user.email,
        globalRole: user.globalRole,
        hotelId: establishment.id,
        hotelRole: "HOTEL_ADMIN",
      });

      return { user, establishment, token };
    });
  }

  /**
   * Authenticates a user with email and password, issuing a JWT access token.
   */
  static async login(input: LoginInput) {
    const user = await prisma.user.findUnique({
      where: { email: input.email },
      include: withMemberships,
    });

    if (!user) {
      throw unauthorized("Identifiants incorrects.", "INVALID_CREDENTIALS");
    }

    const isValid = await verifyPassword(user.passwordHash, input.password);
    if (!isValid) {
      throw unauthorized("Identifiants incorrects.", "INVALID_CREDENTIALS");
    }

    const orgUser = user.organizationUsers[0];
    const hotelUser = user.establishmentUsers[0];
    const refusal = accessRefusal(user, orgUser?.organization, hotelUser?.establishment);
    if (refusal) throw forbidden(refusal);

    const token = generateToken({
      userId: user.id,
      email: user.email,
      globalRole: user.globalRole,
      orgId: orgUser?.organizationId,
      orgRole: orgUser?.role,
      hotelId: hotelUser?.establishmentId,
      hotelRole: hotelUser?.role,
    });

    // Update last login timestamp
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: new Date() },
    });

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        globalRole: user.globalRole,
        twoFactorEnabled: user.twoFactorEnabled,
      },
      organizationRole: orgUser,
      hotelRole: hotelUser,
    };
  }

  /**
   * Sends a password reset link. The answer is the same whether or not the account exists.
   */
  static async forgotPassword(email: string) {
    const user = await prisma.user.findUnique({ where: { email } });
    if (user && user.status === "ACTIVE") {
      const link = passwordLink(createPasswordToken(user, "1h"));
      // Not awaited: the response time must not reveal that the account exists
      void MailService.send(
        user.email,
        "Réinitialiser votre mot de passe SeminairePro",
        `Bonjour ${user.firstName},\n\nChoisissez un nouveau mot de passe avec ce lien, valable une heure :\n${link}\n\nSi vous n'avez rien demandé, ignorez ce message.`
      );
    }
    return { message: "Si l'adresse email existe, des instructions ont été envoyées." };
  }

  /**
   * Sets a new password from a reset or invitation link.
   */
  static async resetPassword(resetToken: string, newPassword: string) {
    const userId = readPasswordTokenUserId(resetToken);
    const user = userId ? await prisma.user.findUnique({ where: { id: userId } }) : null;
    if (!user || user.status !== "ACTIVE" || !isPasswordTokenValid(resetToken, user)) {
      throw badRequest("Ce lien n'est plus valable. Demandez-en un nouveau.", "INVALID_TOKEN");
    }
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword), passwordChangedAt: new Date() } });
    return { message: "Mot de passe enregistré." };
  }

  /**
   * Deactivates a user account (Section 6.1).
   */
  static async deactivateAccount(userId: string) {
    return await prisma.user.update({
      where: { id: userId },
      data: { status: "DEACTIVATED" },
    });
  }
}
