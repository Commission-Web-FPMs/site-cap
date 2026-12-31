import RequireRole from "./RequireRole";
import type { ReactNode } from "react";

type Props = { children: ReactNode; redirectTo?: string; loader?: ReactNode };

export default function RequireAuth({ children, redirectTo = "/login/", loader }: Props) {
  return <RequireRole allowedRoles={[]} redirectTo={redirectTo} loader={loader}>{children}</RequireRole>;
}
