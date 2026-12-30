import { lazy, Suspense, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Check, Plus } from "@phosphor-icons/react";
import { biggest, SeatPlan } from "../../components/SeatPlan";
import { Empty, Load, Stars } from "../../components/ui";
import { useApi } from "../../lib/api";
import { CITIES, fcfa, HOTEL_TYPES, layoutInText, LAYOUTS, num, plural } from "../../lib/format";
import { can } from "../../lib/permissions";
import { togglePicked, useSelection } from "../../lib/selection";
import { useSession } from "../../lib/session";
import type { Hotel, Layout, MapHotel } from "../../lib/types";

const MapView = lazy(() => import("../../components/MapView"));

export function PickButton({ hotel }: { hotel: { id: string; name: string } }) {
  const session = useSession();
  const picked = useSelection().some((h) => h.id === hotel.id);
  if (session && !can(session, "requestCreate")) return null;
  return (
    <button className={`btn ${picked ? "primary" : ""}`} aria-pressed={picked} onClick={() => togglePicked(hotel)}>
      {picked ? <Check size={18} aria-hidden /> : <Plus size={18} aria-hidden />}
      {picked ? "Sélectionné" : "Sélectionner"}
    </button>
  );
}

export function averageRating(h: Pick<Hotel, "reviews">) {
  if (!h.reviews?.length) return null;
  return (h.reviews.reduce((s, r) => s + r.ratingGlobal, 0) / h.reviews.length).toLocaleString("fr-FR", { maximumFractionDigits: 1 });
}

export default function Search() {
  const [params, setParams] = useSearchParams();
  const mapMode = params.get("vue") === "carte";
  const get = (k: string) => params.get(k) ?? "";

  function setView(view: string) {
    const next = new URLSearchParams(params);
    if (view) next.set("vue", view); else next.delete("vue");
    setParams(next);
  }

  return (
    <>
    <header className="band"><img src="/photos/hotel-piscine.webp" alt="" /><div><h1>Trouvez votre établissement</h1><p>Hôtels, résidences et centres de conférence partout au Sénégal</p></div></header>
    <div className="wrap search-page">
      <form
        key={params.toString()}
        className="filters"
        onSubmit={(e) => {
          e.preventDefault();
          const next = new URLSearchParams();
          new FormData(e.currentTarget).forEach((v, k) => v && next.set(k, String(v)));
          if (mapMode) next.set("vue", "carte");
          setParams(next);
        }}
      >
        <div className="field"><label htmlFor="ville">Ville</label>
          <input id="ville" name="ville" list="villes" defaultValue={get("ville")} placeholder="Toutes" />
          <datalist id="villes">{Object.keys(CITIES).map((c) => <option key={c} value={c} />)}</datalist>
        </div>
        {mapMode ? (
          <div className="field"><label htmlFor="rayon">Rayon</label>
            <select id="rayon" name="rayon" defaultValue={get("rayon") || "25"}>{[5, 10, 25, 50, 100].map((r) => <option key={r} value={r}>{r} km</option>)}</select>
          </div>
        ) : (
          <>
            <div className="field"><label htmlFor="personnes">Participants</label>
              <input id="personnes" name="personnes" type="number" min={1} defaultValue={get("personnes")} /></div>
            <div className="field"><label htmlFor="disposition">Disposition</label>
              <select id="disposition" name="disposition" defaultValue={get("disposition")}><option value="">Toutes</option>{Object.entries(LAYOUTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div className="field"><label htmlFor="debut">Du</label>
              <input id="debut" name="debut" type="date" defaultValue={get("debut")} /></div>
            <div className="field"><label htmlFor="fin">Au</label>
              <input id="fin" name="fin" type="date" defaultValue={get("fin")} /></div>
            <div className="field"><label htmlFor="type">Type</label>
              <select id="type" name="type" defaultValue={get("type")}><option value="">Tous</option>{Object.entries(HOTEL_TYPES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
            <div className="field"><label htmlFor="etoiles">Standing</label>
              <select id="etoiles" name="etoiles" defaultValue={get("etoiles")}><option value="">Tous</option>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{plural(n, "étoile")}</option>)}</select></div>
          </>
        )}
        {!mapMode && (
          <details className="more-filters" open={["budget", "region", "chambres", "equipement", "note"].some((k) => get(k))}>
            <summary>Plus de critères</summary>
            <div>
              <div className="field"><label htmlFor="region">Région</label><input id="region" name="region" defaultValue={get("region")} /></div>
              <div className="field"><label htmlFor="chambres">Chambres, au moins</label><input id="chambres" name="chambres" type="number" min={1} defaultValue={get("chambres")} /></div>
              <div className="field"><label htmlFor="equipement">Équipement</label><input id="equipement" name="equipement" placeholder="Visioconférence" defaultValue={get("equipement")} /></div>
              <div className="field"><label htmlFor="budget">Salle, max. par jour</label>
              <input id="budget" name="budget" type="number" min={0} step={10000} defaultValue={get("budget")} placeholder="FCFA" /></div>
              <div className="field"><label htmlFor="note">Note minimale</label><select id="note" name="note" defaultValue={get("note")}><option value="">Toutes</option><option value="3">3 sur 5</option><option value="4">4 sur 5</option></select></div>
            </div>
          </details>
        )}
        <button className="btn primary">Rechercher</button>
      </form>
      {mapMode ? <MapResults city={get("ville")} radius={Number(get("rayon")) || 25} setView={setView} /> : <ListResults get={get} setView={setView} />}
    </div>
    </>
  );
}

function ViewSwitch({ map, setView }: { map: boolean; setView: (v: string) => void }) {
  return (
    <div className="switch" role="group" aria-label="Affichage">
      <button type="button" aria-pressed={!map} onClick={() => setView("")}>Liste</button>
      <button type="button" aria-pressed={map} onClick={() => setView("carte")}>Carte</button>
    </div>
  );
}

function ListResults({ get, setView }: { get: (k: string) => string; setView: (v: string) => void }) {
  const query = new URLSearchParams({ limit: "100" });
  if (get("ville")) query.set("city", get("ville"));
  if (get("type")) query.set("type", get("type"));
  if (get("etoiles")) query.set("standingStars", get("etoiles"));
  if (get("personnes")) query.set("participantCount", get("personnes"));
  if (get("disposition")) query.set("layoutType", get("disposition"));
  if (get("budget")) query.set("maxRoomPrice", get("budget"));
  if (get("region")) query.set("region", get("region"));
  if (get("chambres")) query.set("bedroomCount", get("chambres"));
  if (get("equipement")) query.set("equipment", get("equipement"));
  if (get("note")) query.set("minRating", get("note"));
  if (get("debut")) {
    query.set("startDate", `${get("debut")}T00:00:00Z`);
    query.set("endDate", `${get("fin") > get("debut") ? get("fin") : get("debut")}T23:59:59Z`);
  }
  const q = useApi<Hotel[]>(`/establishments/search?${query}`);
  const layout = (get("disposition") || undefined) as Layout | undefined;

  return (
    <Load q={q}>
      {(all) => {
        // L'API ne renvoie que les salles qui correspondent aux critères
        const rows = all.map((hotel) => ({
          hotel,
          best: biggest(hotel.meetingRooms, layout),
          price: Math.min(...hotel.meetingRooms.map((r) => num(r.fullDayPriceCfa))),
        }));
        return (
          <>
            <div className="result-head">
              <p role="status">{plural(rows.length, "établissement")}</p>
              <ViewSwitch map={false} setView={setView} />
            </div>
            {rows.length === 0 && (
              <Empty title="Aucun établissement ne correspond à ces critères">
                <p>Essayez d'autres dates, une autre disposition ou une ville voisine.</p>
                <Link className="btn" to="/etablissements">Effacer les filtres</Link>
              </Empty>
            )}
            <ul>
              {rows.map(({ hotel: h, best, price }) => {
                const rating = averageRating(h);
                return (
                  <li key={h.id} className="hotel-row">
                    {h.coverImageUrl ? <img className="thumb" src={h.coverImageUrl} alt="" loading="lazy" />
                      : <SeatPlan className="thumb" layout={best?.layout ?? "THEATRE"} seats={best?.capacity ?? 1} />}
                    <div>
                      <h2><Link to={`/etablissements/${h.id}`}>{h.name}</Link></h2>
                      <p className="muted"><Stars n={h.standingStars} /> {HOTEL_TYPES[h.type]} à {h.city}</p>
                      <p className="desc">{h.description}</p>
                      <p className="tags">
                        {best && <span><strong>{best.capacity}</strong> places max. ({layoutInText(best.layout)})</span>}
                        {h.meetingRooms.length > 0 && <span>{plural(h.meetingRooms.length, "salle")}</span>}
                        {h.bedrooms.length > 0 && <span>{plural(h.bedrooms.reduce((s, b) => s + b.stockQuantity, 0), "chambre")}</span>}
                        {rating && <span>Note {rating}/5 ({h.reviews.length} avis)</span>}
                      </p>
                    </div>
                    <div className="side-info">
                      {Number.isFinite(price) && <p><span className="muted">Salle à partir de</span><span className="price num">{fcfa(price)}</span><span className="muted">par jour</span></p>}
                      <PickButton hotel={h} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        );
      }}
    </Load>
  );
}

function MapResults({ city, radius, setView }: { city: string; radius: number; setView: (v: string) => void }) {
  const [here, setHere] = useState<[number, number] | null>(null);
  const [problem, setProblem] = useState("");
  const [active, setActive] = useState("");
  const known = Object.keys(CITIES).find((c) => c.toLowerCase() === city.trim().toLowerCase());
  const center = here ?? CITIES[known ?? "Dakar"];
  const q = useApi<MapHotel[]>(`/establishments/map?latitude=${center[0]}&longitude=${center[1]}&radiusKm=${radius}`);

  return (
    <>
      <div className="result-head">
        <p role="status">{q.data ? `${plural(q.data.length, "établissement")} à moins de ${radius} km de ${here ? "votre position" : known ?? "Dakar"}` : ""}</p>
        <div className="actions">
          <button className="btn quiet" onClick={() => here ? setHere(null) : navigator.geolocation?.getCurrentPosition(
            (p) => { setHere([p.coords.latitude, p.coords.longitude]); setProblem(""); },
            () => setProblem("Position indisponible. Autorisez la localisation dans votre navigateur ou choisissez une ville."),
          )}>{here ? "Revenir à la ville" : "Autour de moi"}</button>
          <ViewSwitch map setView={setView} />
        </div>
      </div>
      {problem && <p className="notice" role="alert">{problem}</p>}
      {city && !known && !here && <p className="notice">« {city} » n'est pas encore repérée sur la carte. La recherche est centrée sur Dakar.</p>}
      <Load q={q}>
        {(hotels) => (
          <div className="map-layout">
            <ul className="map-list">
              {hotels.length === 0 && <li>Aucun établissement dans ce rayon. Élargissez la recherche.</li>}
              {[...hotels].sort((a, b) => Number(b.id === active) - Number(a.id === active)).map((h) => (
                <li key={h.id} aria-current={h.id === active || undefined}>
                  <h2 style={{ fontSize: "1.05rem" }}><Link to={`/etablissements/${h.id}`}>{h.name}</Link></h2>
                  <p className="muted"><Stars n={h.standingStars} /> {h.address}, {h.city}</p>
                  {h.id === active && <div style={{ marginTop: ".6rem" }}><PickButton hotel={h} /></div>}
                </li>
              ))}
            </ul>
            <Suspense fallback={<p className="loading">Chargement de la carte…</p>}>
              <MapView center={center} pins={hotels} radiusKm={radius} onPick={setActive} />
            </Suspense>
          </div>
        )}
      </Load>
    </>
  );
}
