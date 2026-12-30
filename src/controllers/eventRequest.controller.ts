import { EventRequestService } from "../services/eventRequest.service";
import { requireHotel, requireOrg } from "../utils/access";
import { respond } from "../utils/respond";

export class EventRequestController {
  static create = respond((req) => EventRequestService.save(req.body, req.user!), 201);
  static updateDraft = respond((req) => EventRequestService.save(req.body, req.user!, req.params.id));
  static removeDraft = respond((req) => EventRequestService.removeDraft(req.params.id, req.user!));
  static decline = respond((req) => EventRequestService.decline(req.params.id, req.user!, req.body.reason));
  static list = respond((req) => EventRequestService.listByOrganization(requireOrg(req.user), req.query.status as string | undefined));
  static listReceived = respond((req) => EventRequestService.listByEstablishment(requireHotel(req.user)));
  static getById = respond((req) => EventRequestService.getById(req.params.id, req.user!));
  static sendReminder = respond((req) => EventRequestService.sendReminder(req.params.id, req.user!));
  static getMessages = respond((req) => EventRequestService.getMessages(req.params.id, req.user!));
  static sendMessage = respond((req) => EventRequestService.sendMessage(req.params.id, req.user!, req.body), 201);
  static generateComparisonMatrix = respond((req) => EventRequestService.generateComparisonMatrix(req.params.id, req.user!));
}
