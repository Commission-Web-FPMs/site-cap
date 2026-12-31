import { useEffect, useState, type ReactNode } from "react";
import { viewer } from "../lib/viewer";

interface Props {
  children: ReactNode;
  allowedRoles?: string[];
  redirectTo?: string;
  loader?: ReactNode;
}

export default function RequireRole({ children, allowedRoles = ["admin"], redirectTo = "/", loader }: Props) {
  const [role, setRole] = useState<string>();
  const [error, setError] = useState(false);
  useEffect(() => {
    viewer().then(user => setRole(user?.role || "")).catch(() => setError(true));
  }, []);
  const allowed = role && (!allowedRoles.length || allowedRoles.includes(role));
  useEffect(() => {
    if (role !== undefined && !allowed) location.replace(role ? redirectTo : "/login/");
  }, [role, allowed, redirectTo]);
  if (error) return <p role="alert">Connexion interrompue. <a href="" className="underline">Réessayer</a></p>;
  if (!allowed) return <>{loader || <p role="status">Vérification de l’accès…</p>}</>;
  return <>{children}</>;
}
