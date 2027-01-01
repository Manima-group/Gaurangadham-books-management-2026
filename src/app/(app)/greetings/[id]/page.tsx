import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { autoPushIds } from "@/lib/greeting";
import { GREETING_READY } from "@/lib/greeting-presets";
import { PageHeader } from "@/components/ui";
import { GreetingEditor, type EditorValues } from "../editor";

/** /greetings/12 = change it · /greetings/new?ready=janmashtami = ready words · /greetings/new?copy=12 = use again */
export default async function GreetingEditPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ready?: string; copy?: string }> }) {
  const u = await requireUser("admin");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const isNew = id === "new";
  const from = Number(isNew ? sp.copy : id);
  const [g] = Number.isInteger(from) && from > 0 ? await db.select().from(schema.greeting).where(eq(schema.greeting.id, from)) : [];
  if (!g && (!isNew || sp.copy)) notFound();
  const auto = g && !isNew ? !!(await autoPushIds())?.has(g.id) : false;
  const ready = Object.hasOwn(GREETING_READY, sp.ready ?? "") ? GREETING_READY[sp.ready!] : GREETING_READY.blank;
  const initial: EditorValues = g
    ? {
        id: isNew ? undefined : g.id,
        name: g.name, photo: g.photo, title: g.title, titleTe: g.titleTe ?? "", titleHi: g.titleHi ?? "", message: g.message, verse: g.verse ?? "", showPrabhupada: g.showPrabhupada,
        fromDate: isNew ? "" : g.fromDate, toDate: isNew ? "" : g.toDate, isOn: isNew ? true : g.isOn, autoPush: auto, notified: !isNew && !!g.notifiedAt,
      }
    : { ...ready, fromDate: "", toDate: "", isOn: true, autoPush: false, notified: false };
  const title = isNew ? "New greeting" : g!.name;
  return (
    <>
      <PageHeader title={title} crumbs={[{ label: "Home", href: "/dashboard" }, { label: "Festival Greetings", href: "/greetings" }, { label: title }]}
        doHere="Choose a picture, write the words and pick the dates. Tap Preview to see it as your devotees will."
        next="Save. The greeting starts and stops by itself on its dates." />
      <GreetingEditor key={`${id}-${sp.ready ?? ""}-${sp.copy ?? ""}`} initial={initial} firstName={u.selfName.split(" ")[0]} canAuto={!!process.env.CRON_SECRET} />
    </>
  );
}
