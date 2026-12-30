import { useSyncExternalStore } from "react";
import type { Session } from "./types";

const KEY = "seminairepro.session";
const listeners = new Set<() => void>();
let current: Session | null = read();
export let sessionExpired = false;

function read(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}
function set(session: Session | null) {
  current = session;
  try {
    if (session) localStorage.setItem(KEY, JSON.stringify(session));
    else localStorage.removeItem(KEY);
  } catch {
    // Stockage bloqué : la session reste valable jusqu'à la fermeture de l'onglet
  }
  listeners.forEach((l) => l());
}

export const getSession = () => current;

/** Ouvre la session. Les rôles sont lus dans le jeton, comme le fait le backend. */
export function openSession(token: string, user: { firstName: string; lastName: string }) {
  const part = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  const bytes = Uint8Array.from(atob(part), (c) => c.charCodeAt(0));
  const payload = JSON.parse(new TextDecoder().decode(bytes));
  sessionExpired = false;
  const session: Session = { ...payload, token, firstName: user.firstName, lastName: user.lastName };
  set(session);
  return session;
}
export function clearSession(expired = false) {
  sessionExpired = expired;
  set(null);
}

// Garde plusieurs onglets synchronisés
window.addEventListener("storage", (e) => {
  if (e.key === KEY) {
    current = read();
    listeners.forEach((l) => l());
  }
});

export function useSession() {
  return useSyncExternalStore((l) => {
    listeners.add(l);
    return () => listeners.delete(l);
  }, getSession);
}
