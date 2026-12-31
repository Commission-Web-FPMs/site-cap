import { useEffect, useState } from "react";

type Profile = { nom: string; prenom: string; email: string; member_id: string };

export default function AccountPage() {
  const [user, setUser] = useState<Profile | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    fetch("/api/me/info")
      .then((response) => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(setUser)
      .catch(() => setError(true));
  }, []);

  if (error) return <p role="alert">Impossible de récupérer ton profil CAP.</p>;
  if (!user) return <p>Chargement…</p>;
  return (
    <div className="w-full max-w-xl space-y-5">
      <h1 className="text-2xl font-bold text-blue-950">Mon profil CAP</h1>
      <div className="space-y-2 rounded-2xl bg-gray-100 p-5 shadow">
        <p>{user.prenom} {user.nom}</p>
        {user.email && <p>{user.email}</p>}
        {user.member_id && <p>Matricule {user.member_id}</p>}
      </div>
      <p>Pour corriger ces informations, contacte le comité CAP.</p>
      <a href="https://auth.fede.fpms.ac.be/if/user/" className="text-blue-900 underline">
        Gérer mon compte Fédé et ma sécurité
      </a>
    </div>
  );
}
