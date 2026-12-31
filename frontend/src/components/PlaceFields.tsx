import { useId, useState, type ReactNode } from "react";
import { useApi } from "../lib/api";

type Point = [number, number];
interface Places {
  regions: Record<string, Record<string, string[]>>;
  cityParts: Record<string, string[]>;
  sites: { name: string; communes: string[]; center: Point }[];
  centers: Record<string, Point>;
}
export const usePlaces = () => useApi<Places>("/establishments/places").data;

/** Centre de la carte : le lieu lui-même, sinon le chef-lieu de son département. */
export function centerOf(p: Places | undefined, region: string, department: string, city: string): { name: string; center: Point; exact: boolean } {
  const exact = p?.sites.find((s) => s.name === city)?.center ?? p?.centers[city];
  if (exact) return { name: city, center: exact, exact: true };
  const near = department || (p && Object.values(p.regions).flatMap(Object.entries).find(([, l]) => (l as string[]).includes(city))?.[0]) || region || "Dakar";
  return { name: near, center: p?.centers[near] ?? [14.6937, -17.4441], exact: !city };
}

function Select({ label, name, value, onChange, required, children }: { label: string; name?: string; value: string; onChange: (v: string) => void; required?: boolean; children: ReactNode }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label><select id={id} name={name} value={value} required={required} onChange={(e) => onChange(e.target.value)}>{children}</select></div>;
}
const options = (list: string[]) => list.map((x) => <option key={x}>{x}</option>);

/** Région, département, puis ville ou site touristique. Chaque choix réduit les suivants. */
export function PlaceSearch({ initial }: { initial?: { region: string; department: string; city: string } }) {
  const p = usePlaces();
  const [region, setRegion] = useState(initial?.region ?? "");
  const [department, setDepartment] = useState(initial?.department ?? "");
  const [city, setCity] = useState(initial?.city ?? "");
  const departments = Object.entries(p?.regions ?? {}).filter(([r]) => !region || r === region).flatMap(([, d]) => Object.entries(d)).sort(([a], [b]) => a.localeCompare(b, "fr"));
  const groups = departments.filter(([d]) => !department || d === department);
  const communes = new Set(groups.flatMap(([, l]) => l));
  const sites = p?.sites.filter((s) => s.communes.some((c) => communes.has(c))) ?? [];

  return (
    <>
      <Select label="Région" name="region" value={region} onChange={(v) => { setRegion(v); setDepartment(""); setCity(""); }}>
        <option value="">Tout le Sénégal</option>{options(p ? Object.keys(p.regions) : region ? [region] : [])}
      </Select>
      <Select label="Département" name="departement" value={department} onChange={(v) => { setDepartment(v); setCity(""); }}>
        <option value="">Tous</option>{options(p ? departments.map(([d]) => d) : department ? [department] : [])}
      </Select>
      <Select label="Ville ou site touristique" name="ville" value={city} onChange={setCity}>
        <option value="">Toutes</option>
        {!p && city && <option>{city}</option>}
        {sites.length > 0 && <optgroup label="Sites touristiques">{options(sites.map((s) => s.name))}</optgroup>}
        {groups.map(([d, list]) => <optgroup key={d} label={d}>{list.map((c) => <option key={c} value={c}>{p?.cityParts[c] ? `${c}, toute la ville` : c}</option>)}</optgroup>)}
      </Select>
    </>
  );
}

/** Adresse d'un établissement : la commune vient de la liste, pour que les filtres la retrouvent. */
export function PlaceFields({ region: r0 = "", city: c0 = "" }: { region?: string; city?: string }) {
  const p = usePlaces();
  const [region, setRegion] = useState(r0);
  const [picked, setPicked] = useState<string | null>(null);
  const [city, setCity] = useState(c0);
  const departments = p?.regions[region] ?? {};
  const department = picked ?? Object.keys(departments).find((d) => departments[d].includes(city)) ?? "";
  const list = (departments[department] ?? []).filter((c) => !p?.cityParts[c] || c === c0);
  return (
    <>
      <Select label="Région" name="region" value={region} required onChange={(v) => { setRegion(v); setPicked(""); setCity(""); }}>
        <option value="">Choisir</option>{options(p ? Object.keys(p.regions) : region ? [region] : [])}
      </Select>
      <Select label="Département" value={department} onChange={(v) => { setPicked(v); setCity(""); }}>
        <option value="">Choisir</option>{options(Object.keys(departments))}
      </Select>
      <Select label="Ville ou commune" name="city" value={city} required onChange={setCity}>
        <option value="">{department ? "Choisir" : "Choisissez d'abord le département"}</option>
        {city && !list.includes(city) && <option>{city}</option>}
        {options(list)}
      </Select>
    </>
  );
}
