import { useState } from "react";
import { api, useApi, useRefresh } from "../lib/api";
import { useSession } from "../lib/session";
import type { Member } from "../lib/types";
import { Badge, Field, Form, Load, Modal, text, useToast } from "./ui";

/** Équipe d'une organisation ou d'un hôtel : liste, invitation, retrait. */
export function Team({ path, roles, defaultRole, editable = true }: { path: string; roles: Record<string, string>; defaultRole: string; editable?: boolean }) {
  const session = useSession();
  const refresh = useRefresh();
  const toast = useToast();
  const q = useApi<Member[]>(path);
  const [modal, setModal] = useState<"" | "add" | Member>("");
  const [invitation, setInvitation] = useState<{ name: string; url: string } | null>(null);
  const saved = async (m: string) => { await refresh(path); setModal(""); toast(m); };

  return (
    <section className="block">
      <div className="block-head"><h2>Équipe</h2>{editable && <button className="btn primary" onClick={() => setModal("add")}>Ajouter un collaborateur</button>}</div>
      <Load q={q}>{(members) => (
        <table className="stack">
          <thead><tr><th>Nom</th><th>Rôle</th><th>Téléphone</th><th>Statut</th>{editable && <th>Action</th>}</tr></thead>
          <tbody>{members.map((m) => (
            <tr key={m.id}>
              <td><strong>{m.user.firstName} {m.user.lastName}</strong><small>{m.user.email}</small></td>
              <td>{roles[m.role]}</td><td>{m.user.phone}</td><td><Badge kind="account" status={m.user.status} /></td>
              {editable && <td>{m.userId !== session?.userId && <button className="btn danger" onClick={() => setModal(m)}>Retirer</button>}</td>}
            </tr>
          ))}</tbody>
        </table>
      )}</Load>

      {modal === "add" && (
        <Modal title="Ajouter un collaborateur" onClose={() => setModal("")}>
          <p style={{ marginBottom: "1rem" }}>Cette personne recevra un lien pour choisir son mot de passe.</p>
          <Form submit="Ajouter" onSend={async (d) => {
            const added = await api<Member & { invitationUrl?: string }>(path, "POST", Object.fromEntries(["firstName", "lastName", "email", "phone", "role"].map((k) => [k, text(d, k)])));
            await saved("Collaborateur ajouté");
            if (added.invitationUrl) setInvitation({ name: added.user.firstName, url: added.invitationUrl });
          }}>
            <Field name="firstName" label="Prénom" minLength={2} required />
            <Field name="lastName" label="Nom" minLength={2} required />
            <Field name="email" label="E-mail" type="email" required />
            <Field name="phone" label="Téléphone" type="tel" minLength={9} required />
            <Field name="role" label="Rôle" options={Object.entries(roles)} defaultValue={defaultRole} wide />
          </Form>
        </Modal>
      )}
      {invitation && (
        <Modal title={`Lien d'invitation pour ${invitation.name}`} onClose={() => setInvitation(null)}>
          <p>L'envoi d'e-mails n'est pas configuré sur ce serveur. Transmettez vous-même ce lien, valable 7 jours. Il donne accès au compte : ne le partagez avec personne d'autre.</p>
          <div className="field" style={{ margin: "1rem 0" }}><input readOnly aria-label="Lien d'invitation" value={invitation.url} onFocus={(e) => e.target.select()} /></div>
          <button className="btn primary" onClick={() => navigator.clipboard.writeText(invitation.url).then(() => toast("Lien copié"), () => toast("Copie impossible. Sélectionnez le lien à la main."))}>Copier le lien</button>
        </Modal>
      )}
      {typeof modal === "object" && (
        <Modal title={`Retirer ${modal.user.firstName} ${modal.user.lastName}`} onClose={() => setModal("")}>
          <p style={{ marginBottom: "1rem" }}>Cette personne n'aura plus accès à votre espace.</p>
          <Form danger submit="Retirer" onSend={async () => { await api(`${path}/${modal.userId}`, "DELETE"); await saved("Collaborateur retiré"); }} />
        </Modal>
      )}
    </section>
  );
}
