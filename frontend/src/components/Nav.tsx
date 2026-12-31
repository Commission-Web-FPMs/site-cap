import { useEffect, useRef, useState } from "react";
import Logo from "@images/LogoCap.svg?url";
import { viewer, type Viewer } from "../lib/viewer";
import { readCart } from "../lib/cart";

const links = [
  ["Catalogue", "/pins/"],
  ["Pin’s sur mesure", "/demande-pins/"],
  ["Pennes", "/DemandePenne/"],
];
const account = [["Mon profil", "/account/"], ["Mes commandes", "/myorders/"]];

export default function Navigation({ path }: { path: string }) {
  const [user, setUser] = useState<Viewer | null>(null);
  const [count, setCount] = useState(0);
  const [failure, setFailure] = useState(false);
  const mobile = useRef<HTMLDialogElement>(null);
  const profile = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    viewer().then(setUser).catch(() => setFailure(true));
    const refresh = () => setCount(readCart().reduce((total, item) => total + item.quantity, 0));
    const close = (event: Event) => {
      if (profile.current && !profile.current.contains(event.target as Node)) profile.current.open = false;
    };
    refresh();
    window.addEventListener("storage", refresh);
    window.addEventListener("cap:cart", refresh);
    document.addEventListener("click", close);
    return () => {
      window.removeEventListener("storage", refresh);
      window.removeEventListener("cap:cart", refresh);
      document.removeEventListener("click", close);
    };
  }, []);

  async function logout() {
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      try { localStorage.removeItem("cart"); } catch { /* Storage may be disabled. */ }
      location.replace("/");
    } catch { setFailure(true); mobile.current?.close(); }
  }

  const navLink = ([label, href]: string[]) => (
    <a key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</a>
  );
  const primary = links.map(navLink);
  const personal = user ? (
    <>
      {account.map(navLink)}
      {user.role === "admin" && navLink(["Administration", "/admin/"])}
      <button type="button" onClick={logout}>Se déconnecter de CAP</button>
    </>
  ) : null;
  return (
    <nav className="cap-wrap cap-nav" aria-label="Navigation principale">
      <a className="cap-brand" href="/" aria-label="CAP, accueil">
        <img src={Logo.split("?")[0]} width="40" height="40" alt="" />
        <span>CAP</span>
      </a>
      <div className="cap-links">{primary}</div>
      <div className="cap-actions">
        {user && (
          <a className="cap-basket" href="/cart/" aria-label={`Panier, ${count} article(s)`}>
            <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 8h16l1 13H3L4 8Z"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>
            </svg>
            {count > 0 && <span>{count > 99 ? "99+" : count}</span>}
          </a>
        )}
        {user ? (
          <details ref={profile} className="cap-profile" onKeyDown={event => {
            if (event.key === "Escape") {
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }
          }}>
            <summary className="cap-login">Mon compte <span aria-hidden="true">⌄</span></summary>
            <div className="cap-dropdown">{personal}</div>
          </details>
        ) : <a className="cap-login" href="/login/">Se connecter</a>}
        <button type="button" className="cap-menu" aria-label="Ouvrir le menu" aria-haspopup="dialog" onClick={() => mobile.current?.showModal()}>
          <svg width="25" height="25" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M3 5h18M3 12h18M3 19h18"/>
          </svg>
        </button>
      </div>
      <dialog ref={mobile} aria-label="Menu" className="cap-dialog" onClick={event => {
        if (event.target === mobile.current) mobile.current.close();
      }}>
        <div>
          <div className="cap-dialog-title">Menu
            <button type="button" aria-label="Fermer le menu" onClick={() => mobile.current?.close()}>×</button>
          </div>
          {primary}
          {user ? <>{navLink(["Mon panier", "/cart/"])}{personal}</> :
            <>{navLink(["Se connecter", "/login/"])}{navLink(["Demander un accès", "/register/"])}</>}
        </div>
      </dialog>
      {failure && <p className="cap-toast" role="alert">Connexion interrompue. <a href="">Recharger</a></p>}
    </nav>
  );
}
