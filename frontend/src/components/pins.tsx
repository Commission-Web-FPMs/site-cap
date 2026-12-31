import { useEffect, useState } from "react";
import { viewer } from "../lib/viewer";
import { price, priced, readCart, storeCart, type Pin } from "../lib/cart";
import Quantity from "./Quantity";
import FilteredCatalogue, { category } from "./FilteredCatalogue";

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

  return (
    <div className="cap-wrap cap-section">
      <div className="cap-section-head">
        <h1 className="cap-title" id="catalogue" tabIndex={-1}>Catalogue</h1>
        {phase === "ready" && !member && <a className="cap-link" href="/login/">Se connecter pour réserver</a>}
      </div>
      {phase === "loading" && <p role="status">Chargement du catalogue…</p>}
      {phase === "error" && <p role="alert">Catalogue indisponible. <a href="" className="cap-link">Réessayer</a></p>}
      {phase === "ready" && <FilteredCatalogue pins={pins}>{items => (
        <ul className="cap-products">
          {items.map(pin => {
            const amount = quantities[pin.id] || 1;
            return (
              <li key={pin.id}>
                <img src={pin.imageUrl} alt={pin.title} width="400" height="300" loading="lazy" decoding="async" />
                <p className="cap-tag">{category(pin)}</p>
                <h2>{pin.title}</h2>
                {pin.description && <p className="cap-detail">{pin.description}</p>}
                <strong>{price(pin.price)}</strong>
                <p className="cap-stock">{pin.stock > 0 ? `En stock · ${pin.stock}` : "Délai à confirmer"}</p>
                {member && priced(pin.price) && (
                  <div className="cap-purchase">
                    <Quantity title={pin.title} amount={amount}
                      onChange={quantity => setQuantities(prev => ({ ...prev, [pin.id]: quantity }))} />
                    <button type="button" className="cap-primary" onClick={() => add(pin)}>
                      Ajouter{amount > 1 ? " · " + price(+pin.price * amount) : ""}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}</FilteredCatalogue>}
      {notice && <p className="cap-toast" role="status">{notice} <a href="/cart/">Voir le panier</a></p>}
    </div>
  );
}
