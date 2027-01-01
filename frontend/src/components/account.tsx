import { useEffect, useState } from "react";

type Profile = { nom: string; prenom: string; email: string; member_id: string };
type Membership = { annee: number; annee_code: string };

function Memberships() {
  const [cards, setCards] = useState<Membership[]>();
  const [error, setError] = useState(false);
  const [visible, setVisible] = useState<number>();
  const [qrError, setQrError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/memberships", { cache: "no-store", signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error();
        return response.json();
      })
      .then(setCards)
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    const hide = () => setVisible(undefined);
    window.addEventListener("pagehide", hide);
    return () => {
      controller.abort();
      window.removeEventListener("pagehide", hide);
    };
  }, []);

  return (
    <section className="cap-form" aria-labelledby="membership-title">
      <h2 id="membership-title">Mes cartes CAP</h2>
      {error ? <p role="alert">Cartes indisponibles. <a className="cap-link" href="">Réessayer</a></p>
        : !cards ? <p role="status">Chargement des cartes…</p>
        : !cards.length ? <p>Aucune carte enregistrée. Si tu as déjà cotisé, contacte le comité CAP.</p>
        : <>
          <p>Présente ton QR code au comité. Toute personne qui le scanne peut lire ton nom et ton numéro de carte.</p>
          <ul className="divide-y divide-gray-200">
            {cards.map(({ annee, annee_code }) => {
              const open = visible === annee;
              const year = `${annee}–${annee + 1}`;
              return (
                <li key={annee} className="py-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <strong>{year}</strong>
                    <button type="button" className="cap-link min-h-11"
                      aria-controls={`card-${annee}`} aria-expanded={open}
                      onClick={() => { setQrError(false); setVisible(open ? undefined : annee); }}>
                      {open ? "Masquer la carte" : "Afficher la carte"}
                      <span className="sr-only"> {year}</span>
                    </button>
                  </div>
                  <div id={`card-${annee}`} hidden={!open} className="text-center">
                    {open && <>
                      <p>Carte n° {annee_code}</p>
                      {qrError ? <p role="alert" className="cap-notice">QR code indisponible. Masque la carte puis réessaie.</p> :
                        <img src={`/api/qr/${annee}.png`} alt={`QR code de la carte CAP ${year}`}
                          referrerPolicy="no-referrer" width={320} height={320} className="mx-auto h-auto"
                          onError={() => setQrError(true)} />}
                    </>}
                  </div>
                </li>
              );
            })}
          </ul>
        </>}
    </section>
  );
}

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
    <div className="w-full max-w-lg space-y-5">
      <h1 className="cap-title">Mon profil CAP</h1>
      <div className="cap-form">
        <p>{user.prenom} {user.nom}</p>
        {user.email && <p>{user.email}</p>}
        {user.member_id && <p>Matricule {user.member_id}</p>}
      </div>
      <p>Pour corriger ces informations, contacte le comité CAP.</p>
      <Memberships />
      <p><a href="https://auth.fede.fpms.ac.be/if/user/" className="cap-link">
        Gérer mon compte Fédé et ma sécurité
      </a></p>
    </div>
  );
}
