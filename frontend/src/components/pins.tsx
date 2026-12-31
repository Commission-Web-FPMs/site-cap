import { useEffect, useState } from "react";
import { viewer } from "../lib/viewer";
import { price, priced, readCart, storeCart, type Pin } from "../lib/cart";
import Quantity from "./Quantity";
import FilteredCatalogue from "./FilteredCatalogue";

export default function Catalogue() {
  const [pins, setPins] = useState<Pin[]>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [member, setMember] = useState(false);
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [notice, setNotice] = useState("");

  useEffect(() => {
    viewer().then(me => setMember(!!me)).catch(() => setMember(false));
    fetch("/api/pins/").then(async response => {
      if (!response.ok) throw new Error();
      setPins(await response.json());
      setPhase("ready");
    }).catch(() => setPhase("error"));
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setNotice(""), 3800);
    return () => clearTimeout(timer);
  }, [notice]);

  function add(item: Pin) {
    if (!priced(item.price)) return;
    const cart = readCart();
    const quantity = quantities[item.id] || 1;
    const total = quantity + (cart.find(row => row.id === item.id)?.quantity || 0);
    if (total > 999999) { setNotice("Quantité trop grande."); return; }
    const next = cart.filter(row => row.id !== item.id);
    next.push({ ...item, quantity: total });
    if (!storeCart(next)) {
      setNotice("Impossible d’enregistrer le panier sur cet appareil.");
      return;
    }
    setQuantities(prev => ({ ...prev, [item.id]: 1 }));
    setNotice(`${quantity} × ${item.title} ajouté au panier.`);
  }

  const header = (
    <div className="cap-section-head">
      <div>
        <h1 className="cap-title" id="catalogue" tabIndex={-1}>Liste des articles</h1>
        <p className="text-sm text-gray-600 sm:text-base">Parcourez nos pin’s par catégorie, ajustez la quantité puis ajoutez-les à votre panier.</p>
      </div>
      {phase === "ready" && (member
        ? <a className="cap-link" href="/cart/">Voir mon panier</a>
        : <a className="cap-link" href="/login/">Se connecter pour réserver</a>)}
    </div>
  );

  return (
    <div className="cap-wrap cap-section">
      {phase !== "ready" && header}
      {phase === "loading" && <p role="status">Chargement du catalogue…</p>}
      {phase === "error" && <p role="alert">Catalogue indisponible. <a href="" className="cap-link">Réessayer</a></p>}
      {phase === "ready" && <FilteredCatalogue pins={pins} header={header}>{pin => {
        if (!member || !priced(pin.price)) return null;
        const amount = quantities[pin.id] || 1;
        return (
          <div className="cap-purchase">
            <span className="text-sm font-medium">Quantité</span>
            <Quantity title={pin.title} amount={amount}
              onChange={quantity => setQuantities(prev => ({ ...prev, [pin.id]: quantity }))} />
            <p className="text-sm text-gray-600">Sous-total · {price(+pin.price * amount)}</p>
            <button type="button" className="cap-primary" onClick={() => add(pin)}>Ajouter au panier</button>
          </div>
        );
      }}</FilteredCatalogue>}
      {notice && <p className="cap-toast" role="status">{notice} <a href="/cart/">Voir le panier</a></p>}
    </div>
  );
}
