import { redirect } from "next/navigation";
import { requireApproved } from "@/lib/session";
import { templeSettings } from "@/lib/temple";
import { COLUMNS } from "@/lib/temple-import";
import { Card, PageHeader } from "@/components/ui";
import { TempleImport } from "./import-form";

/** Temple Store Sevak: import past sends to Dhams from Excel (they can also be typed one by one on Send to Dhams). */
export default async function TempleImportPage() {
  const u = await requireApproved("admin", "manager", "devotee", "temple_store");
  if (!u.isTempleStore) redirect("/dashboard?denied=1");
  const s = await templeSettings();
  return (
    <>
      <PageHeader title="Import past sends" crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Temple Store", href: "/temple" }, { label: "Import past sends" }]}
        doHere="Add books the Temple Store gave to Dhams before the app was used, from an Excel file. Each send waits for the Dham's Sector Sevak to accept it."
        next="Books a Sector Sevak typed in earlier are matched to these sends, so nothing is counted twice. Check the result on Tally with Dhams." />
      {!s.on || u.readOnly ? (
        <Card><p className="text-sm text-ink-700">{u.readOnly ? "View only: importing is not available." : "Temple sale is turned off. The Chakra Sevak turns it on on the Temple sale page."}</p></Card>
      ) : (
        <Card><TempleImport columns={COLUMNS.map((c) => ({ header: c.header, required: c.required, help: c.help }))} /></Card>
      )}
    </>
  );
}
