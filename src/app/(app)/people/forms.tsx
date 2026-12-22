"use client";

import { useEffect, useState } from "react";
import { addPerson, resetPassword, updatePerson } from "@/app/actions/setup";
import { ActionForm, SubmitButton } from "@/components/client";
import { Field } from "@/components/ui";
import { EmailInput, MobileInput } from "@/components/inputs";

function suggest() {
  const words = ["krishna", "govinda", "madhava", "keshava", "radha", "gopal"];
  return words[Math.floor(Math.random() * words.length)] + (100 + Math.floor(Math.random() * 900));
}

type DevoteeOpt = { id: string; name: string; dham: string };

/** Darshan Sevak: which screens they see — Chakra Sevak view, one Dham's Sector Sevak view, or one devotee's view. */
function ViewerFields({ prefix, dhams, devotees, viewAs, dhamId, viewUserId, errors }: {
  prefix: string; dhams: { id: number; name: string }[]; devotees: DevoteeOpt[];
  viewAs?: string | null; dhamId?: number | null; viewUserId?: string | null; errors?: Record<string, string>;
}) {
  const [lvl, setLvl] = useState(viewAs ?? "admin");
  const byDham = devotees.reduce<Record<string, DevoteeOpt[]>>((a, d) => ((a[d.dham] ??= []).push(d), a), {});
  return (
    <>
      <Field label="Sees as" htmlFor={`${prefix}va`} help={lvl === "manager" ? "Sees one Dham exactly as its Sector Sevak does — devotees, reports, stock, money." : lvl === "devotee" ? "Sees one devotee's screens — their books, sales, money and reports. Nothing of that devotee changes." : "Sees everything a Chakra Sevak sees, all Dhams."}>
        <select id={`${prefix}va`} name="viewAs" value={lvl} onChange={(e) => setLvl(e.target.value)} className="field-input" data-testid="view-as">
          <option value="admin">🏆 Chakra Sevak view — all Dhams</option>
          <option value="manager">🛕 Sector Sevak view — one Dham</option>
          <option value="devotee">🙏 Devotee view — one devotee</option>
        </select>
      </Field>
      {lvl === "manager" && (
        <Field label="Dham" htmlFor={`${prefix}vd`} error={errors?.dhamId}>
          <select id={`${prefix}vd`} name="dhamId" defaultValue={dhamId ?? ""} className="field-input" data-testid="view-dham">
            <option value="">Choose a Dham…</option>
            {dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </Field>
      )}
      {lvl === "devotee" && (
        <Field label="Devotee to watch" htmlFor={`${prefix}vu`} error={errors?.viewUserId}>
          <select id={`${prefix}vu`} name="viewUserId" defaultValue={viewUserId ?? ""} className="field-input" data-testid="view-user">
            <option value="">Choose a devotee…</option>
            {Object.entries(byDham).map(([dham, list]) => (
              <optgroup key={dham} label={dham}>{list.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>
            ))}
          </select>
        </Field>
      )}
    </>
  );
}

/** Today in IST as yyyy-mm-dd (for the date picker's minimum). */
const today = () => new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);

export function PersonForm({ role, dhams, isAdmin, devotees = [], defaultAvailability = false }: { role: string; dhams: { id: number; name: string }[]; isAdmin: boolean; devotees?: DevoteeOpt[]; defaultAvailability?: boolean }) {
  const [r, setR] = useState(role);
  // Suggest a password only in the browser (a random value during server render would not match)
  const [pw, setPw] = useState("");
  useEffect(() => setPw(suggest()), []);
  return (
    <ActionForm action={async (s, fd) => { const res = await addPerson(s, fd); if (res.status === "success") setPw(suggest()); return res; }}>
      {(s) => (
        <>
          {isAdmin ? (
            <Field label="Role" htmlFor="role" help={r === "manager" ? "Runs one Dham: receives books, gives them to devotees, reviews reports." : r === "admin" ? "Sees and manages everything." : r === "viewer" ? "View only: sees the screens you choose below (all Dhams, one Dham, or one devotee) but can't change anything. Access ends on the date you choose." : r === "contact" ? "Only collects contacts of interested people at book tables and programmes. Sees nothing about books or money." : r === "temple_store" ? "Works only at the Temple Store: sends books to Dhams, takes their returns, settles accounts and tallies. Also collects contacts. Sees nothing else, and needs no Dham." : "Distributes books and reports daily sales from their phone."}>
              <select id="role" name="role" value={r} onChange={(e) => setR(e.target.value)} className="field-input" data-testid="role-select">
                <option value="devotee">Devotee</option>
                <option value="manager">Sector Sevak</option>
                <option value="admin">Chakra Sevak</option>
                <option value="contact">Contact Collection Sevak</option>
                <option value="temple_store">Temple Store Sevak</option>
                <option value="viewer">Darshan Sevak (view only)</option>
              </select>
            </Field>
          ) : (
            <Field label="Add as" htmlFor="role" help={r === "manager" ? "A Co-Sevak helps you run this Dham. They get the same screens as you and show a Co-Sevak badge." : r === "contact" ? "Only collects contacts of interested people at book tables and programmes. Sees nothing about books or money." : "Distributes books and reports daily sales from their phone."}>
              <select id="role" name="role" value={r} onChange={(e) => setR(e.target.value)} className="field-input">
                <option value="devotee">Devotee</option>
                <option value="manager">Sector Sevak (Co-Sevak)</option>
                <option value="contact">Contact Collection Sevak</option>
              </select>
            </Field>
          )}
          <Field label="Full name" htmlFor="pname" error={s.fieldErrors?.name}>
            <input id="pname" name="name" className="field-input" autoComplete="off" />
          </Field>
          <Field label="Mobile number" htmlFor="phone" error={s.fieldErrors?.phone} help="They will log in with this number.">
            <MobileInput id="phone" name="phone" placeholder="10-digit number" autoComplete="off" />
          </Field>
          {isAdmin && r === "viewer" && <ViewerFields prefix="n-" dhams={dhams} devotees={devotees} errors={s.fieldErrors} />}
          {isAdmin && r === "viewer" && (
            <Field label="Access until" htmlFor="accessUntil" error={s.fieldErrors?.accessUntil} help="Last day they can log in. After this day the app logs them out automatically. You can extend it any time.">
              <input id="accessUntil" name="accessUntil" type="date" min={today()} className="field-input" data-testid="access-until" />
            </Field>
          )}
          {isAdmin && r !== "admin" && r !== "viewer" && r !== "temple_store" && (
            <Field label="Dham" htmlFor="dhamId" error={s.fieldErrors?.dhamId}>
              <select id="dhamId" name="dhamId" className="field-input" defaultValue="">
                <option value="">Choose a Dham…</option>
                {dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Email" htmlFor="email" optional error={s.fieldErrors?.email} help="Not required. They can also log in with email if you add one.">
            <EmailInput id="email" name="email" autoComplete="off" />
          </Field>
          <Field label="Starting password" htmlFor="password" error={s.fieldErrors?.password} help="Share this with them personally. They can change it later in My Account.">
            <input id="password" name="password" value={pw} onChange={(e) => setPw(e.target.value)} className="field-input font-mono" autoComplete="off" />
          </Field>
          {isAdmin && r === "manager" && (
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" name="coSevak" className="h-9 w-9 shrink-0 accent-brand-600" />
              <span><b>Co-Sevak</b> — an extra Sector Sevak who helps maintain this Dham (shown with a badge).</span>
            </label>
          )}
          {isAdmin && r !== "admin" && r !== "viewer" && r !== "temple_store" && (
            <label className="flex items-center gap-3 text-sm">
              <input key={r} type="checkbox" name="canSeeAvailability" defaultChecked={r === "devotee" && defaultAvailability} className="h-9 w-9 shrink-0 accent-brand-600" />
              <span><b>Can see Book Availability</b> in all Dhams (which Dham and which devotee has each book, with mobile numbers).</span>
            </label>
          )}
          <SubmitButton>{r === "manager" ? "Add Sector Sevak" : r === "admin" ? "Add Chakra Sevak" : r === "contact" ? "Add Contact Collection Sevak" : r === "temple_store" ? "Add Temple Store Sevak" : r === "viewer" ? "Add Darshan Sevak" : "Add Devotee"}</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function ResetPasswordForm({ id }: { id: string }) {
  return (
    <ActionForm action={resetPassword} className="flex flex-wrap items-start gap-2">
      {(s) => (
        <>
          <input type="hidden" name="id" value={id} />
          <div>
            <input name="password" aria-label="New password" placeholder="New password (6+ characters)" className="field-input py-2 text-sm" autoComplete="off" />
            {s.fieldErrors?.password && <p className="text-xs text-red-700">{s.fieldErrors.password}</p>}
          </div>
          <SubmitButton variant="secondary" size="sm" noCancel>Reset Password</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

export function EditPersonForm({
  p,
  devotees = [],
  dhams,
  isAdmin,
}: {
  p: { id: string; name: string; phone: string | null; email: string; role: string; dhamId: number | null; accessUntil?: string | null; viewAs?: string | null; viewUserId?: string | null; isCoSevak?: boolean };
  dhams: { id: number; name: string }[];
  isAdmin: boolean;
  devotees?: DevoteeOpt[];
}) {
  const [r, setR] = useState(p.role);
  return (
    <ActionForm action={updatePerson} resetOnSuccess={false}>
      {(s) => (
        <>
          <input type="hidden" name="id" value={p.id} />
          <Field label="Full name" htmlFor={`n-${p.id}`} error={s.fieldErrors?.name}>
            <input id={`n-${p.id}`} name="name" defaultValue={p.name} className="field-input" />
          </Field>
          <Field label="Mobile number (for login)" htmlFor={`ph-${p.id}`} error={s.fieldErrors?.phone}>
            <MobileInput id={`ph-${p.id}`} name="phone" defaultValue={p.phone ?? ""} />
          </Field>
          <Field label="Email" htmlFor={`e-${p.id}`} optional error={s.fieldErrors?.email}>
            <EmailInput id={`e-${p.id}`} name="email" defaultValue={p.email.endsWith(".local") ? "" : p.email} />
          </Field>
          {!isAdmin && (p.role === "devotee" || (p.role === "manager" && p.isCoSevak)) && (
            <Field label="Works as" htmlFor={`t-${p.id}`} help="A Co-Sevak helps you run this Dham and gets the same screens as you. Only make someone you trust a Co-Sevak. The change is recorded.">
              <select id={`t-${p.id}`} name="team" defaultValue={p.role === "manager" ? "cosevak" : "devotee"} className="field-input" data-testid="team-select">
                <option value="devotee">Devotee</option>
                <option value="cosevak">Co-Sevak (helps run this Dham)</option>
              </select>
            </Field>
          )}
          {isAdmin && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Role" htmlFor={`r-${p.id}`} error={s.fieldErrors?.role} help={r === "temple_store" ? "Sees only the Temple Store and contact collection, for all Dhams. No Dham needed." + (p.role === "devotee" || p.role === "manager" ? " Their books, money and open transfers must be cleared first." : "") : (p.role === "devotee" || p.role === "manager") && r !== "devotee" && r !== "manager" ? "Their books, money and open transfers must be cleared first — this role can't hold books." : undefined}>
                <select id={`r-${p.id}`} name="role" value={r} onChange={(e) => setR(e.target.value)} className="field-input">
                  <option value="devotee">Devotee</option>
                  <option value="manager">Sector Sevak</option>
                  <option value="admin">Chakra Sevak</option>
                  <option value="contact">Contact Collection Sevak</option>
                  <option value="temple_store">Temple Store Sevak</option>
                  <option value="viewer">Darshan Sevak (view only)</option>
                </select>
              </Field>
              {r === "manager" && (
                <label className="flex items-center gap-2 self-end text-sm">
                  <input type="checkbox" name="coSevak" defaultChecked={!!p.isCoSevak} className="h-6 w-6 accent-brand-600" data-testid="edit-cosevak" />
                  <span><b>Co-Sevak</b> — extra Sector Sevak who helps run this Dham</span>
                </label>
              )}
              {r === "viewer" && (
                <div className="sm:col-span-2 grid gap-3 sm:grid-cols-2">
                  <ViewerFields prefix={`e${p.id}-`} dhams={dhams} devotees={devotees} viewAs={p.viewAs} dhamId={p.dhamId} viewUserId={p.viewUserId} errors={s.fieldErrors} />
                </div>
              )}
              {r === "viewer" && (
                <Field label="Access until" htmlFor={`au-${p.id}`} error={s.fieldErrors?.accessUntil}>
                  <input id={`au-${p.id}`} name="accessUntil" type="date" defaultValue={p.accessUntil ?? ""} className="field-input" />
                </Field>
              )}
              {r !== "admin" && r !== "viewer" && r !== "temple_store" && (
                <Field label="Dham" htmlFor={`d-${p.id}`} error={s.fieldErrors?.dhamId}>
                  <select id={`d-${p.id}`} name="dhamId" defaultValue={p.dhamId ?? ""} className="field-input">
                    <option value="">Choose…</option>
                    {dhams.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                  </select>
                </Field>
              )}
            </div>
          )}
          <SubmitButton size="sm">Save Changes</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}
