import { useState } from "react";
import { Team } from "../../components/Team";
import { Facts, Field, Form, Load, Modal, PageHead, text, useToast } from "../../components/ui";
import { api, ApiError, useApi, useRefresh } from "../../lib/api";
import { ORG_ROLES } from "../../lib/format";
import { can } from "../../lib/permissions";
import { useSession } from "../../lib/session";
import type { Organization } from "../../lib/types";

export default function Account() {
  const session = useSession();
  const manage = can(session, "orgManage");
  const refresh = useRefresh();
  const toast = useToast();
  const [modal, setModal] = useState<"" | "edit">("");
  const [saving, setSaving] = useState(false);
  const q = useApi<Organization>("/organizations/profile");
  const saved = async (m: string) => { await refresh("/organizations/profile"); setModal(""); toast(m); };

  async function toggleWorkflow(active: boolean) {
    setSaving(true);
    try {
      await api("/organizations/approval-workflow", "PUT", { approvalProcessActive: active });
      await saved(active ? "Circuit de validation activé" : "Circuit de validation désactivé");
    } catch (e) { toast((e as ApiError).message); }
    setSaving(false);
  }

  return (
    <Load q={q}>
      {(o) => (
        <>
          <PageHead title={o.tradeName || o.legalName}>{manage && <button className="btn" onClick={() => setModal("edit")}>Modifier</button>}</PageHead>
          <Facts items={[["Raison sociale", o.legalName], ["NINEA", o.ninea], ["Registre de commerce", o.rccm], ["Adresse", `${o.address}, ${o.city}`]]} />

          <section className="block">
            <h2>Circuit de validation</h2>
            <label className="check">
              <input type="checkbox" checked={o.approvalProcessActive} disabled={!manage || saving} onChange={(e) => toggleWorkflow(e.target.checked)} />
              <span>Faire valider les réservations par la logistique, les finances puis la direction</span>
            </label>
          </section>

          {manage && <Team path="/organizations/users" roles={ORG_ROLES} defaultRole="ORG_REQUESTER" />}

          {modal === "edit" && (
            <Modal title="Modifier l'organisation" onClose={() => setModal("")}>
              <Form submit="Enregistrer" onSend={async (d) => {
                await api("/organizations/profile", "PUT", Object.fromEntries(["legalName", "tradeName", "ninea", "rccm", "address", "city"].map((k) => [k, text(d, k)])));
                await saved("Modifications enregistrées");
              }}>
                <Field name="legalName" label="Raison sociale" defaultValue={o.legalName} minLength={2} required />
                <Field name="tradeName" label="Nom d'usage" defaultValue={o.tradeName ?? ""} />
                <Field name="ninea" label="NINEA" defaultValue={o.ninea ?? ""} />
                <Field name="rccm" label="Registre de commerce" defaultValue={o.rccm ?? ""} />
                <Field name="address" label="Adresse" defaultValue={o.address} minLength={3} required />
                <Field name="city" label="Ville" defaultValue={o.city} minLength={2} required />
              </Form>
            </Modal>
          )}
        </>
      )}
    </Load>
  );
}
