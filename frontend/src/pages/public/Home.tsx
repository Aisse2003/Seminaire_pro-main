import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, CalendarCheck, FileText, MagnifyingGlass, Scales } from "@phosphor-icons/react";
import { biggest, SeatPlan } from "../../components/SeatPlan";
import { Stars } from "../../components/ui";
import { useApi } from "../../lib/api";
import { CITIES, fcfa, HOTEL_TYPES, LAYOUTS, num } from "../../lib/format";
import type { Hotel, Layout } from "../../lib/types";

const VENUES = [
  { type: "HOTEL", title: "Hôtels", text: "Salles, chambres et restauration sur place", photo: "hotel-facade" },
  { type: "CENTRE_CONFERENCE", title: "Centres de conférence", text: "Pour les grands rassemblements", photo: "centre-conference" },
  { type: "RESIDENCE_HOTELIERE", title: "Résidences hôtelières", text: "Au calme, pour plusieurs jours", photo: "residence-jardin" },
  { type: "ESPACE_EVENEMENTIEL", title: "Espaces événementiels", text: "Dîners, lancements et réceptions", photo: "reception" },
];

const STEPS = [
  { icon: MagnifyingGlass, title: "Choisissez", text: "Filtrez les salles selon vos dates, votre capacité et votre budget." },
  { icon: FileText, title: "Demandez un devis", text: "Une seule demande, envoyée à tous les établissements retenus." },
  { icon: Scales, title: "Comparez", text: "Les offres côte à côte, avec le prix par participant." },
  { icon: CalendarCheck, title: "Réservez", text: "Bloquez la salle, validez en interne, payez et recevez votre facture." },
];

export default function Home() {
  const navigate = useNavigate();
  useEffect(() => { document.title = "SeminairePro | Hôtels et salles pour vos événements professionnels"; }, []);

  return (
    <>
      <section className="hero">
        <div className="hero-text">
          <h1>Trouvez et réservez le cadre idéal pour vos événements professionnels.</h1>
          <p>Hôtels, salles et centres de conférence au Sénégal, du devis à la facture.</p>
        </div>
        <img src="/photos/reunion-equipe.webp" alt="Une équipe en réunion autour d'une grande table" width="1527" height="789" fetchPriority="high" />
        <form className="hero-search" onSubmit={(e) => {
          e.preventDefault();
          const params = new URLSearchParams();
          new FormData(e.currentTarget).forEach((v, k) => v && params.set(k, String(v)));
          navigate(`/etablissements?${params}`);
        }}>
          <div className="field"><label htmlFor="h-ville">Où ?</label>
            <select id="h-ville" name="ville" defaultValue=""><option value="">Tout le Sénégal</option>{Object.keys(CITIES).map((c) => <option key={c}>{c}</option>)}</select></div>
          <div className="field"><label htmlFor="h-debut">Du</label><input id="h-debut" name="debut" type="date" /></div>
          <div className="field"><label htmlFor="h-fin">Au</label><input id="h-fin" name="fin" type="date" /></div>
          <div className="field"><label htmlFor="h-personnes">Participants</label><input id="h-personnes" name="personnes" type="number" min={1} placeholder="40" /></div>
          <button className="btn mango"><MagnifyingGlass size={20} weight="bold" aria-hidden /> Rechercher</button>
        </form>
      </section>

      <div className="wrap">
        <section>
          <h2 className="big">Un lieu pour chaque événement</h2>
          <ul className="venues">
            {VENUES.map((v) => (
              <li key={v.type}>
                <Link to={`/etablissements?type=${v.type}`}>
                  <img src={`/photos/${v.photo}.webp`} alt="" loading="lazy" />
                  <span><strong>{v.title}</strong>{v.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
        <Featured />
      </div>

      <Planner />

      <div className="wrap">
        <section className="how">
          <img src="/photos/atelier-equipe.webp" alt="Des collègues échangent pendant un atelier" loading="lazy" />
          <div>
            <h2 className="big">De la recherche à la facture</h2>
            <ol>
              {STEPS.map((s) => (
                <li key={s.title}><s.icon size={28} aria-hidden /><div><h3>{s.title}</h3><p>{s.text}</p></div></li>
              ))}
            </ol>
            <Link className="btn primary" to="/inscription/organisation">Créer un compte organisation</Link>
          </div>
        </section>
      </div>

      <section className="partner">
        <img src="/photos/terrasse.webp" alt="" loading="lazy" />
        <div>
          <h2 className="big">Vous gérez un hôtel ou un centre de conférence ?</h2>
          <p>Publiez vos salles et vos chambres, répondez aux demandes de devis et suivez vos réservations. Votre fiche est vérifiée avant sa mise en ligne.</p>
          <Link className="btn mango" to="/inscription/etablissement">Référencer mon établissement</Link>
        </div>
      </section>
    </>
  );
}

/** Établissements réellement publiés. La section disparaît s'il n'y en a aucun. */
function Featured() {
  const q = useApi<Hotel[]>("/establishments/search?limit=3");
  if (!q.data?.length) return null;
  return (
    <section className="section">
      <div className="block-head">
        <h2 className="big">À découvrir</h2>
        <Link className="more" to="/etablissements">Voir tous les établissements <ArrowRight size={18} aria-hidden /></Link>
      </div>
      <ul className="featured">
        {q.data.map((h) => {
          const best = biggest(h.meetingRooms);
          const price = Math.min(...h.meetingRooms.map((r) => num(r.fullDayPriceCfa)));
          return (
            <li key={h.id}>
              <Link to={`/etablissements/${h.id}`}>
                {h.coverImageUrl ? <img src={h.coverImageUrl} alt="" loading="lazy" /> : <SeatPlan layout={best?.layout ?? "THEATRE"} seats={best?.capacity ?? 1} />}
                <h3>{h.name}</h3>
                <p className="muted"><Stars n={h.standingStars} /> {HOTEL_TYPES[h.type]} à {h.city}</p>
                <p>{best && `Jusqu'à ${best.capacity} places`}{Number.isFinite(price) && <>, dès <strong className="num">{fcfa(price)}</strong> la journée</>}</p>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Le plan se redessine selon le nombre de personnes et la disposition. */
function Planner() {
  const [count, setCount] = useState(40);
  const [layout, setLayout] = useState<Layout>("U_SHAPE");
  return (
    <section className="planner">
      <div>
        <h2 className="big">Voyez votre salle avant de réserver</h2>
        <p>Choisissez une disposition et votre nombre de participants.</p>
        <div className="chips" role="group" aria-label="Disposition de la salle">
          {Object.entries(LAYOUTS).map(([v, l]) => <button key={v} type="button" aria-pressed={v === layout} onClick={() => setLayout(v as Layout)}>{l}</button>)}
        </div>
        <label htmlFor="places">Participants : <strong>{count}</strong></label>
        <input id="places" type="range" min={6} max={300} step={2} value={count} onChange={(e) => setCount(Number(e.target.value))} />
        <Link className="btn mango" to={`/etablissements?personnes=${count}&disposition=${layout}`}>Voir les salles pour {count} personnes</Link>
      </div>
      <SeatPlan layout={layout} seats={count} />
    </section>
  );
}
