import { TokenPayload } from "./auth";
import { forbidden, notFound } from "./errors";

export function requireOrg(user?: TokenPayload): string {
  if (!user?.orgId) throw forbidden("Aucune organisation associée.");
  return user.orgId;
}

export function requireHotel(user?: TokenPayload): string {
  if (!user?.hotelId) throw forbidden("Aucun hôtel associé.");
  return user.hotelId;
}

/**
 * Tenant isolation: the record must belong to the caller's organization or hotel.
 * Answers 404 so that an outsider cannot tell whether the record exists.
 */
export function assertOwner(
  record: { organizationId?: string; establishmentId?: string },
  user: TokenPayload | undefined,
  message: string
) {
  const asOrg = !!user?.orgId && record.organizationId === user.orgId;
  const asHotel = !!user?.hotelId && record.establishmentId === user.hotelId;
  if (!asOrg && !asHotel) throw notFound(message);
}
