import { useEffect, useRef, useState } from "react";
import Logo from "@images/LogoCap.svg?url";
import { viewer, type Viewer } from "../lib/viewer";
import { readCart } from "../lib/cart";

const access = [["Se connecter", "/login/"], ["S’inscrire", "/register/"]];
const links = [
  ["Articles", "/pins/"],
  ["Pins personnalisés", "/demande-pins/"],
  ["Demande de Penne", "/DemandePenne/"],
];
const federation = <a className="cap-fede" href="https://www.fede.fpms.ac.be/cercles&commissions/cap">Site Fédé</a>;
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
  const primary = [
    ...(user ? [] : access),
    ...links,
    ...(user?.role === "admin" ? [["Admin", "/admin/"]] : []),
  ].map(navLink);
  const personal = user ? (
    <>
      {account.map(navLink)}
      {navLink(["Mon panier", "/cart/"])}
      <button type="button" onClick={logout}>Se déconnecter de CAP</button>
    </>
  ) : null;
  return (
    <nav className="cap-nav container mx-auto grid grid-cols-[1fr_auto] gap-4 p-4" aria-label="Navigation principale">
      <div className="contents lg:col-span-2 lg:flex lg:items-center">
        <a className="inline-flex items-center gap-3 hover:underline" href="/" aria-label="CAP, accueil de la Centrale d'achat polytech">
          <img src={Logo.split("?")[0]} width="48" height="48" className="h-12 w-auto max-w-[70px]" alt="" />
          <span className="lg:hidden">CAP</span>
          <span className="hidden text-lg lg:inline">Centrale d'achat polytech</span>
        </a>
        <div className="col-start-3 row-start-1 flex items-center gap-3 lg:hidden">
          {!user && <a className="cap-guest hidden min-[370px]:inline" aria-label="Non connecté, se connecter" href="/login/">Non connecté</a>}
          <button type="button" className="cap-menu" aria-label="Ouvrir le menu" aria-haspopup="dialog" onClick={() => mobile.current?.showModal()}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M3 5h18M3 12h18M3 19h18"/>
            </svg>
            Menu
          </button>
        </div>
      </div>
      <div className="cap-links hidden items-center gap-4 text-sm lg:flex xl:text-base">
        {primary}
        {federation}
      </div>
      <div className="cap-actions col-start-2 row-start-1 lg:row-start-2">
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
        ) : <span className="cap-guest hidden lg:block">Non connecté</span>}
      </div>
      <dialog ref={mobile} aria-label="Menu" className="cap-dialog" onClick={event => {
        if (event.target === mobile.current) mobile.current.close();
      }}>
        <div>
          <div className="cap-dialog-title">Menu
            <button type="button" aria-label="Fermer le menu" onClick={() => mobile.current?.close()}>×</button>
          </div>
          {personal}
          {primary}
          {federation}
        </div>
      </dialog>
      {failure && <p className="cap-toast" role="alert">Connexion interrompue. <a href="">Recharger</a></p>}
    </nav>
  );
}
