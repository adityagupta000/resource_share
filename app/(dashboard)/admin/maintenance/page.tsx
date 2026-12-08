import { MaintenanceHistory } from "@/components/admin/maintenance-history";
import { getAuthorizedMaintenanceHistory } from "@/lib/maintenance-history";
import { getTimelineRangeForPreset } from "@/lib/maintenance-timeline";

export default async function MaintenancePage() {
  const now = new Date();
  const history = await getAuthorizedMaintenanceHistory(now);
  const initialTimelineRange = getTimelineRangeForPreset("30d", now);

  return (
    <MaintenanceHistory
      {...history}
      initialTimelineRange={initialTimelineRange}
    />
  );
}
