import { lazy, Suspense, useState } from "react";
import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { biggest, SeatPlan } from "../../components/SeatPlan";
import { Facts, Load, PageHead, Stars } from "../../components/ui";
import { useApi } from "../../lib/api";
import { date, fcfa, HOTEL_TYPES, LAYOUTS, plural } from "../../lib/format";
import type { Hotel, MeetingRoom } from "../../lib/types";
import { averageRating, PickButton } from "./Search";

const MapView = lazy(() => import("../../components/MapView"));

function Gallery({ photos, name }: { photos?: string[]; name: string }) {
  if (!photos?.length) return null;
  return <ul className="gallery">{photos.map((p, i) => <li key={p}><a href={p} target="_blank" rel="noreferrer"><img src={p} alt={`${name}, photo ${i + 1}`} loading="lazy" /></a></li>)}</ul>;
}

export function RoomRow({ room, actions }: { room: MeetingRoom; actions?: ReactNode }) {
  const [layout, setLayout] = useState(room.layouts[0]);
  return (
    <li className="room">
      <div>{layout && <SeatPlan layout={layout.layoutType} seats={layout.maxCapacity} />}<Gallery photos={room.photoUrls} name={room.name} /></div>
      <div>
        <h3>{room.name}</h3>
        <p className="muted">{room.areaSqm.toLocaleString("fr-FR")} m²</p>
        {room.description && <p>{room.description}</p>}
        <div className="chips" role="group" aria-label={`Dispositions de ${room.name}`}>
          {room.layouts.map((l) => (
            <button type="button" key={l.id} aria-pressed={l.id === layout?.id} onClick={() => setLayout(l)}>{LAYOUTS[l.layoutType]}, {l.maxCapacity} places</button>
          ))}
        </div>
        <p><strong className="num">{fcfa(room.fullDayPriceCfa)}</strong> la journée, <strong className="num">{fcfa(room.halfDayPriceCfa)}</strong> la demi-journée</p>
        {actions && <div style={{ marginTop: ".8rem" }}>{actions}</div>}
      </div>
    </li>
  );
}

export default function HotelDetail() {
  const { id } = useParams();
  const q = useApi<Hotel>(`/establishments/${id}`);
  return (
    <div className="wrap">
      <Load q={q}>
        {(h) => {
          const best = biggest(h.meetingRooms);
          const perPerson = [...h.packages, ...(h.cateringOptions ?? [])];
          return (
            <>
              <p style={{ marginBottom: "1rem" }}><Link to="/etablissements">Tous les établissements</Link></p>
              <PageHead title={h.name} sub={<><Stars n={h.standingStars} /> {HOTEL_TYPES[h.type]}, {h.address}, {h.city}</>} />
              <div className="detail">
                <div>
                  {h.coverImageUrl && <img className="cover" src={h.coverImageUrl} alt={`Vue de ${h.name}`} style={{ marginBottom: "1.5rem" }} />}
                  <Gallery photos={h.photoUrls} name={h.name} />
                  <p style={{ maxWidth: "70ch", whiteSpace: "pre-wrap" }}>{h.description}</p>
                  {h.certifications && <p style={{ marginTop: "1rem", whiteSpace: "pre-wrap" }}><strong>Certifications et agréments :</strong> {h.certifications}</p>}

                  <section className="block">
                    <h2>Salles</h2>
                    {h.meetingRooms.length ? <ul style={{ marginTop: "1rem" }}>{h.meetingRooms.map((r) => <RoomRow key={r.id} room={r} />)}</ul> : <p className="muted">Aucune salle publiée.</p>}
                  </section>

                  {h.bedrooms.length > 0 && (
                    <section className="block">
                      <h2>Chambres</h2>
                      <table className="stack">
                        <thead><tr><th>Type</th><th>Occupation</th><th>Nombre</th><th className="right">Prix par nuit</th></tr></thead>
                        <tbody>{h.bedrooms.map((b) => (
                          <tr key={b.id}><td><strong>{b.roomType}</strong><small>{b.description}</small></td><td>{plural(b.maxOccupancy, "personne")}</td><td data-label="Chambres">{b.stockQuantity}</td><td className="right num">{fcfa(b.pricePerNightCfa)}</td></tr>
                        ))}</tbody>
                      </table>
                    </section>
                  )}
                  {perPerson.length > 0 && (
                    <section className="block">
                      <h2>Forfaits et restauration</h2>
                      <table className="stack">
                        <thead><tr><th>Formule</th><th className="right">Prix par personne</th></tr></thead>
                        <tbody>{perPerson.map((p) => <tr key={p.id}><td><strong>{p.name}</strong><small>{p.description}</small></td><td className="right num">{fcfa(p.pricePerPersonCfa)}</td></tr>)}</tbody>
                      </table>
                    </section>
                  )}
                  {!!h.equipments?.length && (
                    <section className="block">
                      <h2>Équipements</h2>
                      <Facts items={h.equipments.map((e) => [e.name, e.isIncluded ? "Inclus" : fcfa(e.unitPriceCfa)])} />
                    </section>
                  )}
                  <section className="block">
                    <h2>Avis vérifiés</h2>
                    {h.reviews.length === 0 && <p className="muted">Pas encore d'avis. Seules les organisations ayant tenu un événement ici peuvent en publier.</p>}
                    <ul className="map-list">{h.reviews.map((r) => (
                      <li key={r.id}><strong>{r.ratingGlobal.toLocaleString("fr-FR")}/5</strong> <span className="muted">{r.user?.firstName} {r.user?.lastName}, {date(r.createdAt)}</span>{r.comment && <p>{r.comment}</p>}</li>
                    ))}</ul>
                  </section>
                </div>
                <aside className="sticky">
                  <Facts items={[
                    ["Capacité max.", best && `${best.capacity} places`],
                    ["Note", averageRating(h) && `${averageRating(h)}/5`],
                    ["Arrivée", h.checkInTime],
                    ["Départ", h.checkOutTime],
                    ["Téléphone", <a href={`tel:${h.phone}`}>{h.phone}</a>],
                    ["Annulation", h.cancellationPolicy],
                  ]} />
                  <PickButton hotel={h} />
                  {h.latitude != null && h.longitude != null && (
                    <div className="small">
                      <Suspense fallback={null}><MapView center={[h.latitude, h.longitude]} pins={[{ id: h.id, name: h.name, latitude: h.latitude, longitude: h.longitude }]} /></Suspense>
                      <a href={`https://www.google.com/maps/dir/?api=1&destination=${h.latitude},${h.longitude}`} target="_blank" rel="noreferrer">Itinéraire</a>
                    </div>
                  )}
                </aside>
              </div>
            </>
          );
        }}
      </Load>
    </div>
  );
}
