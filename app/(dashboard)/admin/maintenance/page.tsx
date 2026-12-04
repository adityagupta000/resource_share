import { MaintenanceHistory } from "@/components/admin/maintenance-history";
import { getAuthorizedMaintenanceHistory } from "@/lib/maintenance-history";

export default async function MaintenancePage() {
  const history = await getAuthorizedMaintenanceHistory();

  return <MaintenanceHistory {...history} />;
}
