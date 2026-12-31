import { EstablishmentType, Prisma, RoomLayoutType } from "@prisma/client";
import { prisma } from "../config/db";
import {
  UpdateHotelProfileInput,
  CreateMeetingRoomInput,
  CreateBedroomInput,
  CreatePackageInput,
  CreateAvailabilityBlockInput,
  AddHotelUserInput,
  EquipmentInput,
  CateringInput,
} from "../dtos";

import { TokenPayload } from "../utils/auth";
import { badRequest, conflict, notFound } from "../utils/errors";
import { inviteMember, memberUser } from "./invitation.service";
import { lockEstablishment, occupying, overlapping } from "./availability.service";
import { HELD_BY_PLATFORM } from "./payment.service";
import { placeWhere, regionOf } from "../utils/places";

export class EstablishmentService {
  /**
   * Multicriteria search for active, validated establishments.
   */
  static async search(filters: {
    city?: string;
    standingStars?: number;
    type?: EstablishmentType;
    participantCount?: number;
    layoutType?: RoomLayoutType;
    maxRoomPrice?: number;
    startDate?: Date;
    endDate?: Date;
    region?: string;
    department?: string;
    bedroomCount?: number;
    equipment?: string;
    minRating?: number;
    page?: number;
    limit?: number;
  }) {
    const page = filters.page || 1;
    const limit = filters.limit || 10;
    const { participantCount, layoutType, maxRoomPrice, startDate, endDate } = filters;

    // Rooms that fit the request
    const roomWhere: Prisma.MeetingRoomWhereInput = {
      isActive: true,
      ...(maxRoomPrice && { fullDayPriceCfa: { lte: maxRoomPrice } }),
      ...((participantCount || layoutType) && {
        layouts: { some: { ...(layoutType && { layoutType }), ...(participantCount && { maxCapacity: { gte: participantCount } }) } },
      }),
    };
    const whereClause: Prisma.EstablishmentWhereInput = {
      status: "ACTIVE", // Only show validated establishments publicly
      AND: placeWhere(filters),
      ...(filters.standingStars && { standingStars: filters.standingStars }),
      ...(filters.type && { type: filters.type }),
      ...(filters.bedroomCount && { bedrooms: { some: { stockQuantity: { gte: filters.bedroomCount } } } }),
      ...(filters.equipment && { equipments: { some: { name: { contains: filters.equipment, mode: "insensitive" } } } }),
    };
    if (filters.minRating) {
      const rated = await prisma.review.groupBy({
        by: ["establishmentId"],
        where: { isModerated: true },
        having: { ratingGlobal: { _avg: { gte: filters.minRating } } },
      });
      whereClause.AND = [...placeWhere(filters), { id: { in: rated.map((r) => r.establishmentId) } }];
    }

    if (startDate && endDate) {
      const blocks = await prisma.availabilityBlock.findMany({
        where: { isBlocked: true, ...overlapping(startDate, endDate) },
        select: { establishmentId: true, meetingRoomId: true },
      });
      roomWhere.id = { notIn: blocks.flatMap((b) => b.meetingRoomId ?? []) };
      roomWhere.reservations = { none: { ...overlapping(startDate, endDate), ...occupying() } };
      whereClause.id = { notIn: blocks.filter((b) => !b.meetingRoomId).map((b) => b.establishmentId) };
    }
    const filterRooms = !!(participantCount || layoutType || maxRoomPrice || (startDate && endDate));
    if (filterRooms) whereClause.meetingRooms = { some: roomWhere };

    const [total, data] = await Promise.all([
      prisma.establishment.count({ where: whereClause }),
      prisma.establishment.findMany({
        where: whereClause,
        skip: (page - 1) * limit,
        take: limit,
        include: {
          meetingRooms: { where: roomWhere, include: { layouts: true } },
          bedrooms: true,
          packages: true,
          reviews: {
            where: { isModerated: true },
            select: { ratingGlobal: true },
          },
        },
        orderBy: [{ standingStars: "desc" }, { name: "asc" }],
      }),
    ]);

    return {
      // Administrative details are not public
      data: data.map(({ ninea, rccm, subscriptionTier, ...hotel }) => hotel),
      meta: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Geospatial map search (Haversine formula approximation).
   */
  static async mapSearch(latitude: number, longitude: number, radiusKm: number = 10) {
    const establishments = await prisma.establishment.findMany({
      where: {
        status: "ACTIVE",
        latitude: { not: null },
        longitude: { not: null },
      },
      select: {
        id: true,
        name: true,
        type: true,
        standingStars: true,
        address: true,
        city: true,
        latitude: true,
        longitude: true,
        coverImageUrl: true,
      },
    });

    // Haversine distance filter
    const R = 6371; // Earth radius in km
    const filtered = establishments.filter((est) => {
      if (!est.latitude || !est.longitude) return false;
      const dLat = ((est.latitude - latitude) * Math.PI) / 180;
      const dLon = ((est.longitude - longitude) * Math.PI) / 180;
      const a =
        Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos((latitude * Math.PI) / 180) *
          Math.cos((est.latitude * Math.PI) / 180) *
          Math.sin(dLon / 2) *
          Math.sin(dLon / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      const distance = R * c;
      return distance <= radiusKm;
    });

    return filtered;
  }

  /**
   * Retrieves complete establishment profile with all inventories and verified reviews.
   * An establishment that is not published is visible to its own staff only.
   */
  static async getById(id: string, user?: TokenPayload) {
    const establishment = await prisma.establishment.findUnique({
      where: { id },
      include: {
        meetingRooms: {
          where: { isActive: true },
          include: { layouts: true },
          orderBy: { createdAt: "asc" },
        },
        bedrooms: true,
        equipments: true,
        cateringOptions: true,
        packages: true,
        reviews: {
          where: { isModerated: true },
          include: {
            user: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    const isStaff = !!establishment && user?.hotelId === establishment.id;
    if (!establishment || (establishment.status !== "ACTIVE" && !isStaff)) {
      throw notFound("Établissement non trouvé.");
    }
    if (isStaff) return establishment;

    const { ninea, rccm, subscriptionTier, ...publicProfile } = establishment;
    return publicProfile;
  }

  /**
   * Updates partner establishment profile.
   */
  static async updateProfile(establishmentId: string, input: UpdateHotelProfileInput) {
    return await prisma.establishment.update({
      where: { id: establishmentId },
      data: { ...input, region: (input.city && regionOf(input.city)) || input.region },
    });
  }

  /**
   * Adds a meeting room with layout capacities.
   */
  static async addMeetingRoom(establishmentId: string, input: CreateMeetingRoomInput) {
    return await prisma.meetingRoom.create({
      data: {
        establishmentId,
        name: input.name,
        areaSqm: input.areaSqm,
        halfDayPriceCfa: input.halfDayPriceCfa,
        fullDayPriceCfa: input.fullDayPriceCfa,
        description: input.description,
        photoUrls: input.photoUrls,
        layouts: {
          createMany: {
            data: input.layouts,
          },
        },
      },
      include: { layouts: true },
    });
  }

  /**
   * Adds bedroom inventory stock.
   */
  static async addBedroom(establishmentId: string, input: CreateBedroomInput) {
    return await prisma.bedroom.create({
      data: {
        establishmentId,
        roomType: input.roomType,
        stockQuantity: input.stockQuantity,
        maxOccupancy: input.maxOccupancy,
        pricePerNightCfa: input.pricePerNightCfa,
        description: input.description,
      },
    });
  }

  /**
   * Adds an event package.
   */
  static async addPackage(establishmentId: string, input: CreatePackageInput) {
    return await prisma.package.create({
      data: {
        establishmentId,
        name: input.name,
        pricePerPersonCfa: input.pricePerPersonCfa,
        description: input.description,
      },
    });
  }

  /** Updates a room of the hotel. Its layouts are replaced by the ones received. */
  static async updateMeetingRoom(establishmentId: string, id: string, input: CreateMeetingRoomInput) {
    const { layouts, ...room } = input;
    return await prisma.$transaction(async (tx) => {
      const { count } = await tx.meetingRoom.updateMany({ where: { id, establishmentId, isActive: true }, data: room });
      if (!count) throw notFound("Salle non trouvée.");
      await tx.roomLayout.deleteMany({ where: { meetingRoomId: id } });
      await tx.roomLayout.createMany({ data: layouts.map((l) => ({ ...l, meetingRoomId: id })) });
      return await tx.meetingRoom.findUnique({ where: { id }, include: { layouts: true } });
    });
  }

  /** Hides the room instead of deleting it, so that past reservations keep their history. */
  static async removeMeetingRoom(establishmentId: string, id: string) {
    return await prisma.$transaction(async (tx) => {
      await lockEstablishment(tx, establishmentId);
      const booked = await tx.reservation.findFirst({
        where: { meetingRoomId: id, establishmentId, endDate: { gt: new Date() }, ...occupying() },
      });
      if (booked) throw conflict("Cette salle a des réservations à venir. Elle ne peut pas être retirée.");
      const { count } = await tx.meetingRoom.updateMany({ where: { id, establishmentId, isActive: true }, data: { isActive: false } });
      if (!count) throw notFound("Salle non trouvée.");
      return { id };
    });
  }

  static async updateBedroom(establishmentId: string, id: string, input: CreateBedroomInput) {
    const { count } = await prisma.bedroom.updateMany({ where: { id, establishmentId }, data: input });
    if (!count) throw notFound("Chambre non trouvée.");
    return await prisma.bedroom.findUnique({ where: { id } });
  }

  static async removeBedroom(establishmentId: string, id: string) {
    const { count } = await prisma.bedroom.deleteMany({ where: { id, establishmentId } });
    if (!count) throw notFound("Chambre non trouvée.");
    return { id };
  }

  static async updatePackage(establishmentId: string, id: string, input: CreatePackageInput) {
    const { count } = await prisma.package.updateMany({ where: { id, establishmentId }, data: input });
    if (!count) throw notFound("Forfait non trouvé.");
    return await prisma.package.findUnique({ where: { id } });
  }

  static async removePackage(establishmentId: string, id: string) {
    const { count } = await prisma.package.deleteMany({ where: { id, establishmentId } });
    if (!count) throw notFound("Forfait non trouvé.");
    return { id };
  }

  static async addEquipment(establishmentId: string, input: EquipmentInput) {
    return await prisma.equipment.create({ data: { ...input, establishmentId } });
  }

  static async updateEquipment(establishmentId: string, id: string, input: EquipmentInput) {
    const { count } = await prisma.equipment.updateMany({ where: { id, establishmentId }, data: input });
    if (!count) throw notFound("Équipement non trouvé.");
    return await prisma.equipment.findUnique({ where: { id } });
  }

  static async removeEquipment(establishmentId: string, id: string) {
    const { count } = await prisma.equipment.deleteMany({ where: { id, establishmentId } });
    if (!count) throw notFound("Équipement non trouvé.");
    return { id };
  }

  static async addCatering(establishmentId: string, input: CateringInput) {
    return await prisma.cateringOption.create({ data: { ...input, establishmentId } });
  }

  static async updateCatering(establishmentId: string, id: string, input: CateringInput) {
    const { count } = await prisma.cateringOption.updateMany({ where: { id, establishmentId }, data: input });
    if (!count) throw notFound("Formule de restauration non trouvée.");
    return await prisma.cateringOption.findUnique({ where: { id } });
  }

  static async removeCatering(establishmentId: string, id: string) {
    const { count } = await prisma.cateringOption.deleteMany({ where: { id, establishmentId } });
    if (!count) throw notFound("Formule de restauration non trouvée.");
    return { id };
  }

  /** Staff of the hotel. */
  static async getUsers(establishmentId: string) {
    return await prisma.establishmentUser.findMany({ where: { establishmentId }, include: { user: memberUser }, orderBy: { createdAt: "asc" } });
  }

  static async addUser(establishmentId: string, input: AddHotelUserInput) {
    const { name } = await prisma.establishment.findUniqueOrThrow({ where: { id: establishmentId }, select: { name: true } });
    return await inviteMember(input, name, (tx, userId) =>
      tx.establishmentUser.create({ data: { establishmentId, userId, role: input.role }, include: { user: memberUser } })
    );
  }

  static async removeUser(establishmentId: string, userId: string, currentUserId: string) {
    if (userId === currentUserId) throw badRequest("Vous ne pouvez pas retirer votre propre accès.");
    const { count } = await prisma.establishmentUser.deleteMany({ where: { establishmentId, userId } });
    if (!count) throw notFound("Collaborateur non trouvé.");
    return { userId };
  }

  /** Occupancy of the next 30 days, cancellations, ratings and commissions owed to the platform. */
  static async getStatistics(establishmentId: string) {
    const DAY = 24 * 3600 * 1000;
    const start = new Date();
    start.setUTCHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + 30 * DAY);

    const [roomCount, upcoming, cancelledCount, rating, reviews, commissions] = await Promise.all([
      prisma.meetingRoom.count({ where: { establishmentId, isActive: true } }),
      prisma.reservation.findMany({
        where: { establishmentId, meetingRoomId: { not: null }, meetingRoom: { isActive: true }, ...overlapping(start, end), ...occupying() },
        select: { meetingRoomId: true, startDate: true, endDate: true },
      }),
      prisma.reservation.count({ where: { establishmentId, status: "CANCELLED" } }),
      prisma.review.aggregate({ where: { establishmentId, isModerated: true }, _avg: { ratingGlobal: true }, _count: true }),
      prisma.review.findMany({
        where: { establishmentId, isModerated: true },
        select: { id: true, ratingGlobal: true, comment: true, createdAt: true },
        orderBy: { createdAt: "desc" },
        take: 5,
      }),
      prisma.commission.findMany({
        where: { establishmentId },
        include: { reservation: { select: { bookingNumber: true, totalPriceCfa: true, _count: { select: { payments: { where: HELD_BY_PLATFORM } } } } } },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    // A room counts as occupied for a day as soon as a reservation touches that day
    const busy = new Set<string>();
    for (const r of upcoming) {
      for (let d = 0; d < 30; d++) {
        const from = start.getTime() + d * DAY;
        if (r.startDate.getTime() < from + DAY && r.endDate.getTime() > from) busy.add(`${r.meetingRoomId}:${d}`);
      }
    }

    return {
      occupancyRate: roomCount ? Math.round((busy.size / (roomCount * 30)) * 100) : 0,
      cancelledCount,
      averageRating: rating._avg.ratingGlobal,
      reviewCount: rating._count,
      reviews,
      commissions,
    };
  }

  /** Current and future periods declared by the hotel. */
  static async getAvailabilityBlocks(establishmentId: string) {
    return await prisma.availabilityBlock.findMany({
      where: { establishmentId, endDate: { gt: new Date() } },
      orderBy: { startDate: "asc" },
    });
  }

  /**
   * Adds an availability block or seasonal price adjustment.
   */
  static async addAvailabilityBlock(establishmentId: string, input: CreateAvailabilityBlockInput) {
    const startDate = new Date(input.startDate);
    const endDate = new Date(input.endDate);
    if (input.meetingRoomId) {
      const room = await prisma.meetingRoom.findFirst({ where: { id: input.meetingRoomId, establishmentId } });
      if (!room) throw badRequest("Cette salle n'appartient pas à votre établissement.");
    }
    return await prisma.$transaction(async (tx) => {
      await lockEstablishment(tx, establishmentId);
      if (input.isBlocked) {
        const booked = await tx.reservation.findFirst({
          where: {
            establishmentId,
            ...(input.meetingRoomId && { meetingRoomId: input.meetingRoomId }),
            ...overlapping(startDate, endDate),
            ...occupying(),
          },
        });
        if (booked) throw conflict(`La réservation ${booked.bookingNumber} occupe déjà ces dates.`);
      }
      return await tx.availabilityBlock.create({
        data: {
          establishmentId,
          meetingRoomId: input.meetingRoomId,
          startDate,
          endDate,
          reason: input.reason,
          isBlocked: input.isBlocked,
          priceMultiplier: input.priceMultiplier,
        },
      });
    });
  }

  static async removeAvailabilityBlock(establishmentId: string, id: string) {
    const { count } = await prisma.availabilityBlock.deleteMany({ where: { id, establishmentId } });
    if (!count) throw notFound("Période non trouvée.");
    return { id };
  }

  /**
   * Hotel Partner Dashboard metrics.
   */
  static async getDashboard(establishmentId: string) {
    const [quotesCount, reservationsCount, pendingQuotes, totalRevenue] = await Promise.all([
      prisma.quote.count({ where: { establishmentId } }),
      prisma.reservation.count({ where: { establishmentId } }),
      prisma.quote.count({ where: { establishmentId, status: "PENDING" } }),
      prisma.reservation.aggregate({
        where: { establishmentId, status: { in: ["DEPOSIT_PAID", "FULLY_PAID", "ACTIVITE_REALISEE", "CLOTUREE"] } },
        _sum: { totalPriceCfa: true },
      }),
    ]);

    return {
      quotesCount,
      reservationsCount,
      pendingQuotes,
      totalRevenue: totalRevenue._sum.totalPriceCfa || 0,
    };
  }
}
