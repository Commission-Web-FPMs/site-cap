import { useEffect, useRef, useState, type FormEvent } from "react";
import { price, type Pin } from "../lib/cart";
import FilteredCatalogue, { category, sortCategories } from "./FilteredCatalogue";

type Mode = "articles" | "prices" | "stock";
const headings = { articles: "Articles", prices: "Prix", stock: "Stocks" };
const endpoint = "/api/pins/";

async function load(path: string) {
  const response = await fetch(path);
  if (!response.ok) throw new Error();
  return response.json();
}

function NumberField({ stock, pin }: { stock: boolean; pin?: Pin }) {
  return (
    <label>{stock ? "Stock" : "Prix (€)"}
      <input type="number" name={stock ? "stock" : "price"} required min={0}
        max={stock ? 2147483647 : 1000000} step={stock ? 1 : .01} inputMode={stock ? "numeric" : "decimal"}
        defaultValue={stock ? pin?.stock ?? 0 : pin?.price} />
    </label>
  );
}

export default function AdminInventory({ mode }: { mode: Mode }) {
  const articles = mode === "articles";
  const [pins, setPins] = useState<Pin[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [phase, setPhase] = useState<"loading" | "error" | "ready">("loading");
  const [editing, setEditing] = useState<Pin | "new">();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const selected = editing === "new" ? undefined : editing;

  useEffect(() => {
    Promise.all([load(endpoint), articles ? load("/api/categories/") : []])
      .then(([items, names]: [Pin[], string[]]) => {
        setPins(items);
        const remote = names.map(name => name.trim()).filter(name => name && name.toLowerCase() !== "autre");
        setCategories(Array.from(new Set([...remote, ...items.map(category), "Autre"])).sort(sortCategories));
        setPhase("ready");
      }).catch(() => setPhase("error"));
  }, [articles]);

  useEffect(() => {
    if (editing) dialog.current?.showModal();
  }, [editing]);

  function open(item: Pin | "new") {
    setNotice("");
    setError("");
    setEditing(item);
  }

  async function save(form: FormData | null, item?: Pin) {
    if (saving) return;
    if (!form && (!item || !confirm("Retirer « " + item.title + " » du catalogue ?"))) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const path = endpoint + (item?.id ?? "");
      const stock = mode === "stock";
      // Leave untouched fields alone if another order has changed the stock.
      if (form && item && articles && Number(form.get("stock")) === item.stock) form.delete("stock");
      const response = await fetch(stock ? path + "/stock" : path, {
        method: !form ? "DELETE" : stock ? "PATCH" : item ? "PUT" : "POST",
        headers: stock ? { "Content-Type": "application/json" } : {},
        body: stock ? JSON.stringify({ stock: Number(form?.get("stock")) }) : form,
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) {
        setError(data?.error || "Modification impossible. Vérifie les champs et réessaie.");
        return;
      }
      if (!item) setPins(previous => [...previous, data]);
      else if (!form) setPins(previous => previous.filter(pin => pin.id !== item.id));
      else setPins(previous => previous.map(pin => pin.id !== item.id ? pin : stock ? { ...pin, stock: data.stock } : data));
      setNotice((item?.title || data.title) + (form ? " · Enregistré" : " · Retiré du catalogue"));
      dialog.current?.close();
    } catch {
      setError("Connexion interrompue. Vérifie le catalogue avant de réessayer.");
    } finally {
      setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>, item?: Pin) {
    event.preventDefault();
    save(new FormData(event.currentTarget), item);
  }

  return (
    <div className="cap-wrap cap-section">
      <div className="cap-section-head">
        <h1 className="cap-title" id="catalogue" tabIndex={-1}>{headings[mode]}</h1>
        {articles && phase === "ready" && <button className="cap-primary" onClick={() => open("new")}>Ajouter un article</button>}
      </div>
      {phase === "loading" && <p role="status">Chargement…</p>}
      {phase === "error" && <p role="alert">Catalogue indisponible. <a className="cap-link" href="">Réessayer</a></p>}
      {phase === "ready" && (
        <FilteredCatalogue pins={pins}>{items => (
          <ul className="cap-inventory">
            {items.map(pin => (
              <li key={pin.id}>
                <img src={pin.imageUrl} alt="" width="68" height="68" loading="lazy" decoding="async" />
                <div>
                  <h2>{pin.title}</h2>
                  <p>{category(pin)} · {price(pin.price)} · Stock {pin.stock}</p>
                </div>
                {articles ? (
                  <button className="cap-link" aria-label={"Modifier " + pin.title} onClick={() => open(pin)}>Modifier</button>
                ) : (
                  <form aria-label={pin.title} onSubmit={event => submit(event, pin)}>
                    <NumberField stock={mode === "stock"} pin={pin} />
                    <button className="cap-primary" disabled={saving}>Enregistrer</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}</FilteredCatalogue>
      )}
      {notice && <p role="status" className="cap-toast">{notice} <button type="button" onClick={() => setNotice("")}>Fermer</button></p>}
      {!editing && error && <p role="alert" className="cap-toast">{error} <button type="button" onClick={() => setError("")}>Fermer</button></p>}
      {editing && (
        <dialog ref={dialog} className="cap-editor" aria-labelledby="editor-heading"
          onCancel={event => { if (saving) event.preventDefault(); }}
          onClose={() => { setEditing(undefined); setError(""); }}>
          <form className="cap-form" onSubmit={event => submit(event, selected)}>
            <div className="flex items-center justify-between gap-2">
              <h2 id="editor-heading">{selected ? "Modifier l’article" : "Nouvel article"}</h2>
              <button type="button" className="cap-link" disabled={saving} onClick={() => dialog.current?.close()}>Annuler</button>
            </div>
            <label>Titre<input name="title" defaultValue={selected?.title} required pattern=".*\S.*" /></label>
            <div className="cap-fields">
              <NumberField stock={false} pin={selected} />
              <NumberField stock pin={selected} />
            </div>
            <label>Catégorie
              <select name="category" defaultValue={selected ? category(selected) : "Autre"}>
                {categories.map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
            <label>Description<textarea name="description" rows={3} defaultValue={selected?.description} required /></label>
            <label>{selected ? "Remplacer l’image (facultatif)" : "Image"}
              <input type="file" name="image" required={!selected} accept="image/png,image/jpeg,image/webp,image/gif" />
              <small>PNG, JPEG, WebP ou GIF</small>
            </label>
            {error && <p role="alert" className="cap-notice">{error}</p>}
            <button type="submit" className="cap-primary" disabled={saving}>{saving ? "Enregistrement…" : "Enregistrer"}</button>
            {selected && <button type="button" className="cap-notice" disabled={saving} onClick={() => save(null, selected)}>Retirer du catalogue</button>}
          </form>
        </dialog>
      )}
    </div>
  );
}
