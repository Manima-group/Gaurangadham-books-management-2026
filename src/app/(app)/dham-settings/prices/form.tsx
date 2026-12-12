"use client";

import { useState } from "react";
import { saveDhamPrices } from "@/app/actions/dham-settings";
import { ActionForm, SubmitButton } from "@/components/client";
import { Card } from "@/components/ui";
import { inr } from "@/lib/format";

type Row = { id: number; title: string; language: string; sku: string; price: number; dham: number | null };

const toPaise = (v: string) => {
  const n = Number(v.replace(/[₹,\s]/g, ""));
  return v.trim() && Number.isFinite(n) ? Math.round(n * 100) : null;
};

export function DhamPricesForm({ dhamId, books }: { dhamId: number; books: Row[] }) {
  const [vals, setVals] = useState<Record<number, string>>(() => Object.fromEntries(books.map((b) => [b.id, b.dham != null ? String(b.dham / 100) : ""])));
  const changed = books.filter((b) => { const p = toPaise(vals[b.id] ?? ""); return p != null && p > b.price; }).length;
  return (
    <Card title={`Prices · ${changed} ${changed === 1 ? "book has" : "books have"} a Dham price`}>
      <ActionForm action={saveDhamPrices} resetOnSuccess={false}>
        {(s) => (
          <>
            <input type="hidden" name="dhamId" value={dhamId} />
            <div className="hidden lg:block">
              <table className="data-table">
                <thead><tr><th>Book</th><th className="text-right">Official price</th><th>Our Dham price</th><th>Extra per copy</th></tr></thead>
                <tbody>
                  {books.map((b) => <DeskRow key={b.id} b={b} v={vals[b.id] ?? ""} set={(v) => setVals((x) => ({ ...x, [b.id]: v }))} err={s.fieldErrors?.[`price_${b.id}`]} />)}
                </tbody>
              </table>
            </div>
            <ul className="space-y-2 lg:hidden">
              {books.map((b) => <PhoneRow key={b.id} b={b} v={vals[b.id] ?? ""} set={(v) => setVals((x) => ({ ...x, [b.id]: v }))} err={s.fieldErrors?.[`price_${b.id}`]} />)}
            </ul>
            <div className="sticky bottom-20 z-10 flex flex-wrap items-center gap-3 rounded-2xl bg-white/95 py-2 backdrop-blur lg:static lg:bottom-auto lg:bg-transparent lg:py-0">
              <SubmitButton pending="Saving…">Save Dham prices</SubmitButton>
              <p className="text-xs text-ink-500">Empty = official price. A Dham price can’t be lower than the official price.</p>
            </div>
          </>
        )}
      </ActionForm>
    </Card>
  );
}

function Extra({ b, v }: { b: Row; v: string }) {
  const p = toPaise(v);
  if (p == null || p === b.price) return <span className="text-ink-400">Same as official</span>;
  if (p < b.price) return <span className="font-semibold text-red-700">Lower than official</span>;
  return <span className="font-semibold text-emerald-700 tabular-nums">+{inr(p - b.price)}</span>;
}

function PriceInput({ b, v, set, err, className = "" }: { b: Row; v: string; set: (v: string) => void; err?: string; className?: string }) {
  const p = toPaise(v);
  const on = p != null && p > b.price;
  const bad = !!err || (p != null && p < b.price);
  return (
    <div className={`flex items-center gap-1 ${className}`}>
      <span className="text-ink-500">₹</span>
      <input
        name={`price_${b.id}`}
        inputMode="decimal"
        value={v}
        onChange={(e) => set(e.target.value)}
        placeholder={String(b.price / 100)}
        aria-label={`Dham price for ${b.title} (${b.language})`}
        aria-invalid={bad}
        className={`h-11 w-28 rounded-xl border px-2 text-right font-semibold tabular-nums focus:outline-none focus:ring-4 ${bad ? "border-red-400 bg-red-50 focus:ring-red-100" : on ? "border-emerald-400 bg-emerald-50 focus:ring-emerald-100" : "border-stone-300 bg-white focus:border-brand-500 focus:ring-brand-100"}`}
        data-testid={`dham-price-${b.sku}`}
      />
    </div>
  );
}

function DeskRow({ b, v, set, err }: { b: Row; v: string; set: (v: string) => void; err?: string }) {
  return (
    <tr>
      <td className="font-medium">{b.title} <span className="text-ink-500">({b.language} · {b.sku})</span>{err && <span className="block text-xs text-red-700">{err}</span>}</td>
      <td className="text-right tabular-nums">{inr(b.price)} <span title="Set by the Chakra Sevak">🔒</span></td>
      <td><PriceInput b={b} v={v} set={set} err={err} /></td>
      <td><Extra b={b} v={v} /></td>
    </tr>
  );
}

function PhoneRow({ b, v, set, err }: { b: Row; v: string; set: (v: string) => void; err?: string }) {
  const p = toPaise(v);
  return (
    <li className={`rounded-xl border p-3 ${p != null && p > b.price ? "border-emerald-300 bg-emerald-50/40" : "border-stone-200"}`}>
      <p className="font-semibold leading-snug text-ink-900">{b.title} <span className="text-xs font-medium text-ink-500">({b.language})</span></p>
      {err && <p className="text-xs text-red-700">{err}</p>}
      <div className="mt-2 flex flex-wrap items-end justify-between gap-2 text-sm">
        <div><p className="text-[11px] text-ink-500">Official 🔒</p><p className="font-bold tabular-nums">{inr(b.price)}</p></div>
        <div><p className="text-[11px] text-ink-500">Our Dham price</p><PriceInput b={b} v={v} set={set} err={err} /></div>
        <div className="text-right"><p className="text-[11px] text-ink-500">Extra / copy</p><Extra b={b} v={v} /></div>
      </div>
    </li>
  );
}
