import { ArrowClockwise } from "@phosphor-icons/react";
import { useState } from "react";
import { api, uploadFile, useApi, useRefresh } from "../lib/api";
import { dateTime } from "../lib/format";
import { useSession } from "../lib/session";
import type { Message } from "../lib/types";
import { Field, Form, Load, text } from "./ui";

/**
 * Fil de discussion d'une demande de devis.
 * `hotels` est fourni côté organisation : elle peut écrire à tous les établissements ou à un seul.
 */
export function Messages({ requestId, hotels }: { requestId: string; hotels?: { id: string; name: string }[] }) {
  const path = `/event-requests/${requestId}/messages`;
  const q = useApi<Message[]>(path);
  const refresh = useRefresh();
  const me = useSession()?.userId;
  const [formKey, setFormKey] = useState(0);
  const [hotel, setHotel] = useState("");
  const several = !!hotels && hotels.length > 1;

  return (
    <section className="block">
      <div className="block-head">
        <h2>Messages</h2>
        <button className="btn quiet" onClick={() => q.refetch()}><ArrowClockwise size={18} aria-hidden /> Actualiser</button>
      </div>
      {several && (
        <div className="chips" role="group" aria-label="Conversation">
          <button aria-pressed={!hotel} onClick={() => setHotel("")}>Tous</button>
          {hotels.map((h) => <button key={h.id} aria-pressed={hotel === h.id} onClick={() => setHotel(h.id)}>{h.name}</button>)}
        </div>
      )}
      <Load q={q}>
        {(all) => {
          const list = all.filter((m) => !hotel || !m.establishment || m.establishment.id === hotel);
          return (
            <ol className="thread">
              {list.length === 0 && <li className="muted">Aucun message. Posez vos questions ici, l'historique reste attaché à la demande.</li>}
              {list.map((m) => (
                <li key={m.id} className={m.senderId === me ? "mine" : ""}>
                  <span className="who">{m.sender.firstName} {m.sender.lastName}{several && `, ${m.establishment?.name ?? "à tous"}`}, {dateTime(m.createdAt)}</span>
                  <p>{m.content}</p>
                  {m.attachmentUrl && /^https?:/.test(m.attachmentUrl) && <a href={m.attachmentUrl} target="_blank" rel="noreferrer">Ouvrir la pièce jointe</a>}
                </li>
              ))}
            </ol>
          );
        }}
      </Load>
      <Form key={formKey} submit={several && !hotel ? "Envoyer à tous" : "Envoyer le message"} onSend={async (d) => {
        const file = d.get("file");
        const attachmentUrl = file instanceof File && file.size ? await uploadFile(file) : undefined;
        await api(path, "POST", { content: text(d, "content"), attachmentUrl, establishmentId: hotel || undefined });
        await refresh(path);
        setFormKey((k) => k + 1);
      }}>
        <Field name="content" label="Votre message" area required hint={several && !hotel ? "Visible par tous les établissements consultés" : undefined} />
        <Field name="file" label="Pièce jointe" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hint="Image ou PDF, 5 Mo maximum" wide />
      </Form>
    </section>
  );
}
