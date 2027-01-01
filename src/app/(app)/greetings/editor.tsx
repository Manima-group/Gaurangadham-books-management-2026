"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveGreeting } from "@/app/actions/greeting";
import { ActionMessage, PendingProvider, SubmitButton, useFormAction } from "@/components/client";
import { GreetingDialog } from "@/components/greeting";
import { toast } from "@/components/toast";
import { Field } from "@/components/ui";
import { GREETING_PHOTOS, UPLOADED_PHOTO, photoPosition, type GreetingDraft } from "@/lib/greeting-presets";

export type EditorValues = GreetingDraft & { id?: number; fromDate: string; toDate: string; isOn: boolean; autoPush: boolean; notified: boolean };

/** Makes the photo small (about 300 KB) in the browser, so it uploads and opens fast on a phone. */
async function shrink(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = url; });
    const k = Math.min(1, 1000 / img.naturalWidth, 1500 / img.naturalHeight);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fffaf1"; // see-through pictures get the card's colour, not black
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.82, 0.7, 0.55]) {
      const d = c.toDataURL("image/jpeg", q);
      if (d.length < 600_000) return d;
    }
    return c.toDataURL("image/jpeg", 0.4);
  } finally {
    URL.revokeObjectURL(url);
  }
}

function Check({ name, label, hint, on, set, disabled }: { name: string; label: string; hint?: string; on: boolean; set: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className={`flex items-start gap-3 rounded-xl border border-stone-200 p-3 ${disabled ? "opacity-60" : ""}`}>
      <input type="checkbox" name={name} checked={on} disabled={disabled} onChange={(e) => set(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-brand-600" />
      <span><span className="block font-semibold">{label}</span>{hint && <span className="block text-sm text-ink-500">{hint}</span>}</span>
    </label>
  );
}

export function GreetingEditor({ initial, firstName, canAuto }: { initial: EditorValues; firstName: string; canAuto: boolean }) {
  const [v, setV] = useState(initial);
  const [upload, setUpload] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const { state, onSubmit, pending } = useFormAction(saveGreeting);
  const fe = state.fieldErrors ?? {};
  const set = <K extends keyof EditorValues>(k: K, x: EditorValues[K]) => setV((o) => ({ ...o, [k]: x }));
  useEffect(() => { if (state.status === "success") router.push("/greetings"); }, [state.at, state.status, router]);

  const text = (k: "name" | "title" | "titleTe" | "titleHi" | "verse", max: number, placeholder?: string) => (
    <input id={k} name={k} value={v[k]} onChange={(e) => set(k, e.target.value)} maxLength={max} placeholder={placeholder} className="field-input" />
  );
  const own = upload || (UPLOADED_PHOTO.test(v.photo) ? v.photo : "");
  const shown = upload || v.photo;
  const pick = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try { setUpload(await shrink(f)); } catch { toast({ tone: "error", title: "That file is not a picture.", detail: "Please choose a JPG, PNG or WebP photo." }); }
    setBusy(false);
  };
  const frame = (on: boolean) => `flex w-full flex-col items-center rounded-2xl border-2 p-1 text-center text-[13px] font-semibold leading-tight transition ${on ? "border-brand-500 bg-brand-50" : "border-transparent hover:border-stone-200"}`;

  return (
    <>
      <ActionMessage state={state} />
      <PendingProvider pending={pending}>
        <form onSubmit={onSubmit} noValidate className="max-w-3xl space-y-6" data-testid="greeting-form">
          {v.id && <input type="hidden" name="id" value={v.id} />}
          <input type="hidden" name="photo" value={v.photo} />
          <input type="hidden" name="upload" value={upload} />

          <section className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
            <h2 className="mb-3 text-lg font-bold">1. Picture</h2>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {GREETING_PHOTOS.map((p) => {
                const on = !upload && v.photo === p.src;
                return (
                  <button key={p.src} type="button" aria-pressed={on} onClick={() => { setUpload(""); setV((o) => ({ ...o, photo: p.src, showPrabhupada: !p.src.includes("prabhupada") })); }} className={frame(on)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.src} alt="" loading="lazy" className="mb-1 aspect-square w-full rounded-xl object-cover" style={{ objectPosition: p.pos }} />
                    {p.name}
                  </button>
                );
              })}
              <button type="button" aria-pressed={shown === own && !!own} onClick={() => file.current?.click()} className={frame(!!own && shown === own)} disabled={busy}>
                {own ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={own} alt="" className="mb-1 aspect-square w-full rounded-xl object-cover" style={{ objectPosition: photoPosition(own) }} />
                ) : (
                  <span className="mb-1 flex aspect-square w-full items-center justify-center rounded-xl border-2 border-dashed border-brand-400 bg-brand-50 text-3xl text-brand-700" aria-hidden>+</span>
                )}
                {busy ? "Getting ready…" : own ? "Change my picture" : "Upload my own"}
              </button>
              <input ref={file} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label="Upload my own picture" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
            </div>
            <p className="mb-3 mt-2 text-sm text-ink-500">Tall photos look best. Garlands and petals are added for you.</p>
            <Check name="showPrabhupada" label="Show Srila Prabhupada’s photo in a flower ring" on={v.showPrabhupada} set={(x) => set("showPrabhupada", x)} />
          </section>

          <section className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
            <h2 className="mb-3 text-lg font-bold">2. Words</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Festival name" htmlFor="name" help="Only you see this" error={fe.name}>{text("name", 40, "e.g. Ratha Yatra")}</Field>
              <Field label="Greeting" htmlFor="title" error={fe.title}>{text("title", 40, "e.g. Happy Ratha Yatra")}</Field>
              <Field label="Greeting in Telugu" htmlFor="titleTe" optional error={fe.titleTe}>{text("titleTe", 50)}</Field>
              <Field label="Greeting in Hindi" htmlFor="titleHi" optional error={fe.titleHi}>{text("titleHi", 50)}</Field>
            </div>
            <div className="mt-4 grid gap-4">
              <Field label="Message" htmlFor="message" help={`${v.message.length} of 180 letters`} error={fe.message}>
                <textarea id="message" name="message" value={v.message} onChange={(e) => set("message", e.target.value)} maxLength={180} rows={3} className="field-input" />
              </Field>
              <Field label="Verse or mantra" htmlFor="verse" optional error={fe.verse}>{text("verse", 120)}</Field>
            </div>
          </section>

          <section className="rounded-2xl border border-stone-200 bg-white p-4 sm:p-5">
            <h2 className="mb-3 text-lg font-bold">3. Dates</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="From" htmlFor="fromDate" error={fe.fromDate}><input id="fromDate" name="fromDate" type="date" value={v.fromDate} onChange={(e) => setV((o) => ({ ...o, fromDate: e.target.value, toDate: o.toDate && o.toDate >= e.target.value ? o.toDate : e.target.value }))} className="field-input" /></Field>
              <Field label="Until" htmlFor="toDate" error={fe.toDate}><input id="toDate" name="toDate" type="date" min={v.fromDate || undefined} value={v.toDate} onChange={(e) => set("toDate", e.target.value)} className="field-input" /></Field>
            </div>
            <p className="mb-3 mt-2 text-sm text-ink-500">It starts and stops by itself. Each person sees it once.</p>
            <div className="grid gap-2">
              <Check name="isOn" label="Greeting is ON" on={v.isOn} set={(x) => set("isOn", x)} />
              <Check name="autoPush" label="Send the phone notification by itself" hint={v.notified ? "Already sent for this greeting." : canAuto ? "Goes to everyone once, around 7 in the morning on the first day." : "Not set up yet: add CRON_SECRET in Vercel. You can still send it yourself with one tap on the day."} on={v.autoPush && !v.notified && canAuto} disabled={v.notified || !canAuto} set={(x) => set("autoPush", x)} />
            </div>
          </section>

          <div className="flex flex-wrap gap-2">
            <SubmitButton pending="Saving…" noCancel>Save greeting</SubmitButton>
            <button type="button" className="btn-secondary" onClick={() => setPreview(true)}>👁 Preview</button>
            <button type="button" className="btn-secondary" onClick={() => router.push("/greetings")}>Cancel</button>
          </div>
        </form>
      </PendingProvider>
      {preview && (
        <GreetingDialog firstName={firstName} onClose={() => setPreview(false)}
          g={{ id: 0, photo: shown, title: v.title || "Your greeting", titleTe: v.titleTe || null, titleHi: v.titleHi || null, message: v.message || "Your message", verse: v.verse || null, showPrabhupada: v.showPrabhupada }} />
      )}
    </>
  );
}
