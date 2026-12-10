"use client";

import { useCallback, useEffect, useState } from "react";
import { removePushSubscription, savePushSubscription, sendTestPush } from "@/app/actions/push";
import { toast } from "./toast";

/**
 * Phone pop-up notifications (Web Push), browser side.
 * Pop-ups are an extra on top of the bell: if anything here fails, the app carries on as before.
 */

type Status = "loading" | "hidden" | "ios-install" | "unsupported" | "denied" | "off" | "on";

const DISMISS_KEY = "gb-push-card-dismissed";

function keyBytes(base64: string) {
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array) {
  if (!a) return true; // browser doesn't tell: assume it matches
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

function isInstalled() {
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

function supported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

function deviceLabel() {
  const ua = navigator.userAgent;
  const os = isIOS() ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac/.test(ua) ? "Mac" : "Other";
  const br = /EdgA?\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox|FxiOS/.test(ua) ? "Firefox" : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : "Browser";
  return `${os} · ${br}${isInstalled() ? " · installed app" : ""}`;
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration("/")) ?? (await navigator.serviceWorker.register("/sw.js"));
}

async function subscribe(publicKey: string) {
  const reg = await registration();
  const key = keyBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) {
    await sub.unsubscribe().catch(() => {});
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  return sub;
}

async function readStatus(publicKey: string | null): Promise<Status> {
  if (!publicKey) return "hidden";
  if (!supported()) return isIOS() && !isInstalled() ? "ios-install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

/**
 * Mounted once in the app layout: keeps this phone linked to whoever is logged in.
 * Only acts when the person already allowed pop-ups on this phone; never asks for permission.
 */
export function PushSync({ publicKey, userId }: { publicKey: string | null; userId: string }) {
  useEffect(() => {
    if (!publicKey || !supported() || Notification.permission !== "granted") return;
    let flag = "";
    try {
      flag = sessionStorage.getItem("gb-push-synced") ?? "";
    } catch {}
    if (flag === userId) return;
    subscribe(publicKey)
      .then((sub) => savePushSubscription(sub.toJSON(), deviceLabel()))
      .then((r) => {
        if (r.ok) sessionStorage.setItem("gb-push-synced", userId);
      })
      .catch(() => {});
  }, [publicKey, userId]);
  return null;
}

/** On the login screen: stop pop-ups for the person who logged out (the next person turns them on for themselves). */
export async function forgetPushOnThisPhone() {
  try {
    sessionStorage.removeItem("gb-push-synced");
    if (!supported()) return;
    const reg = await navigator.serviceWorker.getRegistration("/");
    const sub = await reg?.pushManager.getSubscription();
    await sub?.unsubscribe();
  } catch {}
}

const ICON = (
  <svg aria-hidden width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </svg>
);

/**
 * "Get alerts on this phone".
 * variant "dashboard": a small card that shows only while pop-ups can be turned on (or need Add to Home Screen), and can be dismissed.
 * variant "full": always shows the current state with Turn on / Turn off / Send a test (Notifications page).
 */
export function PushCard({ publicKey, variant }: { publicKey: string | null; variant: "dashboard" | "full" }) {
  const [status, setStatus] = useState<Status>("loading");
  const [busy, setBusy] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  const refresh = useCallback(() => {
    readStatus(publicKey)
      .then(setStatus)
      .catch(() => setStatus("unsupported"));
  }, [publicKey]);

  useEffect(() => {
    try {
      setDismissed(localStorage.getItem(DISMISS_KEY) === "1");
    } catch {}
    refresh();
  }, [refresh]);

  const turnOn = async () => {
    if (!publicKey || busy) return;
    setBusy(true);
    try {
      // Ask first, straight from the tap (iPhone allows the question only from a tap).
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setStatus(perm === "denied" ? "denied" : "off");
        if (perm === "denied") toast({ tone: "warn", title: "Pop-ups are blocked on this phone", detail: "You can still see everything on the bell." });
        return;
      }
      const sub = await subscribe(publicKey);
      const r = await savePushSubscription(sub.toJSON(), deviceLabel());
      if (!r.ok) {
        await sub.unsubscribe().catch(() => {});
        toast({ tone: "error", title: "Pop-ups could not be turned on", detail: r.message });
        return refresh();
      }
      try {
        sessionStorage.setItem("gb-push-synced", "");
      } catch {}
      setStatus("on");
      toast({ tone: "success", title: "Pop-ups are on for this phone ✓", detail: "Use “Send a test” on the Notifications page to check." });
    } catch {
      toast({ tone: "error", title: "Pop-ups could not be turned on", detail: "Please try again. The bell keeps working as before." });
      refresh();
    } finally {
      setBusy(false);
    }
  };

  const turnOff = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription(sub.endpoint);
        await sub.unsubscribe().catch(() => {});
      }
      setStatus("off");
      toast({ tone: "info", title: "Pop-ups are off for this phone", detail: "You'll still see everything on the bell." });
    } catch {
      toast({ tone: "error", title: "Could not turn pop-ups off", detail: "Please try again." });
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const r = await sendTestPush();
      if (r.ok) toast({ tone: "success", title: "Test sent", detail: "A pop-up should appear on this phone in a few seconds." });
      else toast({ tone: "warn", title: "Test not delivered", detail: r.message });
    } catch {
      toast({ tone: "error", title: "Test could not be sent", detail: "Please try again." });
    } finally {
      setBusy(false);
    }
  };

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
    setDismissed(true);
  };

  if (status === "loading" || status === "hidden") return null;
  if (variant === "dashboard" && (dismissed || !(status === "off" || status === "ios-install"))) return null;

  const box = "rounded-2xl bg-white p-4 shadow-sm ring-1 ring-stone-200 sm:p-5";
  const head = (title: string) => (
    <div className="flex items-start gap-3">
      <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-navy-900 text-white">{ICON}</span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink-900">{title}</p>
        {body}
      </div>
    </div>
  );
  let body: React.ReactNode = null;
  let actions: React.ReactNode = null;
  let title = "";

  switch (status) {
    case "off":
      title = "Get alerts on this phone";
      body = <p className="mt-1 text-sm text-ink-600">See a pop-up, like WhatsApp, as soon as something needs you, even when the app is closed. You can turn it off any time.</p>;
      actions = (
        <button type="button" onClick={turnOn} disabled={busy} className="btn-primary btn-sm">
          {busy ? "Turning on…" : "Turn on notifications"}
        </button>
      );
      break;
    case "on":
      title = "Pop-ups are on for this phone ✓";
      body = <p className="mt-1 text-sm text-ink-600">New notifications also pop up on this phone. Each phone you use is turned on separately.</p>;
      actions = (
        <>
          <button type="button" onClick={test} disabled={busy} className="btn-secondary btn-sm">
            Send a test
          </button>
          <button type="button" onClick={turnOff} disabled={busy} className="btn-secondary btn-sm">
            Turn off
          </button>
        </>
      );
      break;
    case "denied":
      title = "Pop-ups are blocked on this phone";
      body = (
        <p className="mt-1 text-sm text-ink-600">
          This phone said “Don’t allow” earlier. To turn them on, open your phone’s <b>Settings</b>, then <b>Apps</b> (or <b>Notifications</b>), find <b>Grantha Seva</b> or your browser, and allow notifications. Then come back here. The bell keeps working either way.
        </p>
      );
      break;
    case "ios-install":
      title = "Get alerts on this iPhone";
      body = (
        <p className="mt-1 text-sm text-ink-600">
          First add the app to your Home Screen: in Safari tap <b>Share</b>, then <b>Add to Home Screen</b>. Open the app from its new icon, and turn on notifications there. Needs iOS 16.4 or newer.
        </p>
      );
      break;
    case "unsupported":
      title = "Pop-ups aren’t available in this browser";
      body = <p className="mt-1 text-sm text-ink-600">Open the app in Chrome (Android) or from the Home Screen icon (iPhone) to get pop-ups. You’ll still see everything on the bell.</p>;
      break;
  }

  return (
    <section className={box} aria-label="Phone notifications">
      {head(title)}
      {(actions || variant === "dashboard") && (
        <div className="mt-3 flex flex-wrap items-center gap-2 sm:pl-[52px]">
          {actions}
          {variant === "dashboard" && (
            <button type="button" onClick={dismiss} className="btn-secondary btn-sm">
              Not now
            </button>
          )}
        </div>
      )}
    </section>
  );
}
