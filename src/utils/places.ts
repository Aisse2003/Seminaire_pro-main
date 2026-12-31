import type { Prisma } from "@prisma/client";
import { CITY_PARTS, REGIONS, SITES } from "../data/places";

const same = (a: string, b: string) => a.localeCompare(b, "fr", { sensitivity: "base" }) === 0;
const find = <T>(list: Record<string, T>, name: string) => Object.entries(list).find(([k]) => same(k, name))?.[1];
const inCities = (names: string[]): Prisma.EstablishmentWhereInput => ({ city: { in: names, mode: "insensitive" } });

/** Region of a known commune, so that a listing never says "Kolda, région de Dakar". */
export const regionOf = (city: string) =>
  Object.entries(REGIONS).find(([, departments]) => Object.values(departments).some((l) => l.some((c) => same(c, city))))?.[0];

/** The city filter also accepts a tourist site or a large city made of several communes. */
export function placeWhere({ region, department, city }: { region?: string; department?: string; city?: string }): Prisma.EstablishmentWhereInput[] {
  const where: Prisma.EstablishmentWhereInput[] = [];
  if (region) {
    const departments = find(REGIONS, region);
    where.push({ OR: [{ region: { contains: region, mode: "insensitive" } }, ...(departments ? [inCities(Object.values(departments).flat())] : [])] });
  }
  if (department) where.push(inCities(find(Object.assign({}, ...Object.values(REGIONS)) as Record<string, string[]>, department) ?? []));
  if (city) {
    const site = SITES.find((s) => same(s.name, city));
    const parts = find(CITY_PARTS, city);
    if (site) where.push(inCities(site.communes));
    else if (parts) where.push(inCities([city, ...parts]));
    else where.push({ city: regionOf(city) ? { equals: city, mode: "insensitive" } : { contains: city, mode: "insensitive" } });
  }
  return where;
}
