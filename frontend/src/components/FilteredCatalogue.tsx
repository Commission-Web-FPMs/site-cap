import { useMemo, useState, type ReactNode } from "react";
import type { Pin } from "../lib/cart";

const perPage = 24;
export function category(pin: Pin) {
  const name = pin.category?.trim();
  return name && name.toLowerCase() !== "autre" ? name : "Autre";
}
export const sortCategories = (a: string, b: string) =>
  Number(a === "Autre") - Number(b === "Autre") || a.localeCompare(b, "fr");
const fold = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

type Props = { pins: Pin[]; children: (items: Pin[]) => ReactNode };

export default function FilteredCatalogue({ pins, children }: Props) {
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [requested, setPage] = useState(1);
  const categories = useMemo(() => Array.from(new Set(pins.map(category))).sort(sortCategories), [pins]);
  const results = useMemo(() => {
    const query = fold(search.trim());
    return pins.filter(pin => (!filter || category(pin) === filter) &&
      fold([pin.title, pin.description, category(pin)].join(" ")).includes(query)).sort((a, b) =>
      sortCategories(category(a), category(b)) || a.title.localeCompare(b.title, "fr", { numeric: true }));
  }, [pins, search, filter]);
  const pages = Math.ceil(results.length / perPage);
  const page = Math.min(requested, Math.max(1, pages));
  const items = results.slice((page-1)*perPage, page*perPage);
  function go(number: number) {
    setPage(number);
    document.getElementById("catalogue")?.focus();
  }

  return (
    <>
      <div className="cap-filter">
        <label>
          <span className="sr-only">Rechercher un article</span>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>
          </svg>
          <input type="search" value={search} onChange={event => { setSearch(event.target.value); setPage(1); }} placeholder="Rechercher un article" />
        </label>
        <select aria-label="Catégorie" value={filter} onChange={event => { setFilter(event.target.value); setPage(1); }}>
          <option value="">Toutes les catégories</option>
          {categories.map(name => <option key={name}>{name}</option>)}
        </select>
      </div>
      <p role="status" className="cap-count">
        {results.length ? `${results.length} article${results.length > 1 ? "s" : ""}` : "Aucun article trouvé."}
        {(search || filter) && <button className="cap-link" onClick={() => {
          setFilter(""); setSearch(""); setPage(1);
        }}>Effacer les filtres</button>}
      </p>
      {children(items)}
      {pages > 1 && (
        <nav className="cap-pages" aria-label="Pages du catalogue">
          <button type="button" onClick={() => go(page - 1)} disabled={page === 1} aria-label="Page précédente">←</button>
          <label>
            <select value={page} onChange={event => go(Number(event.target.value))} aria-label="Aller à la page">
              {Array.from({ length: pages }, (_, i) => <option key={i} value={i + 1}>Page {i + 1}</option>)}
            </select> sur {pages}
          </label>
          <button type="button" onClick={() => go(page + 1)} disabled={page === pages} aria-label="Page suivante">→</button>
        </nav>
      )}
    </>
  );
}
