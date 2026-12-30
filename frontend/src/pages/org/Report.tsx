import { useMemo, useState } from "react";
import { DownloadSimple } from "@phosphor-icons/react";
import { Empty, Load, PageHead } from "../../components/ui";
import { useApi } from "../../lib/api";
import { downloadCsv } from "../../lib/csv";
import { date, fcfa, num, plural, STATUS } from "../../lib/format";
import type { Reservation } from "../../lib/types";

const COUNTED = ["CONFIRMED", "DEPOSIT_PAID", "FULLY_PAID", "ACTIVITE_REALISEE", "CLOTUREE"];

export default function Report() {
  const q = useApi<Reservation[]>("/reservations");
  const [year, setYear] = useState("");
  return (
    <Load q={q}>{(all) => {
      const spent = all.filter((r) => COUNTED.includes(r.status));
      const years = [...new Set(spent.map((r) => String(new Date(r.startDate).getFullYear())))].sort().reverse();
      const list = spent.filter((r) => !year || String(new Date(r.startDate).getFullYear()) === year);
      const total = list.reduce((s, r) => s + num(r.totalPriceCfa), 0);
      return (
        <>
          <PageHead title="Dépenses" sub="Réservations confirmées ou payées, à la date de l'événement.">
            <div className="field"><label htmlFor="annee">Période</label><select id="annee" value={year} onChange={(e) => setYear(e.target.value)}><option value="">Toutes</option>{years.map((y) => <option key={y}>{y}</option>)}</select></div>
            {list.length > 0 && <button className="btn" onClick={() => downloadCsv(`depenses-${year || "toutes"}.csv`, [
              ["Réservation", "Événement", "Type", "Établissement", "Ville", "Début", "Fin", "Statut", "Montant FCFA"],
              ...list.map((r) => [r.bookingNumber, r.eventRequest?.title, r.eventRequest?.eventType, r.establishment?.name, r.establishment?.city, date(r.startDate), date(r.endDate), STATUS[`reservation.${r.status}`]?.[0], num(r.totalPriceCfa)]),
            ])}><DownloadSimple size={18} aria-hidden /> Excel (CSV)</button>}
          </PageHead>
          {list.length === 0 ? <Empty title="Aucune dépense"><p>Vos réservations confirmées apparaîtront ici.</p></Empty> : (
            <>
              <div className="figures">
                <div><strong>{fcfa(total)}</strong><span>Total</span></div>
                <div><strong>{list.length}</strong><span>{list.length > 1 ? "Réservations" : "Réservation"}</span></div>
                <div><strong>{fcfa(total / list.length)}</strong><span>Moyenne par événement</span></div>
              </div>
              <Breakdown title="Par établissement" list={list} by={(r) => r.establishment?.name ?? "Non précisé"} total={total} />
              <Breakdown title="Par type d'événement" list={list} by={(r) => r.eventRequest?.eventType ?? "Non précisé"} total={total} />
              <Breakdown title="Par mois" list={list} total={total} sorted by={(r) => r.startDate.slice(0, 7)} label={(k) => new Date(`${k}-15`).toLocaleDateString("fr-FR", { month: "long", year: "numeric" })} />
            </>
          )}
        </>
      );
    }}</Load>
  );
}

function Breakdown({ title, list, by, total, sorted, label = (k) => k }: { title: string; list: Reservation[]; by: (r: Reservation) => string; total: number; sorted?: boolean; label?: (k: string) => string }) {
  const rows = useMemo(() => {
    const map = new Map<string, { amount: number; count: number }>();
    for (const r of list) {
      const x = map.get(by(r)) ?? { amount: 0, count: 0 };
      map.set(by(r), { amount: x.amount + num(r.totalPriceCfa), count: x.count + 1 });
    }
    return [...map].sort((a, b) => (sorted ? a[0].localeCompare(b[0]) : b[1].amount - a[1].amount));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list]);
  return (
    <section className="block">
      <h2>{title}</h2>
      <ul className="bars">{rows.map(([k, v]) => (
        <li key={k}><span>{label(k)} <span className="muted">{plural(v.count, "réservation")}</span></span><strong className="num">{fcfa(v.amount)}</strong><i style={{ width: `${total ? Math.max(1, (v.amount / total) * 100) : 0}%` }} /></li>
      ))}</ul>
    </section>
  );
}
