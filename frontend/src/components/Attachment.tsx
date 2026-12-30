import { downloadFile } from "../lib/api";
import { useToast } from "./ui";

/** Pièce jointe : document protégé, ou simple lien pour les plus anciennes. */
export function Attachment({ url, label }: { url: string; label: string }) {
  const toast = useToast();
  if (/^https?:/.test(url)) return <a href={url} target="_blank" rel="noreferrer">{label}</a>;
  if (!url.startsWith("/uploads/documents/")) return null;
  const extension = url.slice(url.lastIndexOf("."));
  return <button type="button" className="btn quiet" onClick={() => downloadFile(url, `piece-jointe${extension}`).catch((e) => toast(e.message))}>{label}</button>;
}
