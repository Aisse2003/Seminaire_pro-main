import { useQuery, useQueryClient } from "@tanstack/react-query";
import { clearSession, getSession } from "./session";

const BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:5000/api/v1";

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string,
    /** Messages d'erreur par champ de formulaire */
    public fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

/** Le backend laisse parfois passer un message technique : on ne montre que ce qui aide l'utilisateur. */
function readableMessage(code: string, message?: string) {
  if (code === "P2002") return "Cet enregistrement existe déjà.";
  if (code === "VALIDATION_ERROR") return "Certains champs sont à corriger.";
  if (!message || /prisma|\n/i.test(message)) return "Le serveur n'a pas pu traiter la demande. Réessayez dans un instant.";
  return message;
}

/** Appelle l'API et renvoie directement le contenu de `data`. */
export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const session = getSession();
  let response: Response;
  try {
    response = await fetch(BASE_URL + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(session && { Authorization: `Bearer ${session.token}` }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("Le serveur est injoignable. Vérifiez votre connexion internet.", 0, "NETWORK");
  }

  const json = await response.json().catch(() => null);
  if (response.ok && json?.success) return json.data as T;

  if (response.status === 401 && session) clearSession(true);

  const error = json?.error ?? {};
  const fields: Record<string, string> = {};
  for (const d of error.details ?? []) {
    // Les messages par défaut de Zod sont en anglais
    fields[d.field] = /must|required$|^invalid |expected/i.test(d.message) && !/requis/i.test(d.message) ? "Valeur non valide" : d.message;
  }
  throw new ApiError(readableMessage(error.code ?? "", error.message), response.status, error.code ?? "UNKNOWN", fields);
}

/** Lecture avec cache. Le chemin de l'API sert de clé. */
export function useApi<T>(path: string, options: { enabled?: boolean; method?: "GET" | "POST" } = {}) {
  return useQuery<T, ApiError>({
    queryKey: [path],
    queryFn: () => api<T>(path, options.method),
    enabled: options.enabled ?? true,
  });
}

/** Après une modification : recharge les données dont le chemin commence par l'un des préfixes. */
export function useRefresh() {
  const client = useQueryClient();
  return (...prefixes: string[]) =>
    client.invalidateQueries({ predicate: (q) => prefixes.some((p) => String(q.queryKey[0]).startsWith(p)) });
}

/**
 * Envoie une image ou un PDF (5 Mo maximum) et renvoie son adresse.
 * `isPrivate` : pièce jointe, lisible seulement par les participants à la demande.
 */
export async function uploadFile(file: File, isPrivate = false): Promise<string> {
  if (file.size > 5 * 1024 * 1024) throw new ApiError("Le fichier dépasse 5 Mo.", 0, "TOO_LARGE");
  const contentBase64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new ApiError("Le fichier n'a pas pu être lu.", 0, "FILE"));
    reader.readAsDataURL(file);
  });
  return (await api<{ url: string }>("/uploads", "POST", { contentBase64, isPrivate })).url;
}

/** Télécharge un document protégé : un simple lien n'enverrait pas le jeton. */
export async function downloadFile(path: string, fileName: string) {
  const response = await fetch(BASE_URL + path, { headers: { Authorization: `Bearer ${getSession()?.token}` } }).catch(() => null);
  if (!response?.ok) throw new ApiError("Le document n'a pas pu être téléchargé.", response?.status ?? 0, "DOWNLOAD");
  const url = URL.createObjectURL(await response.blob());
  Object.assign(document.createElement("a"), { href: url, download: fileName }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
