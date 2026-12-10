import { useOptionalRBACAuth } from "@/lib/permissions";
import { TimeTracker } from "./time-tracker";

/**
 * Keeps a running timer visible on every dashboard page. Renders nothing for
 * roles that cannot track time (no timer to show, no request made).
 */
export function GlobalTimer() {
  const rbac = useOptionalRBACAuth();
  if (!rbac?.hasPermission("canTrackTime")) return null;
  return (
    <div className="border-b px-4 py-1.5">
      <TimeTracker variant="compact" />
    </div>
  );
}

export default GlobalTimer;
