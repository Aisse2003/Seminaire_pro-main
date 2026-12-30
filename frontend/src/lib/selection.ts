import { useSyncExternalStore } from "react";

// Établissements choisis pendant la recherche, à qui envoyer une même demande de devis.
export interface Picked { id: string; name: string }
const KEY = "seminairepro.selection";
const listeners = new Set<() => void>();
let items: Picked[] = [];
try {
  items = JSON.parse(localStorage.getItem(KEY) ?? "[]");
} catch { /* stockage indisponible */ }

function set(next: Picked[]) {
  items = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* stockage indisponible */ }
  listeners.forEach((l) => l());
}
export const togglePicked = (h: Picked) =>
  set(items.some((i) => i.id === h.id) ? items.filter((i) => i.id !== h.id) : [...items, { id: h.id, name: h.name }]);
export const setPicked = (list: Picked[]) => set(list);
export const clearPicked = () => set([]);
export function useSelection() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => items);
}
