import { ReservationService } from "../services/reservation.service";
import { respond } from "../utils/respond";

export class ReservationController {
  static holdOption = respond((req) => ReservationService.holdOption(req.body, req.user!), 201);
  static list = respond((req) =>
    ReservationService.list({
      organizationId: req.user?.orgId,
      establishmentId: req.user?.hotelId,
      status: req.query.status as string | undefined,
    })
  );
  static getById = respond((req) => ReservationService.getById(req.params.id, req.user!));
  static approve = respond((req) => ReservationService.approve(req.body, req.user!));
  static cancel = respond((req) => ReservationService.cancel(req.params.id, req.user!, typeof req.body?.reason === "string" ? req.body.reason : undefined));
}
