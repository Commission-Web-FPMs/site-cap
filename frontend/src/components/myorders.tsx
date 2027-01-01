import { useEffect, useState } from "react";
import { price } from "../lib/cart";

type Penne = {
  id: number;
  couleur: string;
  liseré: string;
  broderie: string;
  tourDeTete: string;
  status: string;
};

type Order = {
  id: string;
  archived: boolean;
  can_cancel: boolean;
  status: string;
  created_at: string;
  items: { title: string; price: number; quantity: number }[];
  total_price?: number;
};

type CustomPin = {
  id: number;
  title: string;
  quantity: number;
  notes: string;
  logoUrl: string;
  status: string;
  created_at: string;
};

const date = (value: string) => new Date(value).toLocaleString("fr-BE", {
  dateStyle: "long", timeStyle: "short", timeZone: "Europe/Brussels",
});

async function list<T>(path: string): Promise<T[]> {
  const response = await fetch(path);
  if (!response.ok) throw new Error();
  return response.json();
}

function Status({ value }: { value: string }) {
  const color = value === "Archivée" ? "text-gray-600" :
    ["annulée", "refusée"].includes(value) ? "text-red-700" :
    value === "en attente" ? "text-amber-800" : "text-green-800";
  return <span className={color + " rounded-full border border-current px-2.5 py-1 text-xs font-semibold uppercase tracking-wide"}>{value}</span>;
}

export default function MyOrders() {
  const [pennes, setPennes] = useState<Penne[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [pins, setPins] = useState<CustomPin[]>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "error">("loading");
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [notice, setNotice] = useState("");

  async function cancel(order: Order) {
    if (cancelling || !order.can_cancel) return;
    setCancelling(order.id);
    setNotice("");
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(order.id)}/cancel`, {
        method: "POST", redirect: "error",
      });
      if (!response.ok || (await response.json()).status !== "annulée") throw new Error();
      setOrders(rows => rows.map(row => row.id === order.id
        ? { ...row, status: "annulée", can_cancel: false } : row));
      setNotice(`Commande n° ${order.id.slice(0, 8)} annulée. Elle reste dans ton historique.`);
    } catch {
      setNotice("Annulation non confirmée. Actualise la page pour vérifier le statut de ta commande.");
    } finally {
      setCancelling(null);
    }
  }

  async function refresh() {
    setNotice("");
    setPhase("loading");
    try {
      const [articles, hats, custom] = await Promise.all([
        list<Order>("/api/orders"),
        list<Penne>("/api/penne-requests/"),
        list<CustomPin>("/api/pins/requests/"),
      ]);
      setOrders(articles);
      setPennes(hats);
      setPins(custom);
      setPhase("ready");
    } catch {
      setPhase("error");
    }
  }
  useEffect(() => { refresh(); }, []);

  return (
    <div className="cap-orders">
      <div className="cap-section-head">
        <h1 className="cap-title">Mes commandes</h1>
        <button className="cap-link" disabled={phase === "loading" || !!cancelling} onClick={refresh}>Actualiser</button>
      </div>
      <p role="status">{notice}</p>
      {phase === "loading" && <p role="status">Chargement des commandes…</p>}
      {phase === "error" && <p role="alert">Impossible de récupérer tes commandes. Actualise la page pour réessayer.</p>}
      {phase === "ready" && <>
        <section>
          <h2>Articles</h2>
          {!orders.length && <p>Aucune commande. <a className="cap-link" href="/pins/">Voir le catalogue</a></p>}
          {orders.map(order => (
            <article key={order.id}>
              <header>
                <h3>Commande #{order.id.slice(0, 8)}</h3>
                <Status value={order.archived ? "Archivée" : order.status} />
              </header>
              {order.archived && <p>Statut à l’archivage · {order.status}</p>}
              <p>{date(order.created_at)}</p>
              <ul>
                {order.items.map((item, index) => (
                  <li key={index}>{item.title} · {item.quantity} × {price(item.price)}</li>
                ))}
              </ul>
              <strong>Total {price(order.total_price ?? order.items.reduce((sum, item) => sum + item.price * item.quantity, 0))}</strong>
              {order.can_cancel && (
                <details>
                  <summary className="cap-link cursor-pointer py-3">Annuler cette commande</summary>
                  <p>La CAP ne préparera pas ces articles. La commande restera dans ton historique.</p>
                  <button className="mt-2 min-h-11 rounded bg-red-800 px-3 py-2 font-semibold text-white disabled:opacity-60"
                    disabled={!!cancelling} onClick={() => cancel(order)}>
                    {cancelling === order.id ? "Annulation en cours…" : "Confirmer l’annulation"}
                  </button>
                </details>
              )}
            </article>
          ))}
        </section>
        <section>
          <h2>Pennes</h2>
          {!pennes.length && <p>Aucune demande. <a className="cap-link" href="/DemandePenne/">Demander une penne</a></p>}
          {pennes.map(penne => (
            <article key={penne.id}>
              <header>
                <h3>Demande #{penne.id}</h3>
                <Status value={penne.status} />
              </header>
              <p>Couleur · {penne.couleur}</p>
              <p>Liseré · {penne.liseré}</p>
              <p>Broderie · {penne.broderie}</p>
              <p>Tour de tête · {penne.tourDeTete}</p>
            </article>
          ))}
        </section>
        <section>
          <h2>Pin’s sur mesure</h2>
          {!pins.length && <p>Aucune demande. <a className="cap-link" href="/demande-pins/">Créer une demande</a></p>}
          {pins.map(pin => (
            <article key={pin.id}>
              <header>
                <h3>Demande #{pin.id} · {pin.title}</h3>
                <Status value={pin.status} />
              </header>
              <p>{date(pin.created_at)}</p>
              <p>Quantité · {pin.quantity}</p>
              {pin.notes && <p className="whitespace-pre-line">{pin.notes}</p>}
              {pin.logoUrl && (
                <a className="cap-link flex items-center gap-3" href={pin.logoUrl} target="_blank" rel="noopener noreferrer">
                  <img src={pin.logoUrl} alt="" width="90" height="90" loading="lazy" decoding="async" />
                  Voir le visuel
                </a>
              )}
            </article>
          ))}
        </section>
      </>}
    </div>
  );
}
