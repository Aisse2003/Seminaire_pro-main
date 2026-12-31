import { useEffect, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { Field, Form, iso, Load, Modal, number, PageHead, text, useToast } from "../../components/ui";
import { api, uploadFile, useApi, useRefresh } from "../../lib/api";
import { EVENT_TYPES, inDays, num, toLocalInput } from "../../lib/format";
import { clearPicked, setPicked, togglePicked, useSelection } from "../../lib/selection";
import type { EventRequest, Hotel } from "../../lib/types";

/** Nouvelle demande, ou reprise d'un brouillon quand l'adresse contient un identifiant. */
export default function RequestNew() {
  const { id } = useParams();
  const draft = useApi<EventRequest>(`/event-requests/${id}`, { enabled: !!id });
  if (!id) return <RequestForm key="nouvelle" />;
  return <Load q={draft}>{(d) => d.status === "DRAFT" ? <RequestForm key={d.id} draft={d} /> : <Navigate to={`/organisation/demandes/${d.id}`} replace />}</Load>;
}

function RequestForm({ draft }: { draft?: EventRequest }) {
  const navigate = useNavigate();
  const refresh = useRefresh();
  const toast = useToast();
  const picked = useSelection();
  const [filter, setFilter] = useState("");
  const [removing, setRemoving] = useState(false);
  useEffect(() => {
    // Reprend les établissements enregistrés avec le brouillon
    if (draft) setPicked((draft.targets ?? []).flatMap((t) => (t.establishment ? [{ id: t.establishment.id, name: t.establishment.name }] : [])));
  }, [draft]);
  const hotels = useApi<Hotel[]>("/establishments/search?limit=100");

  return (
    <>
      <PageHead title={draft ? "Reprendre le brouillon" : "Demander un devis"} sub="Tous les établissements choisis reçoivent la même demande et répondent avec leur meilleure offre.">{draft && <button className="btn danger" onClick={() => setRemoving(true)}>Supprimer le brouillon</button>}</PageHead>
      <Form submit="Envoyer la demande" second={{ label: "Enregistrer en brouillon", value: "draft" }} onSend={async (d) => {
        const asDraft = d.get("action") === "draft";
        // On ne garde que les établissements encore publiés
        const targets = picked.filter((p) => hotels.data?.some((h) => h.id === p.id)).map((p) => p.id);
        if (!targets.length && !asDraft) throw new Error("Choisissez au moins un établissement.");
        const [startDate, endDate, responseDeadline] = [iso(d, "startDate"), iso(d, "endDate"), iso(d, "responseDeadline")];
        if (endDate <= startDate) throw new Error("La fin de l'événement doit être après le début.");
        if (responseDeadline >= startDate) throw new Error("La date limite de réponse doit être avant le début de l'événement.");
        const details = [
          text(d, "layout") && `Disposition : ${text(d, "layout")}`,
          text(d, "catering") && `Restauration : ${text(d, "catering")}`,
          text(d, "equipment") && `Matériel : ${text(d, "equipment")}`,
          text(d, "notes"),
        ].filter(Boolean).join("\n");
        const file = d.get("file");
        const attachmentUrl = file instanceof File && file.size ? await uploadFile(file, true) : (draft?.attachmentUrl ?? undefined);
        const created = await api<EventRequest>(draft ? `/event-requests/${draft.id}` : "/event-requests", draft ? "PUT" : "POST", {
          draft: asDraft, attachmentUrl,
          title: text(d, "title"), eventType: d.get("eventType"), startDate, endDate, responseDeadline,
          participantCount: number(d, "participantCount"), bedroomCount: number(d, "bedroomCount") ?? 0,
          budgetLimitCfa: number(d, "budgetLimitCfa"), preferredCity: text(d, "preferredCity"),
          targetEstablishmentIds: targets, specialRequests: details || undefined,
        });
        clearPicked();
        await refresh("/event-requests", "/organizations/dashboard");
        toast(asDraft ? "Brouillon enregistré" : "Demande envoyée");
        navigate(asDraft ? "/organisation/demandes" : `/organisation/demandes/${created.id}`);
      }}>
        <h2>L'événement</h2>
        <Field name="title" label="Intitulé" defaultValue={draft?.title} minLength={3} placeholder="Séminaire annuel de planification" wide required />
        <Field name="eventType" label="Type" defaultValue={draft?.eventType} options={EVENT_TYPES.map((t) => [t, t])} />
        <Field name="preferredCity" label="Ville souhaitée" defaultValue={draft?.preferredCity} minLength={2} required />
        <Field name="startDate" label="Début" type="datetime-local" defaultValue={toLocalInput(draft?.startDate ?? inDays(30))} min={toLocalInput(new Date())} required />
        <Field name="endDate" label="Fin" type="datetime-local" defaultValue={toLocalInput(draft?.endDate ?? inDays(31, 17))} min={toLocalInput(new Date())} required />
        <Field name="participantCount" label="Participants et facilitateurs" defaultValue={draft?.participantCount} type="number" min={1} required />
        <Field name="bedroomCount" label="Chambres" type="number" min={0} defaultValue={draft?.bedroomCount ?? 0} required />

        <h2>Les besoins</h2>
        <Field name="layout" label="Disposition de la salle" options={["Sans préférence", "Théâtre", "Salle de classe", "En U", "Conseil", "Banquet", "Cocktail"].map((l) => [l === "Sans préférence" ? "" : l, l])} />
        <Field name="catering" label="Restauration" placeholder="2 pauses-café et déjeuner buffet par jour" />
        <Field name="equipment" label="Matériel" placeholder="Vidéoprojecteur, 2 micros, visioconférence" />
        <Field name="budgetLimitCfa" label="Budget maximum (FCFA)" defaultValue={draft?.budgetLimitCfa ? num(draft.budgetLimitCfa) : undefined} type="number" min={1} hint="Visible par les établissements" />
        <Field name="notes" label="Autres demandes" area defaultValue={draft?.specialRequests ?? ""} placeholder="Transport, interprétation, régimes alimentaires, accessibilité" />

        <Field name="file" label="Programme ou cahier des charges" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" hint={draft?.attachmentUrl ? "Un document est déjà joint. En choisir un autre le remplace" : "PDF ou image, 5 Mo maximum"} wide />

        <h2>Les établissements</h2>
        <fieldset>
          <legend>{picked.length ? `${picked.length} choisi${picked.length > 1 ? "s" : ""}` : "Choisissez au moins un établissement"}</legend>
          <Load q={hotels}>{(list) => (
            <>
              <div className="field" style={{ marginTop: ".6rem" }}><input type="search" aria-label="Filtrer par nom ou ville" placeholder="Filtrer par nom ou ville" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
              <div className="pick-list">
                {list.filter((h) => `${h.name} ${h.city}`.toLowerCase().includes(filter.toLowerCase())).map((h) => (
                  <label className="check" key={h.id}><input type="checkbox" checked={picked.some((p) => p.id === h.id)} onChange={() => togglePicked(h)} /><span>{h.name} <span className="muted">{h.city}, {h.standingStars} étoiles</span></span></label>
                ))}
                {list.length === 0 && <p className="muted" style={{ padding: "1rem 0" }}>Aucun établissement publié pour le moment.</p>}
              </div>
            </>
          )}</Load>
        </fieldset>
        <Field name="responseDeadline" label="Date limite de réponse" type="datetime-local" defaultValue={toLocalInput(draft?.responseDeadline ?? inDays(7, 18))} min={toLocalInput(new Date())} required />
      </Form>
      {removing && draft && (
        <Modal title="Supprimer le brouillon" onClose={() => setRemoving(false)}>
          <p style={{ marginBottom: "1rem" }}>« {draft.title} » sera définitivement supprimé.</p>
          <Form danger submit="Supprimer le brouillon" onSend={async () => {
            await api(`/event-requests/${draft.id}`, "DELETE");
            clearPicked();
            await refresh("/event-requests");
            toast("Brouillon supprimé");
            navigate("/organisation/demandes");
          }} />
        </Modal>
      )}
    </>
  );
}
