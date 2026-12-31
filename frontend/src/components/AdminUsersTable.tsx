import { useEffect, useRef, useState, type FormEvent } from "react";
import AccessRequests from "./AccessRequests";

type User = {
  id: string;
  nom: string;
  prenom: string;
  identifiant?: string;
  role: string;
  is_active: boolean;
};

const roles = new Map([
  ["member", "Membre"], ["verifier", "Vérificateur"],
  ["admin", "Administrateur"], ["en attente", "En attente"],
]);
const endpoint = "/api/admin/users";

export default function AdminUsersTable() {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState<User>();
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  async function fetchUsers() {
    const response = await fetch(endpoint);
    if (!response.ok) throw new Error();
    setUsers(await response.json());
  }

  useEffect(() => {
    fetchUsers().catch(() => setError("Impossible de charger les membres.")).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (editing) dialog.current?.showModal();
  }, [editing]);

  async function update(user: User, fields?: Record<string, unknown>, role = false) {
    if (saving) return;
    if (!fields && !confirm("Désactiver ce profil CAP et conserver son historique ?")) return;
    if (role && !confirm("Attribuer le rôle « " + roles.get(String(fields?.role)) + " » à " + user.prenom + " " + user.nom + " ?")) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(endpoint + "/" + user.id + (role ? "/role" : ""), {
        method: fields ? "PUT" : "DELETE",
        headers: fields ? { "Content-Type": "application/json" } : {},
        body: JSON.stringify(fields),
      });
      if (!response.ok) {
        const message = (await response.json().catch(() => null))?.error;
        setError(message || "Modification impossible.");
        return;
      }
      dialog.current?.close();
      await fetchUsers();
    } catch {
      setError("Connexion interrompue. Actualise la page avant de réessayer.");
    } finally {
      setSaving(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editing) update(editing, Object.fromEntries(new FormData(event.currentTarget)));
  }

  if (loading) return <p role="status">Chargement des membres…</p>;
  const search = query.trim().toLowerCase();
  const results = users.filter(user => [user.prenom, user.nom, user.identifiant].join(" ").toLowerCase().includes(search));

  return (
    <div className="space-y-5 mt-5">
      <AccessRequests onApproved={fetchUsers} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="rounded-full bg-bleu/10 px-3 py-2 font-semibold text-sky-800">Membres ({results.length})</h2>
        <input aria-label="Rechercher un membre" placeholder="Nom ou identifiant" type="search" className="rounded border px-3 py-2"
          value={query} onChange={event => setQuery(event.target.value)} />
      </div>
      {!editing && error && <p role="alert" className="cap-notice">{error} <a className="cap-link" href="">Actualiser</a></p>}
      <table className="cap-table w-full rounded-lg border border-bleu/30 text-left text-sm shadow-sm sm:text-base">
        <thead className="bg-bleu/10 text-xs font-semibold uppercase tracking-wide text-gray-700 sm:text-sm">
          <tr>{["Membre", "Identifiant", "Rôle", "Actions"].map(key => <th key={key} scope="col" className="p-3">{key}</th>)}</tr>
        </thead>
        <tbody>
          {results.map(user => (
            <tr key={user.id} className="border-b">
              <td data-label="Membre" className="p-3 font-semibold">{user.prenom} {user.nom}</td>
              <td data-label="Identifiant" className="p-3">{user.identifiant || "—"}</td>
              <td data-label="Rôle" className="p-3">
                <select value={user.role || ""} aria-label={"Rôle de " + user.prenom + " " + user.nom}
                  className="rounded border p-2" disabled={saving || !user.is_active}
                  onChange={event => update(user, { role: event.target.value }, true)}>
                  {!roles.has(user.role) && <option value={user.role || ""} disabled>Inconnu</option>}
                  {Array.from(roles, ([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </td>
              <td data-label="Actions" className="p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button disabled={saving} className="cap-edit" onClick={() => { setError(""); setEditing(user); }}>Modifier</button>
                  {user.is_active ?
                    <button className="rounded bg-red-700 px-3 py-1 text-white hover:bg-red-800" disabled={saving} onClick={() => update(user)}>Désactiver</button> :
                    <span>Désactivé</span>}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing && (
        <dialog ref={dialog} className="cap-editor" aria-labelledby="profile-title" onClose={() => setEditing(undefined)}
          onCancel={event => { if (saving) event.preventDefault(); }}>
          <form className="cap-form" onSubmit={submit}>
            <h2 id="profile-title">Modifier le profil CAP</h2>
            <label>Prénom<input required name="prenom" defaultValue={editing.prenom} /></label>
            <label>Nom<input required name="nom" defaultValue={editing.nom} /></label>
            <label>Identifiant<input name="identifiant" defaultValue={editing.identifiant} required />
              <small>Numéro de membre ou adresse e-mail. La connexion Authentik reste inchangée.</small>
            </label>
            {error && <p role="alert" className="cap-notice">{error}</p>}
            <button type="submit" className="cap-primary" disabled={saving}>Enregistrer</button>
            <button type="button" className="cap-link" disabled={saving} onClick={() => dialog.current?.close()}>Annuler</button>
          </form>
        </dialog>
      )}
    </div>
  );
}
