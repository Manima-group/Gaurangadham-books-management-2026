import { redirect } from "next/navigation";
import { requireSignedIn } from "@/lib/session";
import { ContactDashboard } from "./contact";
import { Alert } from "@/components/ui";
import { PushCard } from "@/components/push";
import { pushPublicKey } from "@/lib/push";
import { AdminDashboard } from "./admin";
import { ManagerDashboard } from "./manager";
import { DevoteeDashboard } from "./devotee";
import { LimitedDashboard, PendingDashboard } from "./pending";
import { HomePriceCard } from "@/components/price-list";
import { TempleCard, TempleSendCard, TempleStoreHome } from "@/components/temple-card";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ denied?: string }> }) {
  const u = await requireSignedIn();
  // Pending / not-approved registrations see only their status — no tour, no data.
  if (u.approvalStatus !== "approved") return <PendingDashboard user={u} />;
  if (!u.onboarded) redirect("/welcome");
  const sp = await searchParams;
  const storeHome = u.role !== "admin" && u.isTempleStore;
  // Someone who is only a Temple Store Sevak (no book distribution of their own) sees just the Temple Store home.
  const storeOnly = u.templeStoreOnly;
  return (
    <>
      {sp.denied && (
        <div className="mb-4">
          <Alert tone="amber" title="That page is not available for your role.">
            You have been brought back to your Home page.
          </Alert>
        </div>
      )}
      {!u.readOnly && (
        <div className="mb-4">
          <PushCard publicKey={pushPublicKey()} variant="dashboard" />
        </div>
      )}
      {storeHome && <TempleStoreHome user={u} />}
      {u.role === "manager" && <div className="mb-4 lg:max-w-xl empty:hidden"><TempleSendCard user={u} /></div>}
      {/* Temple sale ("At the temple"): devotees with book work see it inside their dashboard. */}
      {u.role !== "contact" && !(u.role === "devotee" && u.canDistribute) && <div className="mb-4 lg:max-w-xl"><TempleCard user={u} /></div>}
      {storeOnly ? null : u.role === "admin" ? <AdminDashboard /> : u.role === "manager" ? <ManagerDashboard user={u} /> : u.role === "contact" ? <ContactDashboard user={u} /> : u.canDistribute ? <DevoteeDashboard user={u} /> : <LimitedDashboard user={u} />}
      <div className="mt-4 lg:max-w-xl"><HomePriceCard /></div>
    </>
  );
}
