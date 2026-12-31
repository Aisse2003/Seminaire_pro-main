import { EstablishmentType, RoomLayoutType } from "@prisma/client";
import { Request, Response, NextFunction } from "express";
import { EstablishmentService } from "../services/establishment.service";
import { AuthenticatedRequest } from "../middlewares/auth.middleware";
import { requireHotel } from "../utils/access";
import { badRequest } from "../utils/errors";
import { respond } from "../utils/respond";

export class EstablishmentController {
  static async search(req: Request, res: Response, next: NextFunction) {
    try {
      const q = req.query;
      const positive = (v: unknown) => (Number(v) > 0 ? Number(v) : undefined);
      const day = (v: unknown) => (typeof v === "string" && !isNaN(Date.parse(v)) ? new Date(v) : undefined);
      const startDate = day(q.startDate);
      const endDate = day(q.endDate);
      if (startDate && endDate && endDate <= startDate) {
        throw badRequest("La fin doit être après le début.");
      }
      const result = await EstablishmentService.search({
        city: typeof q.city === "string" ? q.city : undefined,
        standingStars: positive(q.standingStars),
        type: Object.values(EstablishmentType).find((t) => t === q.type),
        layoutType: Object.values(RoomLayoutType).find((l) => l === q.layoutType),
        participantCount: positive(q.participantCount),
        maxRoomPrice: positive(q.maxRoomPrice),
        region: typeof q.region === "string" ? q.region : undefined,
        department: typeof q.department === "string" ? q.department : undefined,
        equipment: typeof q.equipment === "string" ? q.equipment : undefined,
        bedroomCount: positive(q.bedroomCount),
        minRating: positive(q.minRating),
        startDate,
        endDate,
        page: Math.trunc(positive(q.page) ?? 1),
        limit: Math.min(100, Math.trunc(positive(q.limit) ?? 10)),
      });

      return res.status(200).json({
        success: true,
        data: result.data,
        meta: result.meta,
      });
    } catch (err) {
      next(err);
    }
  }

  static async mapSearch(req: Request, res: Response, next: NextFunction) {
    try {
      const lat = Number(req.query.latitude);
      const lng = Number(req.query.longitude);
      const radiusKm = req.query.radiusKm ? Number(req.query.radiusKm) : 10;

      if (isNaN(lat) || isNaN(lng)) {
        return res.status(400).json({
          success: false,
          error: { code: "VALIDATION_ERROR", message: "Coordonnées latitude/longitude requises." },
        });
      }

      const result = await EstablishmentService.mapSearch(lat, lng, radiusKm);
      return res.status(200).json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  }

  static async getById(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const establishment = await EstablishmentService.getById(req.params.id, req.user);
      return res.status(200).json({ success: true, data: establishment });
    } catch (err) {
      next(err);
    }
  }

  static async updateProfile(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const hotelId = req.user?.hotelId;
      if (!hotelId) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "Aucun hôtel associé." },
        });
      }

      const updated = await EstablishmentService.updateProfile(hotelId, req.body);
      return res.status(200).json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  }

  static async addMeetingRoom(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const hotelId = req.user?.hotelId;
      if (!hotelId) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "Aucun hôtel associé." },
        });
      }

      const room = await EstablishmentService.addMeetingRoom(hotelId, req.body);
      return res.status(201).json({ success: true, data: room });
    } catch (err) {
      next(err);
    }
  }

  static async addBedroom(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const hotelId = req.user?.hotelId;
      if (!hotelId) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "Aucun hôtel associé." },
        });
      }

      const bedroom = await EstablishmentService.addBedroom(hotelId, req.body);
      return res.status(201).json({ success: true, data: bedroom });
    } catch (err) {
      next(err);
    }
  }

  static async addPackage(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const hotelId = req.user?.hotelId;
      if (!hotelId) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "Aucun hôtel associé." },
        });
      }

      const pkg = await EstablishmentService.addPackage(hotelId, req.body);
      return res.status(201).json({ success: true, data: pkg });
    } catch (err) {
      next(err);
    }
  }

  static async addAvailabilityBlock(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const hotelId = req.user?.hotelId;
      if (!hotelId) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "Aucun hôtel associé." },
        });
      }

      const block = await EstablishmentService.addAvailabilityBlock(hotelId, req.body);
      return res.status(201).json({ success: true, data: block });
    } catch (err) {
      next(err);
    }
  }

  static async getDashboard(req: AuthenticatedRequest, res: Response, next: NextFunction) {
    try {
      const hotelId = req.user?.hotelId;
      if (!hotelId) {
        return res.status(403).json({
          success: false,
          error: { code: "FORBIDDEN", message: "Aucun hôtel associé." },
        });
      }

      const dashboard = await EstablishmentService.getDashboard(hotelId);
      return res.status(200).json({ success: true, data: dashboard });
    } catch (err) {
      next(err);
    }
  }

  static updateMeetingRoom = respond((req) => EstablishmentService.updateMeetingRoom(requireHotel(req.user), req.params.id, req.body));
  static removeMeetingRoom = respond((req) => EstablishmentService.removeMeetingRoom(requireHotel(req.user), req.params.id));
  static updateBedroom = respond((req) => EstablishmentService.updateBedroom(requireHotel(req.user), req.params.id, req.body));
  static removeBedroom = respond((req) => EstablishmentService.removeBedroom(requireHotel(req.user), req.params.id));
  static updatePackage = respond((req) => EstablishmentService.updatePackage(requireHotel(req.user), req.params.id, req.body));
  static removePackage = respond((req) => EstablishmentService.removePackage(requireHotel(req.user), req.params.id));
  static getAvailabilityBlocks = respond((req) => EstablishmentService.getAvailabilityBlocks(requireHotel(req.user)));
  static removeAvailabilityBlock = respond((req) => EstablishmentService.removeAvailabilityBlock(requireHotel(req.user), req.params.id));
  static addEquipment = respond((req) => EstablishmentService.addEquipment(requireHotel(req.user), req.body), 201);
  static updateEquipment = respond((req) => EstablishmentService.updateEquipment(requireHotel(req.user), req.params.id, req.body));
  static removeEquipment = respond((req) => EstablishmentService.removeEquipment(requireHotel(req.user), req.params.id));
  static addCatering = respond((req) => EstablishmentService.addCatering(requireHotel(req.user), req.body), 201);
  static updateCatering = respond((req) => EstablishmentService.updateCatering(requireHotel(req.user), req.params.id, req.body));
  static removeCatering = respond((req) => EstablishmentService.removeCatering(requireHotel(req.user), req.params.id));
  static getUsers = respond((req) => EstablishmentService.getUsers(requireHotel(req.user)));
  static addUser = respond((req) => EstablishmentService.addUser(requireHotel(req.user), req.body), 201);
  static removeUser = respond((req) => EstablishmentService.removeUser(requireHotel(req.user), req.params.userId, req.user!.userId));
  static getStatistics = respond((req) => EstablishmentService.getStatistics(requireHotel(req.user)));
}
