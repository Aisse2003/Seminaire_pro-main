import { Prisma, User } from "@prisma/client";
import { randomBytes } from "crypto";
import { prisma } from "../config/db";
import { isProduction } from "../config/env";
import { createPasswordToken, hashPassword } from "../utils/auth";
import { conflict } from "../utils/errors";
import { passwordLink } from "./auth.service";
import { MailService } from "./mail.service";

interface Person {
  email: string;
  phone: string;
  firstName: string;
  lastName: string;
}

/**
 * Finds or creates the account of a colleague, attaches it, then sends the link to choose a password.
 * A session carries a single organization or hotel, so an account already attached elsewhere is refused.
 */
export async function inviteMember<T extends object>(
  person: Person,
  structureName: string,
  attach: (tx: Prisma.TransactionClient, userId: string) => Promise<T>
): Promise<T & { invitationUrl?: string }> {
  const existing = await prisma.user.findUnique({
    where: { email: person.email },
    include: { organizationUsers: true, establishmentUsers: true },
  });
  if (existing && (existing.organizationUsers.length || existing.establishmentUsers.length || existing.globalRole !== "USER")) {
    throw conflict("Cette adresse est déjà utilisée par un compte de la plateforme.");
  }

  // Unusable random password until the person opens the invitation link
  const passwordHash = existing ? "" : await hashPassword(randomBytes(32).toString("hex"));
  let created: User | null = null;
  const member = await prisma.$transaction(async (tx) => {
    if (!existing) {
      created = await tx.user.create({
        data: {
          email: person.email,
          phone: person.phone,
          firstName: person.firstName,
          lastName: person.lastName,
          passwordHash,
          globalRole: "USER",
          status: "ACTIVE",
        },
      });
    }
    return await attach(tx, existing?.id ?? created!.id);
  });
  if (!created) return member;

  const user = created as User;
  const invitationUrl = passwordLink(createPasswordToken(user, "7d"));
  await MailService.send(
    user.email,
    `${structureName} vous invite sur SeminairePro`,
    `Bonjour ${user.firstName},\n\nChoisissez votre mot de passe avec ce lien, valable 7 jours :\n${invitationUrl}`
  );
  // Without SMTP, the administrator can pass the link on. Never in production.
  return { ...member, ...(!MailService.enabled && !isProduction && { invitationUrl }) };
}

export const memberUser = { select: { id: true, email: true, firstName: true, lastName: true, phone: true, status: true } } as const;
