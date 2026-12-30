/** Télécharge un tableau que l'on peut ouvrir dans Excel. */
export function downloadCsv(fileName: string, rows: unknown[][]) {
  const cell = (v: unknown) => {
    let s = String(v ?? "");
    if (typeof v === "string" && /^[=+@\t\r-]/.test(s)) s = `'${s}`; // évite qu'Excel exécute un texte comme une formule
    return `"${s.replace(/"/g, '""')}"`;
  };
  const content = "\ufeff" + rows.map((r) => r.map(cell).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  Object.assign(document.createElement("a"), { href: url, download: fileName }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
