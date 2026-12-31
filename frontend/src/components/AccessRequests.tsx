import { useEffect, useState } from "react";

type Request = { id: string; display_name: string; contact: string };
const url = "/api/admin/access-requests";

export default function AccessRequests({ onApproved }: { onApproved: () => Promise<void> }) {
  const [requests, setRequests] = useState<Request[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    fetch(url).then((response) => {
      if (!response.ok) throw new Error();
      return response.json();
    }).then(setRequests).catch(() => setError("Impossible de charger les demandes."));
  }, []);

  async function approve(event: React.FormEvent<HTMLFormElement>, id: string) {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    const form = new FormData(event.currentTarget);
    setError("");
    try {
      const response = await fetch(url + "/" + id + "/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nom: form.get("nom"), prenom: form.get("prenom"), reviewed: form.has("reviewed") }),
      });
      if (!response.ok) {
        setError((await response.json()).error || "Validation impossible.");
        return;
      }
      setRequests(rows => rows.filter(row => row.id !== id));
      await onApproved();
    } catch {
      setError("Erreur réseau. Recharge la page avant de réessayer.");
    } finally {
      setSending(false);
    }
  }

  if (!requests.length && !error) return null;
  return (
    <section className="my-4 space-y-4 rounded-lg bg-blue-50 p-4">
      <h2 className="font-semibold text-blue-950">Demandes d’accès</h2>
      <p className="text-sm">Pour un ancien membre, transmets la référence à la Commission Web afin de conserver son historique.</p>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {requests.map(row => (
        <form key={row.id} className="space-y-3 rounded bg-white p-3" onSubmit={event => approve(event, row.id)}>
          <p>{row.display_name} · {row.contact}</p>
          <p className="break-all text-sm">Référence {row.id}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 min-w-0">Prénom <input name="prenom" required className="rounded border p-1" /></label>
            <label className="grid gap-1 min-w-0">Nom <input name="nom" required className="rounded border p-1" /></label>
          </div>
          <label className="block"><input type="checkbox" required name="reviewed" /> J’ai vérifié son identité et l’absence de profil CAP existant.</label>
          <button type="submit" disabled={sending} className="cap-primary">Créer un profil membre</button>
        </form>
      ))}
    </section>
  );
}
