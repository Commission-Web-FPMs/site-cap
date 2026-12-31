import { useEffect, useState, type FormEvent } from "react";
import { viewer } from "../lib/viewer";

type Props = { product: "pin" | "penne" };

export default function RequestForm({ product }: Props) {
  const pin = product === "pin";
  const [access, setAccess] = useState<"loading" | "guest" | "member" | "error">("loading");
  const [material, setMaterial] = useState("acrylique");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const minimum = material === "métal" ? 50 : 10;

  useEffect(() => {
    viewer().then(me => setAccess(me ? "member" : "guest")).catch(() => setAccess("error"));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    const fields = new FormData(event.currentTarget);
    setError("");
    if (pin) {
      const file = fields.get("logo");
      if (!(file instanceof File) || !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) {
        setError("Choisis un fichier PNG, JPEG, WebP ou GIF.");
        return;
      }
      if (file.size > 9 * 1024 * 1024) {
        setError("Ton visuel dépasse 9 Mo. Choisis une image plus légère.");
        return;
      }
      fields.set("notes", [`Matière demandée · ${material}`, fields.get("notes")].filter(Boolean).join("\n"));
    }
    setSending(true);
    try {
      const response = await fetch(pin ? "/api/pins/requests/" : "/api/penne-requests/", {
        method: "POST",
        headers: pin ? {} : { "Content-Type": "application/json" },
        body: pin ? fields : JSON.stringify(Object.fromEntries(fields)),
      });
      if (response.status === 401) { setAccess("guest"); return; }
      if (!response.ok) {
        const details = await response.json().catch(() => null);
        setError(details?.error || "Vérifie les champs et réessaie.");
        return;
      }
      setSent(true);
    } catch {
      setError("Connexion interrompue. Vérifie tes demandes avant de réessayer.");
    } finally {
      setSending(false);
    }
  }

  if (access === "loading") return <p role="status">Vérification de l’accès…</p>;
  if (access === "error") return <p role="alert">Connexion interrompue. <a href="" className="cap-link">Réessayer</a></p>;
  if (access === "guest") return (
    <div className="cap-form">
      <h2>Avant de commencer</h2>
      <p>Connecte-toi pour envoyer ta demande et suivre son avancement.</p>
      <a className="cap-primary" href="/login/">Se connecter</a>
      <a className="cap-link" href="/register/">Demander un accès à la CAP</a>
    </div>
  );
  if (sent) return (
    <div className="cap-form" role="status">
      <h2>Demande envoyée</h2>
      <p>Retrouve les détails et le statut dans tes commandes.</p>
      <a className="cap-primary" href="/myorders/">Voir mes commandes</a>
      <button className="cap-link" type="button" onClick={() => setSent(false)}>Faire une autre demande</button>
    </div>
  );
  return (
    <form className={pin ? "cap-form cap-pin" : "cap-form cap-penne"} onSubmit={submit}>
      <h2>{pin ? "Demande de pins personnalisés" : "Demande de penne"}</h2>
      {pin ? <>
        <label>Titre du projet
          <input required name="title" placeholder="Pin’s de promotion" maxLength={150} pattern=".*\S.*" />
        </label>
        <div className="cap-fields">
          <label>Matière
            <select value={material} onChange={(event) => setMaterial(event.target.value)}>
              <option value="acrylique">Acrylique</option>
              <option value="métal">Métal</option>
            </select>
          </label>
          <label>Quantité
            <input key={minimum} type="number" name="quantity" min={minimum} required defaultValue={minimum} />
          </label>
        </div>
        <label>Visuel
          <input type="file" name="logo" required accept="image/png,image/jpeg,image/webp,image/gif" />
          <small>PNG, JPEG, WebP ou GIF · 9 Mo maximum</small>
        </label>
        <label>Précisions (facultatif)
          <textarea name="notes" rows={3} maxLength={2000} placeholder="Dimensions, couleurs ou autre détail utile" />
        </label>
      </> : <>
        <div className="cap-fields">
          <label>Couleur de la penne
            <input required name="couleur" placeholder="Rouge" maxLength={80} pattern=".*\S.*" />
          </label>
          <label>Couleur du liseré
            <input required name="liseré" placeholder="Doré" maxLength={80} pattern=".*\S.*" />
          </label>
        </div>
        <label>Texte à broder
          <input required name="broderie" placeholder="Prénom ou initiales" maxLength={150} pattern=".*\S.*" />
          <small>Vérifie les accents et les majuscules.</small>
        </label>
        <label>Tour de tête en cm
          <input type="number" inputMode="decimal" min="1" step="0.1" required name="tourDeTete" placeholder="56" />
        </label>
      </>}
      {error && <p className="cap-notice" role="alert">{error}</p>}
      <button disabled={sending} className="cap-primary" type="submit">{sending ? "Envoi…" : "Envoyer la demande"}</button>
    </form>
  );
}
