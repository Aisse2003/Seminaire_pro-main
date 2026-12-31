import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { PageHead } from "../../components/ui";
import conditions from "../../legal/conditions.txt?raw";
import confidentialite from "../../legal/confidentialite.txt?raw";

/** Texte simple : « 1. Titre » ouvre une partie, « - » une ligne de liste. Tout le reste est un paragraphe. */
function render(source: string) {
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => { if (list.length) out.push(<ul key={out.length}>{list.map((x) => <li key={x}>{x}</li>)}</ul>); list = []; };
  for (const line of source.split(/\r?\n/).map((l) => l.trim())) {
    if (line.startsWith("- ")) { list.push(line.slice(2)); continue; }
    flush();
    if (/^\d+\. /.test(line)) out.push(<h2 key={out.length}>{line}</h2>);
    else if (line) out.push(<p key={out.length}>{line}</p>);
  }
  flush();
  return out;
}

export const Terms = () => (
  <div className="wrap narrow legal">
    <PageHead title="Conditions générales" sub={<Link to="/confidentialite">Lire la politique de confidentialité</Link>} />
    {render(conditions)}
  </div>
);

export const Privacy = () => (
  <div className="wrap narrow legal">
    <PageHead title="Politique de confidentialité" sub={<Link to="/conditions">Lire les conditions générales</Link>} />
    {render(confidentialite)}
  </div>
);
