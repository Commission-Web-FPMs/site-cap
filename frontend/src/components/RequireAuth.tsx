import { useEffect, useState } from "react";

interface RequireAuthProps {
  children: React.ReactNode;
  redirectTo?: string; // URL de redirection si non connecté
  loader?: React.ReactNode; // Affichage pendant vérification
}

export default function RequireAuth({
  children,
  redirectTo = "/login",
  loader = <div>Chargement...</div>,
}: RequireAuthProps) {
  const [checking, setChecking] = useState(true);
  const [authorized, setAuthorized] = useState(false);

  useEffect(() => {
    const checkAuth = async () => {

      try {
        const res = await fetch("/api/me", { credentials: "include" });

        if (!res.ok) {
          console.warn("[RequireAuth] Non autorisé, redirection vers", redirectTo);
          window.location.href = redirectTo;
        } else {
          setAuthorized(true);
        }
      } catch (err) {
        console.error("[RequireAuth] Erreur lors de la requête fetch :", err);
        window.location.href = redirectTo;
      } finally {
        setChecking(false);
      }
    };

    checkAuth();
  }, [redirectTo]);

  if (checking) {
    return <>{loader}</>;
  }

  if (!authorized) {
    return null;
  }

  return <>{children}</>;
}
