"use client";

import { Paged } from "@/components/paged";
import { num } from "@/lib/format";

export type DevoteeRow = { id: string; name: string; dham: string; phone: string | null; qty: number };

const tel = (p: string) => p.replace(/\D/g, "");
const wa = (p: string) => { const d = tel(p); return d.length === 10 ? `91${d}` : d; };

/**
 * Devotees holding one book, with Call / WhatsApp. Built here from a short list of names and numbers,
 * so a popular book (hundreds of devotees) doesn't send hundreds of finished rows to the phone.
 */
export function DevoteeList({ rows }: { rows: DevoteeRow[] }) {
  return (
    <Paged as="ul" className="divide-y divide-stone-100" testId="avail-devotees" pageSize={10} label="devotees">
      {rows.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
          <div>
            <p className="font-semibold text-ink-900">{d.name}</p>
            <p className="text-sm text-ink-500">
              {d.dham}{d.phone ? <> · <span className="tabular-nums">{d.phone}</span></> : " · no mobile saved"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-stone-100 px-2.5 py-1 font-display text-lg font-bold tabular-nums">{num(d.qty)}</span>
            {d.phone && (
              <>
                <a href={`tel:${tel(d.phone)}`} className="btn-secondary btn-sm" aria-label={`Call ${d.name}`}>📞 Call</a>
                <a href={`https://wa.me/${wa(d.phone)}`} target="_blank" rel="noopener noreferrer" className="btn-secondary btn-sm" aria-label={`WhatsApp ${d.name}`}>💬 WhatsApp</a>
              </>
            )}
          </div>
        </li>
      ))}
    </Paged>
  );
}
