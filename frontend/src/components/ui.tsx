import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import type { FormEvent, InputHTMLAttributes, ReactNode } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { X } from "@phosphor-icons/react";
import { ApiError } from "../lib/api";
import { STATUS } from "../lib/format";

/* ---------- Chargement et états vides ---------- */
export function Load<T>({ q, children }: { q: UseQueryResult<T, ApiError>; children: (data: T) => ReactNode }) {
  if (q.data !== undefined) return <>{children(q.data)}</>;
  if (q.error)
    return (
      <div className="notice bad" role="alert">
        <p>{q.error.message}</p>
        <button className="btn quiet" onClick={() => q.refetch()}>Réessayer</button>
      </div>
    );
  return <div className="loading" role="status"><span className="sr">Chargement…</span><i /><i /><i /></div>;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children}
    </div>
  );
}

export function Badge({ kind, status }: { kind: "request" | "quote" | "reservation" | "payment" | "account"; status: string }) {
  const [label, tone] = STATUS[`${kind}.${status}`] ?? [status, "off"];
  return <span className={`badge ${tone}`}>{label}</span>;
}

export function Stars({ n }: { n: number }) {
  return <span className="stars" role="img" aria-label={`${n} étoiles`}>{"★".repeat(n)}</span>;
}

export function PageHead({ title, sub, photo, children }: { title: string; sub?: ReactNode; photo?: string; children?: ReactNode }) {
  useEffect(() => { document.title = `${title} | SeminairePro`; }, [title]);
  return (
    <header className={`page-head ${photo ? "with-photo" : ""}`}>
      {photo && <img src={photo} alt="" />}
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="actions">{children}</div>}
    </header>
  );
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="facts">
      {items.map(([k, v]) => v !== null && v !== undefined && v !== "" && <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}

/* ---------- Formulaires ---------- */
const Errors = createContext<Record<string, string>>({});

/** Formulaire relié à l'API : gère l'envoi, le blocage du bouton et les erreurs par champ. */
export function Form({ onSend, submit, second, children, className = "", danger }: {
  onSend: (data: FormData) => Promise<unknown>;
  submit: string;
  /** Second bouton d'envoi : ajoute `action=<value>` aux données */
  second?: { label: string; value: string };
  children?: ReactNode;
  className?: string;
  danger?: boolean;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const ref = useRef<HTMLFormElement>(null);

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const data = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
    setPending(true);
    setError(null);
    try {
      await onSend(data);
    } catch (err) {
      setError(err instanceof ApiError ? err : new ApiError((err as Error).message, 0, "CLIENT"));
    } finally {
      setPending(false);
    }
  }
  useEffect(() => {
    if (error) ref.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [error]);

  return (
    <form ref={ref} onSubmit={send} className={`form ${className}`}>
      <Errors.Provider value={error?.fields ?? {}}>{children}</Errors.Provider>
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <div className="form-end">
        <button className={`btn ${danger ? "danger" : "primary"}`} disabled={pending}>{pending ? "Envoi en cours…" : submit}</button>
        {second && <button className="btn" name="action" value={second.value} disabled={pending}>{second.label}</button>}
      </div>
    </form>
  );
}

type FieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "name"> & {
  name: string;
  label: string;
  hint?: string;
  area?: boolean;
  options?: [string, string][];
  wide?: boolean;
};
export function Field({ name, label, hint, area, options, wide, ...props }: FieldProps) {
  const id = useId();
  const error = useContext(Errors)[name];
  const common = { id, name, "aria-invalid": error ? true : undefined, "aria-describedby": hint || error ? `${id}-help` : undefined };
  const optional = !props.required && !options && !props.readOnly;
  return (
    <div className={`field ${wide || area ? "wide" : ""}`}>
      <label htmlFor={id}>{label}{optional && <span className="optional"> (facultatif)</span>}</label>
      {area ? (
        <textarea {...common} rows={4} required={props.required} minLength={props.minLength} defaultValue={props.defaultValue} placeholder={props.placeholder} />
      ) : options ? (
        <select {...common} required={props.required} defaultValue={props.defaultValue}>
          {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      ) : (
        <input {...common} {...props} />
      )}
      {(error || hint) && <small id={`${id}-help`} className={error ? "field-error" : ""}>{error || hint}</small>}
    </div>
  );
}

/** Lit un champ : texte vide => undefined, pour ne pas envoyer de champs facultatifs vides. */
export const text = (d: FormData, k: string) => String(d.get(k) ?? "").trim() || undefined;
export const number = (d: FormData, k: string) => { const v = text(d, k); return v === undefined ? undefined : Number(v); };
export const iso = (d: FormData, k: string) => new Date(String(d.get(k))).toISOString();

/* ---------- Fenêtre ---------- */
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="modal-head">
        <h2 id={id}>{title}</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer"><X size={20} /></button>
      </div>
      {children}
    </dialog>
  );
}

/* ---------- Messages de confirmation ---------- */
const ToastContext = createContext<(m: string) => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState("");
  const [turn, setTurn] = useState(0); // rejoue l'arrivée quand un message en remplace un autre
  const timer = useRef(0);
  const show = (m: string) => {
    setMessage(m);
    setTurn((n) => n + 1);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMessage(""), 5000);
  };
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div role="status" className="toast-zone">{message && <div className="toast" key={turn}>{message}</div>}</div>
    </ToastContext.Provider>
  );
}
