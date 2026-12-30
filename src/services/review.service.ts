import { prisma } from "../config/db";
import { CreateReviewInput } from "../dtos";
import { TokenPayload } from "../utils/auth";
import { assertOwner } from "../utils/access";
import { conflict, notFound } from "../utils/errors";
import { NotificationService } from "./notification.service";

export class ReviewService {
  /**
   * Submits a post-event review (Restricted to verified completed activities).
   */
  static async createReview(input: CreateReviewInput, user: TokenPayload) {
    const reservation = await prisma.reservation.findUnique({
      where: { id: input.reservationId },
      include: { review: true },
    });

    if (!reservation) {
      throw notFound("Réservation non trouvée.");
    }
    assertOwner(reservation, user, "Réservation non trouvée.");
    if (reservation.review) {
      throw conflict("Vous avez déjà donné votre avis sur cette réservation.");
    }

    // Ensure reservation is actually completed
    const completed = ["FULLY_PAID", "ACTIVITE_REALISEE", "CLOTUREE"].includes(reservation.status) && reservation.endDate < new Date();
    if (!completed) {
      throw conflict("Seules les organisations ayant effectivement réalisé une activité peuvent publier une évaluation.");
    }

    const ratingGlobal =
      (input.ratingService +
        input.ratingRoom +
        input.ratingBedrooms +
        input.ratingCatering +
        input.ratingWifi +
        input.ratingValue) / 6;

    return await prisma.$transaction(async (tx) => {
      const review = await tx.review.create({
        data: {
          reservationId: input.reservationId,
          establishmentId: reservation.establishmentId,
          userId: user.userId,
          ratingGlobal: Math.round(ratingGlobal * 10) / 10,
          ratingService: input.ratingService,
          ratingRoom: input.ratingRoom,
          ratingBedrooms: input.ratingBedrooms,
          ratingCatering: input.ratingCatering,
          ratingWifi: input.ratingWifi,
          ratingValue: input.ratingValue,
          comment: input.comment,
          isModerated: false, // Requires admin moderation before public display
        },
      });

      // Audit Log
      await tx.auditLog.create({
        data: {
          userId: user.userId,
          action: "SUBMIT_REVIEW",
          entity: "Review",
          entityId: review.id,
          payloadAfter: JSON.stringify({ ratingGlobal }),
        },
      });

      return review;
    });
  }

  /**
   * Reviews waiting for moderation.
   */
  static async getPending() {
    return await prisma.review.findMany({
      where: { isModerated: false, rejectedAt: null },
      include: {
        establishment: { select: { id: true, name: true, city: true } },
        reservation: { select: { bookingNumber: true, organization: { select: { legalName: true } } } },
        user: { select: { firstName: true, lastName: true } },
      },
      orderBy: { createdAt: "asc" },
    });
  }

  /**
   * Moderates an evaluation (Super Admin / Moderator).
   */
  static async moderateReview(reviewId: string, approve: boolean, user: TokenPayload) {
    const review = await prisma.review.update({
      where: { id: reviewId },
      data: { isModerated: approve, rejectedAt: approve ? null : new Date() },
    });
    await prisma.auditLog.create({
      data: { userId: user.userId, action: "MODERATE_REVIEW", entity: "Review", entityId: reviewId, payloadAfter: JSON.stringify({ approve }) },
    });
    if (approve) {
      await NotificationService.notifyHotels([review.establishmentId], "Nouvel avis publié", `Note : ${review.ratingGlobal}/5.`);
    }
    return review;
  }
}
