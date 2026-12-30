import { useEffect, useState } from "react";
import { Empty, Load, PageHead } from "../../components/ui";
import { api, useApi, useRefresh } from "../../lib/api";
import { dateTime } from "../../lib/format";

interface Notification { id: string; title: string; body: string; createdAt: string; isRead: boolean }

export default function Notifications() {
  const q = useApi<Notification[]>("/notifications");
  const refresh = useRefresh();
  const [fresh, setFresh] = useState<string[]>([]);
  const unread = q.data?.filter((n) => !n.isRead).map((n) => n.id).join() ?? "";

  // Ouvrir la page marque tout comme lu ; « Nouveau » reste affiché jusqu'à ce qu'on la quitte
  useEffect(() => {
    if (!unread) return;
    setFresh((f) => [...f, ...unread.split(",")]);
    api("/notifications/read", "POST").then(() => refresh("/notifications"), () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread]);

  return (
    <>
      <PageHead title="Notifications"><button className="btn quiet" onClick={() => q.refetch()}>Actualiser</button></PageHead>
      <Load q={q}>{(list) => list.length === 0 ? <Empty title="Aucune notification"><p>Les nouveautés sur vos demandes et vos réservations s'afficheront ici.</p></Empty> : (
        <ul className="map-list">{list.map((n) => <li key={n.id}><strong>{n.title}</strong> {fresh.includes(n.id) && <span className="badge info">Nouveau</span>}<p>{n.body}</p><span className="muted">{dateTime(n.createdAt)}</span></li>)}</ul>
      )}</Load>
    </>
  );
}
