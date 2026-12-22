import { EditPanel } from "@/components/edit-panel";
import { SearchPaged } from "@/components/search";
import Link from "next/link";
import { and, asc, eq, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { activeDhams, allDhams } from "@/lib/lookups";
import { setAvailabilityForRole, toggleAvailability, togglePerson } from "@/app/actions/setup";
import { ROLE_LABEL, type Role } from "@/lib/terms";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui";
import { EditPersonForm, PersonForm, ResetPasswordForm } from "./forms";
import { AccessToggle } from "./access-forms";
import { toggleCentral, toggleTempleSale, toggleTempleStore } from "@/app/actions/registration";
import { canManageAccess, coSevakCount, coSevakLimit, newDevoteeDefaults } from "@/lib/registration";
import { CoSevakLimitCard } from "./qr-mode";
import { DeleteButton } from "@/components/delete";
import { deletePerson } from "@/app/actions/setup";
import { fmtDate, todayIST } from "@/lib/format";
import { PendingButton } from "@/components/client";

export default async function PeoplePage({ searchParams }: { searchParams: Promise<{ role?: string; dham?: string }> }) {
  const u = await requireUser("admin", "manager");
  const sp = await searchParams;
  const isAdmin = u.role === "admin";
  const allowed = isAdmin ? ["manager", "devotee", "contact", "temple_store", "admin", "viewer"] : ["devotee", "manager", "contact"];
  const role = (allowed.includes(sp.role ?? "") ? sp.role : "devotee") as Role;
  const c: SQL[] = [eq(schema.user.role, role)];
  if (!isAdmin) c.push(eq(schema.user.dhamId, u.dhamId!));
  else if (sp.dham) c.push(eq(schema.user.dhamId, Number(sp.dham)));
  const mayManage = (p: { id: string; role: string; isCoSevak: boolean; isMainAdmin: boolean }) =>
    !(p.isMainAdmin && p.id !== u.id) && isAdmin || (p.id !== u.id && (p.role === "devotee" || p.role === "contact" || (p.role === "manager" && p.isCoSevak)));
  const defaults = await newDevoteeDefaults();
  const coLimit = role !== "manager" ? null : isAdmin
    ? await Promise.all((await activeDhams()).map(async (d) => ({ dhamId: d.id, name: d.name, limit: d.maxCoSevaks ?? 1, have: await coSevakCount(d.id) })))
    : [{ dhamId: u.dhamId!, name: u.dhamName ?? "", limit: await coSevakLimit(u.dhamId!), have: await coSevakCount(u.dhamId!) }];
  const [people, dhams, all] = await Promise.all([
    db.select().from(schema.user).where(and(...c)).orderBy(asc(schema.user.name)),
    activeDhams(),
    allDhams(),
  ]);
  const dn = new Map(all.map((d) => [d.id, d.name]));
  // Darshan Sevak form: active, approved devotees to watch (Devotee view) — only loaded on that tab.
  const watchable = isAdmin && role === "viewer"
    ? (await db.select({ id: schema.user.id, name: schema.user.name, dhamId: schema.user.dhamId }).from(schema.user)
        .where(and(eq(schema.user.role, "devotee"), eq(schema.user.isActive, true), eq(schema.user.approvalStatus, "approved"))).orderBy(asc(schema.user.name)))
        .map((d) => ({ id: d.id, name: d.name, dham: d.dhamId ? dn.get(d.dhamId) ?? "—" : "—" }))
    : [];
  const watchName = new Map(watchable.map((d) => [d.id, d.name]));
  const label = { manager: "Sector Sevaks", devotee: "Devotees", admin: "Chakra Sevaks", contact: "Contact Collection Sevaks", temple_store: "Temple Store Sevaks", viewer: "Darshan Sevaks" }[role];
  const today = todayIST();

  return (
    <>
      <PageHeader
        title={isAdmin ? "Sevaks & Devotees" : "My Devotees & Co-Sevaks"}
        crumbs={[{ label: "Home", href: "/dashboard" }, { label: isAdmin ? "Settings" : "More" }, { label: isAdmin ? "Sevaks & Devotees" : "My Devotees & Co-Sevaks" }]}
        doHere={isAdmin ? "Add the people who use the app, choose their role and Dham, and decide who may see Book Availability." : `Add devotees of ${u.dhamName}, or a Co-Sevak to help you run it, and help them if they forget their password.`}
        next="They can log in with their mobile number and the password you set. A short tour guides them on first login."
        actions={<><Link href="/people/registration" className="btn-secondary btn-sm">Registration QR</Link><Link href="/people/requests" className="btn-secondary btn-sm">Registration Requests</Link></>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {(allowed as Role[]).map((r) => (
          <Link key={r} href={`/people?role=${r}`} className={`btn-sm ${role === r ? "btn-primary" : "btn-secondary"}`}>{ROLE_LABEL[r]}s</Link>
        ))}
        {isAdmin && (role === "manager" || role === "devotee") && (
          <span className="ml-auto flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-ink-700">Book Availability for all {label.toLowerCase()}:</span>
            <form action={setAvailabilityForRole}><input type="hidden" name="role" value={role} /><input type="hidden" name="on" value="1" /><PendingButton className="btn-secondary btn-sm">Give access</PendingButton></form>
            <form action={setAvailabilityForRole}><input type="hidden" name="role" value={role} /><input type="hidden" name="on" value="0" /><PendingButton className="btn-secondary btn-sm">Remove access</PendingButton></form>
          </span>
        )}
      </div>
      {coLimit && coLimit.length > 0 && <CoSevakLimitCard rows={coLimit} canSwitch={isAdmin} />}
      <div className="grid gap-4 lg:grid-cols-5">
        <Card title={`Add a ${ROLE_LABEL[role]}`} className="lg:col-span-2 lg:self-start">
          {isAdmin && dhams.length === 0 && role !== "admin" && role !== "viewer" && role !== "temple_store" ? (
            <EmptyState icon="🛕" title="Add a Dham first." action={<Link href="/dhams" className="btn-primary btn-sm">Add a Dham</Link>}>Sector Sevaks and devotees belong to a Dham.</EmptyState>
          ) : (
            <PersonForm key={role} role={role} dhams={dhams.map((d) => ({ id: d.id, name: d.name }))} isAdmin={isAdmin} devotees={watchable} defaultAvailability={defaults.availability} />
          )}
        </Card>
        <Card title={`${label} (${people.length})`} className="lg:col-span-3" actions={isAdmin && role !== "admin" && role !== "viewer" && role !== "temple_store" ? (
          <form action="/people" className="flex gap-2">
            <input type="hidden" name="role" value={role} />
            <select name="dham" defaultValue={sp.dham ?? ""} className="field-input py-2 text-sm" aria-label="Filter by Dham">
              <option value="">All Dhams</option>
              {all.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
            <button className="btn-secondary btn-sm">Filter</button>
          </form>
        ) : undefined}>
          {people.length === 0 ? (
            <EmptyState icon="🙋" title={`No ${label.toLowerCase()} yet.`}>Add one using the form.</EmptyState>
          ) : (
            <SearchPaged as="ul" className="divide-y divide-stone-100" label={label.toLowerCase()} testId="people-list" what="person"
              placeholder="Search by name or mobile number" keys={people.map((p) => [p.name, p.phone, p.email.endsWith(".local") ? "" : p.email, p.dhamId ? dn.get(p.dhamId) : ""].join(" "))}>
              {people.map((p) => (
                <li key={p.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="flex flex-wrap items-center gap-1.5 font-semibold">
                        {p.name}
                        {p.isCoSevak && <Badge tone="purple" title={`An extra ${ROLE_LABEL[p.role]} who helps maintain the app`}>🛠 Co-Sevak</Badge>}
                        {p.role !== "admin" && p.canSeeAvailability && <Badge tone="blue" title="May see Book Availability in all Dhams">👁 Availability</Badge>}
                        {p.role === "admin" && p.isMainAdmin && <Badge tone="purple" title="Main login. Other Chakra Sevaks can't change it.">Admin</Badge>}
                        {p.id === u.id && <Badge tone="green">You</Badge>}
                        {p.isActive ? null : <Badge>Inactive</Badge>}
                        {p.role === "viewer" && <Badge tone="amber" title="Sees, changes nothing">👁 View only</Badge>}
                        {p.role === "viewer" && (
                          <Badge tone="purple" data-testid="viewer-level">
                            {p.viewAs === "manager" ? `🛕 Sector view · ${p.dhamId ? dn.get(p.dhamId) : "—"}` : p.viewAs === "devotee" ? `🙏 Watching ${watchName.get(p.viewUserId ?? "") ?? "a devotee (inactive?)"}` : "🏆 Chakra view"}
                          </Badge>
                        )}
                        {p.role === "viewer" && p.accessUntil && (p.accessUntil < today ? <Badge tone="red">Access ended {fmtDate(p.accessUntil)}</Badge> : <Badge tone="blue">Until {fmtDate(p.accessUntil)}</Badge>)}
                        {p.isCentralStoreSevak && <Badge tone="purple">Central Store Sevak</Badge>}
                        {p.isTempleStoreSevak && p.role !== "temple_store" && <Badge tone="gray" title="Temple Store Sevak is now its own role. This old switch no longer gives Temple Store screens: change the role in Edit.">Old Temple Store switch (not used)</Badge>}
                        {u.templeOn && p.canTempleSale && <Badge tone="amber">🛕 Temple sale</Badge>}
                        {p.role === "devotee" && p.approvalStatus === "pending" && <Badge tone="amber">Awaiting approval</Badge>}
                        {p.role === "devotee" && p.approvalStatus === "rejected" && <Badge tone="red">Not approved</Badge>}
                        {p.role === "devotee" && p.approvalStatus === "approved" && (
                          <>
                            <Badge tone={p.canDistributeBooks ? "green" : "gray"}>Book Distribution: {p.canDistributeBooks ? "Enabled" : "Disabled"}</Badge>
                            {p.canViewDhamSales && <Badge tone="blue">Dham Sales View</Badge>}
                          </>
                        )}
                      </p>
                      <p className="text-sm text-ink-500">
                        📱 {p.phone ?? "—"}{p.dhamId ? ` · ${dn.get(p.dhamId)}` : ""}{p.email.endsWith(".local") ? "" : ` · ${p.email}`}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap [&_button]:h-full [&_button]:w-full [&_button]:text-[13px] sm:[&_button]:w-auto sm:[&_button]:text-sm [&>*:empty]:hidden">
                      {p.role === "devotee" && p.approvalStatus === "approved" && canManageAccess(u, p) && (
                        <>
                          <AccessToggle id={p.id} permission="book_distribution" on={p.canDistributeBooks} label="Book Distribution" />
                          <AccessToggle id={p.id} permission="dham_sales_view" on={p.canViewDhamSales} label="Dham Sales View" />
                        </>
                      )}
                      {u.templeOn && !u.readOnly && (p.role === "manager" || p.role === "devotee") && p.approvalStatus === "approved" && (isAdmin || p.dhamId === u.dhamId) && (
                        <form action={toggleTempleSale}>
                          <input type="hidden" name="id" value={p.id} />
                          <PendingButton className="btn-secondary btn-sm" data-testid="toggle-temple-sale">{p.canTempleSale ? "Temple sale: turn OFF" : "Temple sale: turn ON"}</PendingButton>
                        </form>
                      )}
                      {isAdmin && (p.role === "manager" || p.role === "devotee") && (
                        <form action={toggleAvailability}>
                          <input type="hidden" name="id" value={p.id} />
                          <PendingButton className="btn-secondary btn-sm">{p.canSeeAvailability ? "Remove Availability" : "Allow Availability"}</PendingButton>
                        </form>
                      )}
                      {isAdmin && (p.role === "manager" || p.role === "devotee") && p.approvalStatus === "approved" && (
                        <form action={toggleCentral}>
                          <input type="hidden" name="id" value={p.id} />
                          <PendingButton className="btn-secondary btn-sm" data-testid="toggle-central">{p.isCentralStoreSevak ? "Remove Central Store Sevak" : "Make Central Store Sevak"}</PendingButton>
                        </form>
                      )}
                      {isAdmin && p.isTempleStoreSevak && p.role !== "temple_store" && (
                        <form action={toggleTempleStore}>
                          <input type="hidden" name="id" value={p.id} />
                          <PendingButton className="btn-secondary btn-sm" data-testid="toggle-temple-store" title="Temple Store Sevak is now its own role. To make someone Temple Store Sevak, change their role in Edit.">Clear old Temple Store switch</PendingButton>
                        </form>
                      )}
                      {p.id !== u.id && mayManage(p) && (
                        <form action={togglePerson}>
                          <input type="hidden" name="id" value={p.id} />
                          <PendingButton className="btn-secondary btn-sm">{p.isActive ? "Mark as Inactive" : "Mark as Active"}</PendingButton>
                        </form>
                      )}
                    </div>
                  </div>
                  {p.id !== u.id && mayManage(p) && (
                    <EditPanel label="Edit · reset password · delete" title={`Edit ${p.name}`}>
                        <EditPersonForm p={p} dhams={all.map((d) => ({ id: d.id, name: d.name }))} isAdmin={isAdmin} devotees={watchable} />
                        <div className="border-t border-stone-200 pt-3">
                          <p className="mb-1.5 text-sm font-semibold">Forgot password? Set a new one</p>
                          <ResetPasswordForm id={p.id} />
                        </div>
                        <div className="border-t border-stone-200 pt-3">
                          <DeleteButton action={deletePerson} id={p.id} label="Delete account" confirm={`Delete ${p.name}'s account?`} />
                        </div>
                    </EditPanel>
                  )}
                </li>
              ))}
            </SearchPaged>
          )}
        </Card>
      </div>
    </>
  );
}
