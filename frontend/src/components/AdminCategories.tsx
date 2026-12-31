import { useEffect, useState, type FormEvent } from "react";

const endpoint = "/api/categories/";

export default function AdminCategories() {
  const [categories, setCategories] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function fetchCategories() {
    const response = await fetch(endpoint);
    if (!response.ok) throw new Error();
    setCategories(await response.json());
  }
  useEffect(() => {
    fetchCategories().catch(() => setError("Impossible de charger les catégories."));
  }, []);

  async function change(name: string, remove: boolean) {
    if (pending || !name) return;
    if (remove && (name === "Autre" || !confirm("Supprimer « " + name + " » et reclasser ses articles dans « Autre » ?"))) return;
    if (!remove && (name.includes("/") || name.includes("%") || name === "." || name === "..")) {
      setError("Choisis un nom sans barre oblique ni signe de pourcentage.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch(endpoint + (remove ? encodeURIComponent(name) : ""), {
        method: remove ? "DELETE" : "POST",
        headers: remove ? {} : { "Content-Type": "application/json" },
        body: remove ? undefined : JSON.stringify({ name }),
      });
      if (!response.ok) {
        setError(!remove && response.status === 400 ? "Cette catégorie existe déjà." : "Modification impossible.");
        return;
      }
      await fetchCategories();
      return true;
    } catch {
      setError("Connexion interrompue. Actualise la page avant de réessayer.");
    } finally {
      setPending(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") || "").trim();
    if (await change(name, false)) form.reset();
  }

  return (
    <div className="mx-auto w-full max-w-md rounded border border-bleu/30 bg-white px-4 py-5 shadow-sm sm:px-6">
      <h1 className="mb-3 text-lg font-bold text-bleu sm:text-xl">Gérer les catégories</h1>
      <form className="flex flex-col gap-2 sm:flex-row" onSubmit={submit}>
        <input aria-label="Nouvelle catégorie" name="name" required pattern=".*\S.*" placeholder="Nouvelle catégorie"
          className="flex-auto rounded border px-3 py-2" />
        <button className="cap-primary" type="submit" disabled={pending}>Ajouter</button>
      </form>
      {error && <p className="cap-notice my-3" role="alert">{error}</p>}
      <ul className="mt-4 space-y-2 text-sm text-gray-700 sm:text-base">
        {categories.map(name => (
          <li key={name} className="flex items-center justify-between gap-3 rounded border border-transparent px-2 py-2 hover:border-bleu/40 [overflow-wrap:anywhere]">
            {name}
            {name !== "Autre" && (
              <button type="button" className="shrink-0 rounded bg-red-700 px-3 py-1 text-sm text-white hover:bg-red-800" disabled={pending}
                onClick={() => change(name, true)} aria-label={"Supprimer " + name}>Supprimer</button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
