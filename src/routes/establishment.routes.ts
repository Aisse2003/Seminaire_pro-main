import { Router } from "express";
import { EstablishmentController } from "../controllers/establishment.controller";
import { authenticate, optionalAuth } from "../middlewares/auth.middleware";
import { authorizeRoles } from "../middlewares/rbac.middleware";
import { CENTERS, CITY_PARTS, REGIONS, SITES } from "../data/places";
import { validate } from "../middlewares/validate.middleware";
import {
  UpdateHotelProfileSchema,
  CreateMeetingRoomSchema,
  CreateBedroomSchema,
  CreatePackageSchema,
  CreateAvailabilityBlockSchema,
  EquipmentSchema,
  CateringSchema,
  AddHotelUserSchema,
} from "../dtos";

const router = Router();

// Public Search Endpoints
router.get("/search", EstablishmentController.search);
router.get("/map", EstablishmentController.mapSearch);
router.get("/places", (_req, res) => {
  res.set("Cache-Control", "public, max-age=3600").json({ success: true, data: { regions: REGIONS, cityParts: CITY_PARTS, sites: SITES, centers: CENTERS } });
});

// These named routes must stay above "/:id", otherwise their name is read as an establishment id
router.get(
  "/dashboard",
  authenticate,
  authorizeRoles(["HOTEL_ADMIN", "HOTEL_COMMERCIAL", "HOTEL_RESERVATION", "HOTEL_FINANCE"]),
  EstablishmentController.getDashboard
);

router.get(
  "/availability-blocks",
  authenticate,
  authorizeRoles(["HOTEL_ADMIN", "HOTEL_COMMERCIAL", "HOTEL_RESERVATION", "HOTEL_FINANCE", "HOTEL_RECEPTION"]),
  EstablishmentController.getAvailabilityBlocks
);

router.get(
  "/statistics",
  authenticate,
  authorizeRoles(["HOTEL_ADMIN", "HOTEL_COMMERCIAL", "HOTEL_RESERVATION", "HOTEL_FINANCE"]),
  EstablishmentController.getStatistics
);

router.get("/users", authenticate, authorizeRoles(["HOTEL_ADMIN"]), EstablishmentController.getUsers);

router.get("/:id", optionalAuth, EstablishmentController.getById);

// Protected Hotel Partner Endpoints
router.use(authenticate);

router.put(
  "/my-profile",
  authorizeRoles(["HOTEL_ADMIN"]),
  validate(UpdateHotelProfileSchema),
  EstablishmentController.updateProfile
);

router.post(
  "/meeting-rooms",
  authorizeRoles(["HOTEL_ADMIN"]),
  validate(CreateMeetingRoomSchema),
  EstablishmentController.addMeetingRoom
);

router.post(
  "/bedrooms",
  authorizeRoles(["HOTEL_ADMIN"]),
  validate(CreateBedroomSchema),
  EstablishmentController.addBedroom
);

router.post(
  "/packages",
  authorizeRoles(["HOTEL_ADMIN"]),
  validate(CreatePackageSchema),
  EstablishmentController.addPackage
);

router.post(
  "/availability-blocks",
  authorizeRoles(["HOTEL_RESERVATION", "HOTEL_ADMIN"]),
  validate(CreateAvailabilityBlockSchema),
  EstablishmentController.addAvailabilityBlock
);

const hotelAdmin = authorizeRoles(["HOTEL_ADMIN"]);
router.put("/meeting-rooms/:id", hotelAdmin, validate(CreateMeetingRoomSchema), EstablishmentController.updateMeetingRoom);
router.delete("/meeting-rooms/:id", hotelAdmin, EstablishmentController.removeMeetingRoom);
router.put("/bedrooms/:id", hotelAdmin, validate(CreateBedroomSchema), EstablishmentController.updateBedroom);
router.delete("/bedrooms/:id", hotelAdmin, EstablishmentController.removeBedroom);
router.put("/packages/:id", hotelAdmin, validate(CreatePackageSchema), EstablishmentController.updatePackage);
router.delete("/packages/:id", hotelAdmin, EstablishmentController.removePackage);
router.post("/equipments", hotelAdmin, validate(EquipmentSchema), EstablishmentController.addEquipment);
router.put("/equipments/:id", hotelAdmin, validate(EquipmentSchema), EstablishmentController.updateEquipment);
router.delete("/equipments/:id", hotelAdmin, EstablishmentController.removeEquipment);
router.post("/catering-options", hotelAdmin, validate(CateringSchema), EstablishmentController.addCatering);
router.put("/catering-options/:id", hotelAdmin, validate(CateringSchema), EstablishmentController.updateCatering);
router.delete("/catering-options/:id", hotelAdmin, EstablishmentController.removeCatering);
router.post("/users", hotelAdmin, validate(AddHotelUserSchema), EstablishmentController.addUser);
router.delete("/users/:userId", hotelAdmin, EstablishmentController.removeUser);
router.delete("/availability-blocks/:id", authorizeRoles(["HOTEL_RESERVATION", "HOTEL_ADMIN"]), EstablishmentController.removeAvailabilityBlock);

export default router;
