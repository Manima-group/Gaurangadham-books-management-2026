"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { clearNotifications, deleteNotification, openNotification } from "@/app/actions/setup";
import { PendingProvider, SubmitButton, useFormAction } from "@/components/client";

export function NotifDelete({ id }: { id: number }) {
  const { onSubmit, pending } = useFormAction(deleteNotification);
  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="id" value={id} />
      <button aria-label="Delete notification" disabled={pending} className="flex h-10 w-10 items-center justify-center rounded-xl text-ink-400 hover:bg-red-50 hover:text-red-600 disabled:opacity-40">
        ✕
      </button>
    </form>
  );
}

export function ClearAll() {
  const { onSubmit, pending } = useFormAction(clearNotifications);
  return (
    <PendingProvider pending={pending}>
      <form onSubmit={onSubmit}>
        <SubmitButton variant="secondary" size="sm" pending="Clearing…" className="w-full">🗑 Clear all</SubmitButton>
      </form>
    </PendingProvider>
  );
}

/**
 * One notification. Opening it marks it read (dot goes grey, the bell count drops) and goes to its page.
 * Without a page, a tap on an unread one just marks it read.
 */
export function NotifOpen({ id, link, isRead, title, body, when }: { id: number; link: string | null; isRead: boolean; title: string; body: string | null; when: string }) {
  const router = useRouter();
  const [read, setRead] = useState(isRead);
  const [busy, startTransition] = useTransition();
  useEffect(() => setRead(isRead), [isRead]);

  const markRead = () => {
    if (busy) return;
    setRead(true);
    startTransition(async () => {
      try {
        await openNotification(id);
      } finally {
        router.refresh();
      }
    });
  };

  const inner = (
    <div className={`flex gap-3 rounded-lg px-2 py-3 ${read ? "" : "bg-brand-50/60 font-semibold"}`}>
      <span className={`mt-2 h-2.5 w-2.5 shrink-0 rounded-full ${read ? "bg-stone-200" : "bg-red-500"}`} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className={read ? "text-ink-700" : "text-ink-900"}>{title}</p>
        {body && <p className="text-sm font-normal text-ink-500">{body}</p>}
        <p className="text-xs font-normal text-ink-500">
          {when}
          {!read && <span className="ml-2 rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-red-700">New</span>}
        </p>
      </div>
      {link && <span className="self-center text-ink-500" aria-hidden>›</span>}
    </div>
  );

  // A plain link through /n/<id>: the server marks it read, then opens its page (same as tapping a phone pop-up).
  // Works even before the page has fully started, and the bell count is fresh on arrival.
  if (link)
    return (
      <a href={`/n/${id}`} onClick={() => setRead(true)} aria-label={`${read ? "" : "Unread: "}${title}`} className="block rounded-lg transition hover:bg-brand-50/40 active:bg-brand-50">
        {inner}
      </a>
    );
  if (read) return inner;
  return (
    <button type="button" onClick={markRead} aria-label={`Unread: ${title}. Tap to mark as read`} className="block w-full rounded-lg text-left transition hover:bg-brand-50/40 active:bg-brand-50">
      {inner}
    </button>
  );
}
