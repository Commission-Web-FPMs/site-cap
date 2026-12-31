import React, { useEffect, useState } from "react";

type Request = {
  id: number;
  title: string;
  quantity: number;
  notes: string;
  logoUrl: string;
  status: string; // ex: "en attente" | "validée" | "refusée" | "expédiée"
  user_nom?: string;
  user_prenom?: string;
  user_email?: string;
  created_at: string;
  archived?: boolean;
};

const API_URL = `/api/pins/requests`;

const AdminCustomPinRequests: React.FC = () => {
  const [requests, setRequests] = useState<Request[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [showArchived, setShowArchived] = useState(false);

  const formatUserName = (req: Request) => {
    const fullName = `${req.user_prenom ?? ""} ${req.user_nom ?? ""}`.trim();
    if (fullName) return fullName;
    if (req.user_email) return req.user_email;
    return "Utilisateur inconnu";
  };

  const fetchRequests = async () => {
    try {
      setLoading(true);
      setError("");
      const res = await fetch(`${API_URL}/admin?archived=${showArchived}`, {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Erreur lors du chargement des demandes");
      const data = await res.json();
      setRequests(data);
    } catch {
      setError("Impossible de charger les demandes.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRequests();
  }, [showArchived]);

  const updateStatus = async (id: number, status: string) => {
    try {
      const res = await fetch(`${API_URL}/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error();
      await fetchRequests();
    } catch {
      setError("Modification impossible. Actualise les demandes avant de réessayer.");
    }
  };

  const toggleArchive = async (id: number, archived: boolean) => {
    try {
      const res = await fetch(`${API_URL}/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ archived }),
      });
      if (!res.ok) throw new Error();
      await fetchRequests();
    } catch {
      setError("Modification impossible. Actualise les demandes avant de réessayer.");
    }
  };

  const deleteRequest = async (id: number) => {
    if (!confirm("Supprimer cette demande ?")) return;
    try {
      const res = await fetch(`${API_URL}/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      if (!res.ok) throw new Error();
      await fetchRequests();
    } catch {
      setError("Modification impossible. Actualise les demandes avant de réessayer.");
    }
  };

  if (loading) return <p role="status">Chargement des demandes…</p>;

  if (error) return <p role="alert">{error} <button className="cap-link" onClick={fetchRequests}>Actualiser</button></p>;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold text-bleu sm:text-3xl">Pin’s sur mesure</h1>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setShowArchived((v) => !v)}
            className="rounded-full border border-bleu px-3 py-2 text-sm font-semibold text-bleu transition hover:bg-blue-50 sm:text-base"
          >
            {showArchived ? "Voir les demandes actives" : "Voir les demandes archivées"}
          </button>
          <button
            onClick={fetchRequests}
            className="rounded-full bg-bleu px-3 py-2 text-sm font-semibold text-white transition hover:bg-bleu/90 sm:text-base"
          >
            Actualiser
          </button>
        </div>
      </div>
      {requests.length === 0 ? (
        <p className="text-center text-sm text-gray-600 sm:text-base">Aucune demande de pin’s pour le moment.</p>
      ) : (
        <ul className="space-y-4">
          {requests.map((req) => (
            <li
              key={req.id}
              className="space-y-2 rounded-lg border border-bleu/30 bg-white px-4 py-4 text-sm text-gray-700 shadow-sm sm:px-5 sm:text-base"
            >
              <p><strong className="text-bleu">Titre :</strong> {req.title}</p>
              <p><strong className="text-bleu">Quantité :</strong> {req.quantity}</p>
              <p><strong className="text-bleu">Notes :</strong> {req.notes || "—"}</p>
              <p><strong className="text-bleu">Date :</strong> {new Date(req.created_at).toLocaleString("fr-BE", { timeZone: "Europe/Brussels" })}</p>
              <p><strong className="text-bleu">Utilisateur :</strong> {formatUserName(req)}</p>
              <img
                src={req.logoUrl}
                alt={req.title} loading="lazy" decoding="async"
                className="h-28 w-28 rounded border object-contain sm:h-32 sm:w-32"
              />
              <div>
                <a
                  href={req.logoUrl}
                  download
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block rounded-lg border-2 border-bleu bg-bleu px-4 py-1 text-sm font-semibold text-white transition duration-150 hover:bg-blue-50 hover:text-bleu"
                >
                  Télécharger
                </a>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <label className="text-sm font-medium text-gray-700">
                  <span className="mr-2">Statut :</span>
                  <select
                    value={req.status}
                    onChange={(e) => updateStatus(req.id, e.target.value)}
                    className="rounded border border-gray-300 px-2 py-1 focus:outline-none focus:ring-2 focus:ring-blue-300"
                  >
                    <option value="en attente">En attente</option>
                    <option value="validée">Validée</option>
                    <option value="refusée">Refusée</option>
                    <option value="expédiée">Expédiée</option>
                  </select>
                </label>
                <button
                  onClick={() => toggleArchive(req.id, !req.archived)}
                  className="rounded bg-blue-500 px-3 py-1 text-sm text-white transition hover:bg-blue-600"
                >
                  {req.archived ? "Restaurer" : "Archiver"}
                </button>
                <button
                  onClick={() => deleteRequest(req.id)}
                  className="rounded bg-red-500 px-3 py-1 text-sm text-white transition hover:bg-red-600"
                >
                  Supprimer
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default AdminCustomPinRequests;
