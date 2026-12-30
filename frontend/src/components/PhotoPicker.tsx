import { useState } from "react";
import { X } from "@phosphor-icons/react";
import { uploadFile } from "../lib/api";

/** Ajoute et retire des photos. La liste est gardée par le parent et envoyée avec le formulaire. */
export function PhotoPicker({ label, photos, onChange, max }: { label: string; photos: string[]; onChange: (p: string[]) => void; max: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <fieldset>
      <legend>{label} <span className="optional">({photos.length} sur {max})</span></legend>
      <ul className="photo-list">{photos.map((p, i) => (
        <li key={p}><img src={p} alt={`Photo ${i + 1}`} /><button type="button" className="icon-btn" aria-label={`Retirer la photo ${i + 1}`} onClick={() => onChange(photos.filter((x) => x !== p))}><X size={16} weight="bold" /></button></li>
      ))}</ul>
      {photos.length < max && (
        <input type="file" aria-label={label} accept="image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={async (e) => {
          const input = e.currentTarget;
          const files = [...(input.files ?? [])].slice(0, max - photos.length);
          setBusy(true);
          setError("");
          const added: string[] = [];
          try {
            for (const f of files) added.push(await uploadFile(f));
          } catch (err) { setError((err as Error).message); }
          onChange([...photos, ...added]);
          input.value = "";
          setBusy(false);
        }} />
      )}
      <small className={error ? "field-error" : "muted"} role="status">{error || (busy ? "Envoi des photos…" : "JPG, PNG ou WebP, 5 Mo maximum par photo")}</small>
    </fieldset>
  );
}
