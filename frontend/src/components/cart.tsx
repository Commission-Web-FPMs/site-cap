import { useEffect, useState } from "react";
import { price, priced, readCart, storeCart, type CartItem, type Pin } from "../lib/cart";
import Quantity from "./Quantity";

export default function Basket() {
  const [cart, setCart] = useState<CartItem[]>([]);
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    const refresh = () => { setCart(readCart()); setReady(true); };
    refresh();
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, []);

  function update(items: CartItem[]) {
    setCart(items);
    setError(storeCart(items) ? "" : "Ce navigateur ne conserve pas les changements du panier.");
  }

  async function checkout() {
    if (loading || !cart.length) return;
    setError("");
    setLoading(true);
    try {
      const inventory = await fetch("/api/pins/");
      if (!inventory.ok) { setError("Impossible de vérifier le catalogue. Réessaie plus tard."); return; }
      const pins: Pin[] = await inventory.json();
      const current = new Map(pins.map(pin => [pin.id, pin]));
      if (cart.some(item => !current.has(item.id))) {
        setError("Un article a été retiré du catalogue. Retire-le du panier pour continuer.");
        return;
      }
      if (cart.some(item => !priced(current.get(item.id)?.price))) {
        setError("Le prix d’un article est à confirmer. Retire-le du panier pour continuer.");
        return;
      }
      if (cart.some(item => Number(current.get(item.id)?.price) !== Number(item.price))) {
        update(cart.map(item => ({ ...item, price: current.get(item.id)?.price ?? item.price })));
        setError("Les prix ont changé. Vérifie le nouveau total avant de confirmer.");
        return;
      }
      const result = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: cart.map(({ id, quantity }) => ({ id, quantity })) }),
      });
      if (!result.ok) {
        const data = await result.json().catch(() => null);
        setError(data?.error || "Impossible d’envoyer ta commande.");
        return;
      }
      update([]);
      setSent(true);
      window.scrollTo(0, 0);
    } catch {
      setError("Connexion interrompue. Vérifie tes commandes avant de réessayer.");
    } finally { setLoading(false); }
  }

  if (!ready) return <p role="status">Chargement du panier…</p>;

  return (
    <div className="cap-wrap cap-section cap-basket-page">
      <div className="cap-section-head">
        <h1 className="cap-title">{sent ? "Commande envoyée" : "Mon panier"}</h1>
        {!!cart.length && <a className="cap-link" href="/pins/">Continuer mes achats</a>}
      </div>
      {!cart.length ? (
        <div className="space-y-5" role="status">
          <p>{sent ? "Suis son avancement dans tes commandes." : "Ton panier est vide."}</p>
          <a className="cap-primary" href={sent ? "/myorders/" : "/pins/"}>{sent ? "Mes commandes" : "Voir le catalogue"}</a>
        </div>
      ) : (
        <div className="cap-cart">
          <ul>
            {cart.map(item => (
              <li key={item.id}>
                <img src={item.imageUrl} alt="" width="400" height="300" loading="lazy" />
                <div>
                  <h2>{item.title}</h2>
                  <p>{price(item.price)} par pièce</p>
                  <button type="button" className="cap-link" disabled={loading}
                    onClick={() => update(cart.filter(row => row.id !== item.id))}>Retirer</button>
                </div>
                <Quantity title={item.title} amount={item.quantity} disabled={loading} onChange={quantity => {
                  update(cart.map(row => row.id === item.id ? { ...row, quantity } : row));
                }} />
                <strong>{price(Number(item.price) * item.quantity)}</strong>
              </li>
            ))}
          </ul>
          <aside>
            <h2>Total <strong>{price(cart.reduce((sum, item) => sum + Number(item.price)*item.quantity, 0))}</strong></h2>
            <p>Retrait à la CAP, au 69, boulevard Dolez à Mons.</p>
            <button type="button" className="cap-primary" disabled={loading} onClick={checkout}>
              {loading ? "Envoi…" : "Envoyer la commande"}
            </button>
            {error && <p role="alert" className="cap-notice">{error}</p>}
          </aside>
        </div>
      )}
    </div>
  );
}
