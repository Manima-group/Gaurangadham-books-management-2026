import Link from "next/link";
import { requireSignedIn } from "@/lib/session";
import { APPROVAL_LABEL, roleLabel } from "@/lib/terms";
import { logoutAction } from "@/app/actions/auth";
import { Card, PageHeader } from "@/components/ui";
import { PasswordForm } from "./form";
import { PendingButton } from "@/components/client";
import { APP_VERSION } from "@/lib/version";

export default async function AccountPage() {
  const u = await requireSignedIn();
  return (
    <>
      <PageHeader title="My Account" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "My Account" }]} doHere="See your details and change your password." />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="My details">
          <dl className="space-y-2 text-sm">
            <div><dt className="text-ink-500">Name</dt><dd className="font-semibold">{u.selfName}</dd></div>
            <div><dt className="text-ink-500">Role</dt><dd className="font-semibold" data-testid="acct-role">{u.readOnly ? `Darshan Sevak (view only) · ${u.viewAs === "manager" ? "Sector Sevak view" : u.viewAs === "devotee" ? `Devotee view — watching ${u.name}` : "Chakra Sevak view"}` : roleLabel(u)}{u.isCoSevak ? " · 🛠 Co-Sevak" : ""}{u.isCentral && u.role !== "admin" && !u.readOnly ? " · Central Store Sevak" : ""}</dd></div>
            <div><dt className="text-ink-500">Dham</dt><dd className="font-semibold">{u.dhamName ?? (u.role === "admin" ? "All Dhams" : "—")}</dd></div>
            <div><dt className="text-ink-500">Mobile number (for login)</dt><dd className="font-semibold">{u.selfPhone ?? "—"}</dd></div>
            <div><dt className="text-ink-500">App version</dt><dd className="font-semibold tabular-nums" data-testid="acct-version">{APP_VERSION}</dd></div>
            {u.role === "devotee" && !u.readOnly && (
              <>
                <div><dt className="text-ink-500">Registration</dt><dd className="font-semibold" data-testid="acct-approval">{APPROVAL_LABEL[u.approvalStatus]?.label}</dd></div>
                <div><dt className="text-ink-500">Book Distribution</dt><dd className="font-semibold" data-testid="acct-distribution">{u.canDistribute ? "Enabled" : "Disabled"}</dd></div>
                <div><dt className="text-ink-500">Dham Sales View</dt><dd className="font-semibold" data-testid="acct-dhamsales">{u.canViewDhamSales ? "Enabled" : "Disabled"}</dd></div>
              </>
            )}
          </dl>
          <p className="mt-3 text-xs text-ink-500">To change these details, contact your {u.role === "devotee" && !u.readOnly ? "Sector Sevak" : "Chakra Sevak"}.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href="/welcome?again=1" className="btn-secondary btn-sm">🧭 Show the guided tour again</Link>
            <a href="/dashboard?intro=1" className="btn-secondary btn-sm">🎬 Play the intro again</a>
            <form action={logoutAction}><PendingButton pending="Logging out…" className="btn-secondary btn-sm text-red-700">Log out</PendingButton></form>
          </div>
        </Card>
        <Card title="Change password"><PasswordForm /></Card>
      </div>
    </>
  );
}
