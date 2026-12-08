import { MaintenanceHistory } from "@/components/admin/maintenance-history";
import { getAuthorizedMaintenanceHistory } from "@/lib/maintenance-history";
import { getTimelineRangeForPreset } from "@/lib/maintenance-timeline";

export default async function MaintenancePage() {
  const history = await getAuthorizedMaintenanceHistory();
  const initialTimelineRange = getTimelineRangeForPreset("30d");

  return (
    <MaintenanceHistory
      {...history}
      initialTimelineRange={initialTimelineRange}
    />
  );
}
