"use client";

/**
 * Grantha Sahayak — the in-app help chat. No AI: every answer is written in advance (src/lib/help/topics.ts),
 * typed words are matched by key words (src/lib/help/match.ts), and live numbers come from /api/help,
 * which only ever uses the signed-in person's own id and Dham.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { buildIndex, decide, guard, match, smallTalk, type SmallTalk } from "@/lib/help/match";
import type { HelpContact, HelpFlow, HelpPerson, HelpTopic, LiveAnswer } from "@/lib/help/types";

type Entry = { id: number; from: "bot" | "me" | "ui"; node: ReactNode; say?: string };

const LEVELS: { k: HelpTopic["lv"] | "contact"; label: string; icon: string }[] = [
  { k: "basic", label: "How to do things", icon: "M4 5h7a3 3 0 0 1 3 3v11a2 2 0 0 0-2-2H4zM20 5h-5a3 3 0 0 0-3 3" },
  { k: "numbers", label: "My numbers", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { k: "fix", label: "Fix a problem", icon: "M14 7l3-3 3 3-3 3M17 4v6a7 7 0 0 1-7 7H4" },
  { k: "download", label: "Download PDF / Excel", icon: "M12 4v11M7 10l5 5 5-5M5 20h14" },
  { k: "advanced", label: "More advanced", icon: "M12 3l2.6 5.6L20 9.3l-4 4 1 5.7-5-2.8-5 2.8 1-5.7-4-4 5.4-.7z" },
  { k: "words", label: "What does it mean?", icon: "M12 8h.01M11 12h1v5h1M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z" },
  { k: "contact", label: "Contact for help", icon: "M4 5h16v11H8l-4 4z" },
];
/** Short friendly replies to chat-type messages. Nothing is saved as "not understood" and no "Did this help?". */
const TALK_REPLY: Record<SmallTalk, (name: string) => string> = {
  greet: (n) => `Hare Krishna, ${n}! 🙏 How can I help you today? Type 2 or 3 words, or pick a topic below.`,
  howareyou: () => "I'm doing well, thank you for asking! 🙏 Always ready to help with your book seva. What can I do for you?",
  who: () => "I'm Grantha Sahayak, the help guide inside this app, made by Manima AI-Tech Solutions. I'm not a person and not an AI: I answer from a fixed list of app topics, and I only show data your role can already see. Pick a topic below or type 2 or 3 words.",
  thanks: () => "Happy to help. Hare Krishna! 🙏 Ask me anytime.",
  ok: () => "Okay! 🙂 If you need anything else, type 2 or 3 words or pick a topic from the home button above.",
  bye: () => "Hare Krishna! 🙏 I'm here whenever you need me.",
  no: () => "No problem. I'm here whenever you need me.",
  upset: () => "Sorry, I didn't get that right. 🙏 Try 2 or 3 simple words like \"enter sales\" or \"my money\", pick a topic, or talk to the Manima team.",
};
/** The line the help says before each list, so the person knows what the buttons below are. */
const INTRO: Record<(typeof LEVELS)[number]["k"], (n: number) => string> = {
  basic: (n) => `Here are ${n} everyday tasks. Tap one and I'll show you the steps and the page to open.`,
  numbers: (n) => `Tap one to see ${n === 1 ? "this number" : "the number"} live from the app. Only data you are allowed to see.`,
  fix: () => "Something went wrong? Pick what happened and I'll guide you step by step.",
  download: () => "Tap one to get it as a PDF or an Excel file. It has only data you can already see.",
  advanced: () => "These are less common tasks. Tap one for the steps.",
  words: () => "Not sure what a word in the app means? Tap one.",
  contact: () => "Here is who can help you:",
};
const TAG: Partial<Record<HelpTopic["lv"], string>> = { basic: "Basic", numbers: "Live", fix: "Guide", advanced: "Advanced", words: "Meaning", download: "PDF / Excel" };

/* ---------- drawings (inline, tiny) ---------- */
function Defs() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden>
      <defs>
        <linearGradient id="hg-gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f8d98a" /><stop offset="1" stopColor="#e09a1f" /></linearGradient>
        <linearGradient id="hg-saf" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffb070" /><stop offset="1" stopColor="#f26b1d" /></linearGradient>
        <linearGradient id="hg-pink" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#ffc2d2" /><stop offset="1" stopColor="#e46a8c" /></linearGradient>
        <radialGradient id="hg-halo"><stop offset="0" stopColor="#ffd77a" stopOpacity=".9" /><stop offset="1" stopColor="#ffd77a" stopOpacity="0" /></radialGradient>
      </defs>
    </svg>
  );
}
const Petals = ({ cls = "" }: { cls?: string }) => (
  <>
    <g className={`pt p3 ${cls}`}><path d="M32 46C20 48 10 42 6 34c10-2 20 4 26 12z" fill="url(#hg-gold)" /><path d="M32 46c12 2 22-4 26-12-10-2-20 4-26 12z" fill="url(#hg-gold)" /></g>
    <g className={`pt p2 ${cls}`}><path d="M32 46c-10-4-16-14-16-24 8 4 14 12 16 24z" fill="url(#hg-pink)" /><path d="M32 46c10-4 16-14 16-24-8 4-14 12-16 24z" fill="url(#hg-pink)" /></g>
    <path className={`pt ${cls}`} d="M32 12c6 10 6 24 0 34-6-10-6-24 0-34z" fill="url(#hg-saf)" />
  </>
);
/** The helper's face: a lotus over an open book, on a night-blue circle with a golden glow. */
export function HelpAvatar({ size = 40 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden className="shrink-0">
      <circle cx="32" cy="32" r="31" fill="#0d1b40" />
      <circle cx="32" cy="27" r="20" fill="url(#hg-halo)" />
      <g transform="translate(14 6) scale(.56)"><Petals /></g>
      <path d="M13 41q9.5-4 19 0 9.5-4 19 0v9q-9.5-4-19 0-9.5-4-19 0z" fill="#fff8ea" />
      <path d="M32 41v9" stroke="#e09a1f" strokeWidth="1.4" />
    </svg>
  );
}
/** Loader: a lotus that slowly blooms (used while live numbers load). */
const Lotus = ({ size = 34 }: { size?: number }) => (
  <svg viewBox="0 0 64 64" width={size} height={size} className="help-lotus shrink-0" aria-hidden>
    <Petals />
    <path d="M14 52q18 6 36 0" stroke="#7fb8c9" strokeWidth="2" fill="none" opacity=".6" />
  </svg>
);
const Icon = ({ d, className = "h-5 w-5" }: { d: string; className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden><path d={d} /></svg>
);
const SPEAKER = "M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12";

/** **bold** in our own fixed answer text. */
function Rich({ text }: { text: string }) {
  return <>{text.split("**").map((p, i) => (i % 2 ? <b key={i}>{p}</b> : <Fragment key={i}>{p}</Fragment>))}</>;
}
const plain = (s: string) => s.replace(/\*\*/g, "");

/* ---------- speech: the phone's own voice features (free, no AI service) ---------- */
type Rec = { lang: string; interimResults: boolean; continuous: boolean; start(): void; stop(): void; onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null };
function recognizer(): Rec | null {
  if (typeof window === "undefined") return null;
  const W = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
  const C = W.SpeechRecognition ?? W.webkitSpeechRecognition;
  return C ? new C() : null;
}
/**
 * Read aloud, one sentence at a time. Some Android voices stop at the first full stop when given a long text
 * (and Chrome can lose the queue right after cancel), so each sentence is its own utterance, started when the
 * previous one ends. Utterances are kept in a list so the browser can't drop them before they finish.
 */
let speakRun = 0;
const speaking: SpeechSynthesisUtterance[] = [];
function speak(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    const run = ++speakRun;
    window.speechSynthesis.cancel();
    speaking.length = 0;
    const parts = text
      .replace(/₹\s?/g, "rupees ")
      .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, "")
      .split(/(?<=[.!?।])\s+|\n+/)
      .map((x) => x.trim())
      .filter((x) => /[\p{L}\p{N}]/u.test(x));
    const vs = window.speechSynthesis.getVoices();
    const voice = vs.find((x) => x.lang === "en-IN") ?? vs.find((x) => x.lang.startsWith("en"));
    const next = (i: number) => {
      if (run !== speakRun || i >= parts.length) return;
      const u = new SpeechSynthesisUtterance(parts[i]);
      u.lang = "en-IN";
      if (voice) u.voice = voice;
      u.rate = 0.95;
      u.onend = () => next(i + 1);
      u.onerror = (e) => { if (e.error !== "interrupted" && e.error !== "canceled") next(i + 1); };
      speaking.push(u);
      window.speechSynthesis.speak(u);
    };
    // A short pause after cancel(): speaking at once can be swallowed on Android Chrome.
    setTimeout(() => next(0), 60);
  } catch {
    /* not available */
  }
}

function log(kind: string, topic?: string, words?: string) {
  try {
    void fetch("/api/help", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ log: { kind, topic, words } }) });
  } catch {
    /* offline */
  }
}
const waLink = (digits: string, text: string) => `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
const telDigits = (p: string) => { const d = p.replace(/\D/g, ""); return d.length === 10 ? `91${d}` : d; };

/* ------------------------------------------------------------------ */
export function HelpChat({ topics, person, contacts }: { topics: HelpTopic[]; person: HelpPerson; contacts: HelpContact[] }) {
  const pathname = usePathname() ?? "/";
  const index = useMemo(() => buildIndex(topics), [topics]);
  const byId = useMemo(() => new Map(topics.map((t) => [t.id, t])), [topics]);
  const roles = useMemo(() => {
    const r: string[] = [];
    if (topics.some((t) => ["books-live", "sales-enter", "ask"].includes(t.id))) r.push("dev");
    if (topics.some((t) => t.id === "approve")) r.push("sec");
    if (topics.some((t) => t.id === "receive-into")) r.push("cen");
    if (topics.some((t) => t.id === "norep-live")) r.push("chk");
    if (topics.some((t) => t.id === "contacts-live")) r.push("con");
    return r;
  }, [topics]);

  const [open, setOpen] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [q, setQ] = useState("");
  const [sugg, setSugg] = useState<HelpTopic[]>([]);
  const [hl, setHl] = useState(-1);
  const [voiceOn, setVoiceOn] = useState(false);
  const [listening, setListening] = useState(false);
  const [canListen, setCanListen] = useState(false);
  const [bubble, setBubble] = useState(false);
  const [fresh, setFresh] = useState(false);
  /** While the page scrolls down, the button shrinks to just the lotus so it covers less; it grows back on scroll up or at the end. */
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    let idle: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      const y = window.scrollY;
      const atEnd = window.innerHeight + y >= document.documentElement.scrollHeight - 8;
      if (y > last + 4 && !atEnd) { setCompact(true); setBubble(false); }
      else if (y < last - 4 || y < 40) setCompact(false);
      last = y;
      clearTimeout(idle);
      idle = setTimeout(() => setCompact(false), 1800);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => { window.removeEventListener("scroll", onScroll); clearTimeout(idle); };
  }, []);
  const idRef = useRef(0);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<Rec | null>(null);
  const voiceRef = useRef(false);
  voiceRef.current = voiceOn;

  /* attention: a welcome bubble (first 3 visits until the chat is opened once), and a "new" bloom */
  useEffect(() => {
    setCanListen(!!recognizer());
    let seen = 0, used = false;
    try { seen = Number(localStorage.getItem("gb-help-seen") ?? 0); used = localStorage.getItem("gb-help-used") === "1"; } catch { /* private mode */ }
    if (used) return;
    setFresh(true);
    if (seen >= 3) return;
    const t = setTimeout(() => {
      setBubble(true);
      try { localStorage.setItem("gb-help-seen", String(seen + 1)); } catch { /* */ }
    }, 2500);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!bubble) return;
    const t = setTimeout(() => setBubble(false), 12000);
    return () => clearTimeout(t);
  }, [bubble]);

  const push = useCallback((from: Entry["from"], node: ReactNode, say?: string) => {
    const id = ++idRef.current;
    setEntries((e) => [...e, { id, from, node, say }]);
    if (from === "bot" && say && voiceRef.current) speak(say);
    return id;
  }, []);
  const drop = (id: number) => setEntries((e) => e.filter((x) => x.id !== id));

  /* ---------- building blocks ---------- */
  const Chips = ({ items }: { items: { label: ReactNode; onClick?: () => void; href?: string; tone?: "go" | "wa" | "cat"; download?: boolean; external?: boolean }[] }) => (
    <div className="flex flex-wrap gap-1.5 pl-10">
      {items.map((c, i) => {
        const cls = `inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 py-1.5 text-left text-sm font-semibold transition active:scale-95 ${
          c.tone === "go" ? "border-brand-600 bg-brand-600 text-white hover:bg-brand-700" : c.tone === "wa" ? "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100" : c.tone === "cat" ? "border-stone-200 bg-white text-ink-800 hover:border-stone-300 hover:bg-stone-50" : "border-brand-200 bg-white text-brand-700 hover:bg-brand-50"
        }`;
        if (c.href) return c.external || c.download
          ? <a key={i} href={c.href} className={cls} {...(c.external ? { target: "_blank", rel: "noopener noreferrer" } : {})} {...(c.download ? { download: "" } : {})} onClick={c.onClick}>{c.label}</a>
          : <Link key={i} href={c.href} className={cls} onClick={() => { c.onClick?.(); setOpen(false); }}>{c.label}</Link>;
        return <button key={i} type="button" className={cls} onClick={c.onClick}>{c.label}</button>;
      })}
    </div>
  );
  const TopicList = ({ list, tags = true }: { list: HelpTopic[]; tags?: boolean }) => (
    <div className="flex flex-col gap-1.5 pl-10">
      {list.map((t) => (
        <button key={t.id} type="button" onClick={() => { push("me", t.t); answer(t); }} className="flex min-h-11 items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-left text-sm text-ink-900 transition hover:border-brand-200 hover:bg-brand-50/50 active:scale-[0.99]">
          <span className="min-w-0 flex-1">{t.t}</span>
          {tags && TAG[t.lv] && <span className="shrink-0 rounded-full bg-stone-100 px-2 py-0.5 text-[11px] font-medium text-ink-500">{TAG[t.lv]}</span>}
        </button>
      ))}
    </div>
  );
  const helped = (topicId?: string) => {
    let done = false;
    const id = push("ui", (
      <div className="flex items-center gap-2 pl-10 text-xs text-ink-500">
        Did this help?
        <button type="button" className="rounded-full border border-stone-200 bg-white px-3 py-1 font-semibold hover:bg-stone-50" onClick={() => { if (done) return; done = true; log("helpful", topicId); drop(id); push("ui", <p className="pl-10 text-xs text-ink-500">Thank you. Hare Krishna! 🙏</p>); }}>Yes</button>
        <button type="button" className="rounded-full border border-stone-200 bg-white px-3 py-1 font-semibold hover:bg-stone-50" onClick={() => { if (done) return; done = true; log("unhelpful", topicId); drop(id); notFound(true); }}>No</button>
      </div>
    ));
  };
  const follow = (t: HelpTopic) => {
    const nx = (t.next ?? []).map((x) => byId.get(x)).filter(Boolean) as HelpTopic[];
    const items: Parameters<typeof Chips>[0]["items"] = [];
    if (t.go) items.push({ label: <>{t.go[0]} →</>, href: t.go[1], tone: "go" });
    for (const x of nx) items.push({ label: x.t, onClick: () => { push("me", x.t); answer(x); } });
    if (items.length) push("ui", <Chips items={items} />);
  };

  /* ---------- answers ---------- */
  const viewOnly = <p className="mt-2 rounded-lg border-l-4 border-navy-700 bg-blue-50 px-2.5 py-1.5 text-xs text-ink-700">View only: you can open this page and see it, but not change anything.</p>;

  async function live(t: HelpTopic, then?: () => void) {
    const wait = push("bot", <span className="flex items-center gap-2 text-sm text-ink-500"><Lotus />Checking your latest numbers…</span>);
    try {
      const r = await fetch(`/api/help?live=${encodeURIComponent(t.live!)}`, { cache: "no-store" });
      const a = (await r.json()) as LiveAnswer & { error?: string };
      drop(wait);
      if (!r.ok) { push("bot", <p>{a.error ?? "Couldn't get your numbers just now."}</p>, a.error); return; }
      push("bot", (
        <div>
          <p>{a.title}:</p>
          <div className="mt-2 rounded-xl border border-amber-200/80 bg-gradient-to-b from-white to-amber-50/60 px-3 py-2">
            <p className="flex items-center gap-1.5 text-[11px] font-medium text-ink-500"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Live from the app · only your data</p>
            {a.rows.map(([k, v], i) => (
              <div key={i} className="flex justify-between gap-3 border-t border-dashed border-amber-200/70 py-1.5 text-sm first-of-type:border-t-0">
                <span className="min-w-0 text-ink-700">{k}</span><b className="text-right font-display text-navy-900">{v}</b>
              </div>
            ))}
            {a.note && <p className="pt-1 text-xs text-ink-500">{a.note}</p>}
          </div>
        </div>
      ), `${a.title}. ${a.rows.map(([k, v]) => `${k}: ${v}`).join(". ")}. ${a.note ?? ""}`);
      follow(t);
      helped(t.id);
      then?.();
    } catch {
      drop(wait);
      push("bot", <p>Live numbers need internet. Please try again when you have signal.</p>, "Live numbers need internet.");
    }
  }

  function flow(node: HelpFlow, topicId: string) {
    if ("end" in node) {
      push("bot", <p><Rich text={node.end} /></p>, plain(node.end));
      const items: Parameters<typeof Chips>[0]["items"] = [];
      if (node.go) items.push({ label: <>{node.go[0]} →</>, href: node.go[1], tone: "go" });
      if (node.ask && byId.has("ask")) items.push({ label: "Ask my Sector Sevak", onClick: askSevak });
      items.push({ label: "Start again", onClick: home });
      push("ui", <Chips items={items} />);
      helped(topicId);
      return;
    }
    push("bot", <p>{node.q}</p>, node.q);
    const id = push("ui", <Chips items={[
      { label: "Yes", onClick: () => { drop(id); push("me", "Yes"); flow(node.yes, topicId); } },
      { label: "No", onClick: () => { drop(id); push("me", "No"); flow(node.no, topicId); } },
    ]} />);
  }

  function download(t: HelpTopic) {
    const d = t.dl!;
    const href = (f: string) => `/api/export/${d.kind}?format=${f}${d.query ? `&${d.query}` : ""}`;
    push("bot", (
      <div>
        <p>{d.label}, with only the data you can already see. Pick a format:</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <a href={href("pdf")} download onClick={() => log("download", t.id)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-red-200 bg-white px-3 font-semibold text-red-700 hover:bg-red-50">
            <Icon d="M6 2h9l5 5v15H6zM14 2v6h6M9 15h6M9 18h4" />PDF
          </a>
          <a href={href("xlsx")} download onClick={() => log("download", t.id)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3 font-semibold text-emerald-700 hover:bg-emerald-50">
            <Icon d="M4 3h16v18H4zM4 9h16M4 15h16M10 3v18" />Excel
          </a>
        </div>
      </div>
    ), `${d.label}. Tap PDF or Excel to download.`);
    helped(t.id);
  }

  function contact() {
    log("contact");
    const intro = `Hare Krishna, I need help with the Gaurangadham books app (${person.roleLabel}).`;
    push("bot", (
      <div>
        <p>Talk to the app team at <b>Manima AI-Tech Solutions</b>. Tell them your role and what you were trying to do.</p>
        <div className="mt-2 grid gap-2">
          {contacts.map((c) => (
            <div key={c.name} className="rounded-xl border border-stone-200 bg-white p-2.5">
              <p className="font-semibold text-ink-900">{c.name}</p>
              <p className="text-xs text-ink-500">Manima AI-Tech Solutions</p>
              {c.phone && <p className="whitespace-nowrap text-sm font-medium text-ink-700">{c.phone}</p>}
              {c.phone ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <a href={waLink(telDigits(c.phone), intro)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center rounded-lg bg-emerald-50 px-3 text-sm font-semibold text-emerald-800">WhatsApp</a>
                  <a href={`tel:+${telDigits(c.phone)}`} className="inline-flex min-h-9 items-center rounded-lg bg-brand-50 px-3 text-sm font-semibold text-brand-700">Call</a>
                </div>
              ) : (
                <p className="mt-1 text-xs text-ink-500">Phone number coming soon.</p>
              )}
            </div>
          ))}
        </div>
        <p className="mt-2 text-xs text-ink-500">WhatsApp opens your own WhatsApp with a ready message. It is free.</p>
      </div>
    ), "Talk to the app team at Manima AI-Tech Solutions.");
  }

  function askSevak() {
    const name = person.sevakName ?? "your Sector Sevak";
    push("bot", (
      <div>
        <p>How would you like to reach <b>{name}</b>?</p>
        <p className="mt-1 text-xs text-ink-500">Both are free. WhatsApp opens your own WhatsApp. An app message reaches them as a notification.</p>
      </div>
    ), `How would you like to reach ${name}?`);
    const last = [...entriesRef.current].reverse().find((e) => e.from === "me" && typeof e.node === "string")?.node as string | undefined;
    const items: Parameters<typeof Chips>[0]["items"] = [];
    if (person.sevakWhatsApp) items.push({ label: "WhatsApp", tone: "wa", external: true, href: waLink(person.sevakWhatsApp, `Hare Krishna Prabhu, I need help with the books app${last ? `: ${last}` : "."}`), onClick: () => log("ask") });
    if (!person.readOnly) items.push({ label: "Send an app message", onClick: () => askForm(last) });
    push("ui", <Chips items={items} />);
  }
  function askForm(last?: string) {
    push("ui", <AskForm initial={last ? `I need help with: ${last}` : ""} onSent={(to) => push("bot", <p>Sent to <b>{to}</b>. You will get a notification when they reply.</p>, `Sent to ${to}.`)} />);
  }

  function answer(t: HelpTopic, then?: () => void) {
    log("topic", t.id);
    if (t.special === "contact") { contact(); return then?.(); }
    if (t.special === "ask") { askSevak(); return then?.(); }
    if (t.special === "insights") {
      push("bot", <p>The <b>Help insights</b> page shows what people ask most and what the help didn't understand. Totals only, never who asked.</p>, "Help insights shows what people ask most.");
      return push("ui", <Chips items={[{ label: <>Open Help insights →</>, href: "/help-insights", tone: "go" }]} />);
    }
    if (t.flow) return flow(t.flow, t.id);
    if (t.dl) { download(t); return then?.(); }
    if (t.live) return void live(t, then);
    const say = [...(t.a ?? []), ...(t.steps ?? []).map((s, i) => `Step ${i + 1}. ${s}`)].map(plain).join(" ");
    push("bot", (
      <div className="space-y-1.5">
        {t.steps && <ol className="list-decimal space-y-1 pl-5">{t.steps.map((s, i) => <li key={i}><Rich text={s} /></li>)}</ol>}
        {t.a?.map((p, i) => <p key={i}><Rich text={p} /></p>)}
        {person.readOnly && t.doing && viewOnly}
      </div>
    ), say);
    follow(t);
    if (t.id !== "about-bot") helped(t.id);
    then?.();
  }

  function notFound(afterNo = false) {
    push("bot", (
      <div>
        <p>{afterNo ? "Sorry that didn't help." : "I don't have an answer for that yet."} Here's who can help:</p>
        {!afterNo && <p className="mt-1.5 rounded-lg border-l-4 border-amber-400 bg-amber-50 px-2.5 py-1.5 text-xs text-ink-700">Your words are saved for the team to add this topic (no numbers, no name).</p>}
      </div>
    ), afterNo ? "Sorry that didn't help." : "I don't have an answer for that yet.");
    const items: Parameters<typeof Chips>[0]["items"] = [];
    if (byId.has("ask")) items.push({ label: "Ask my Sector Sevak", onClick: askSevak });
    items.push({ label: "Contact Manima (Srikanth / Sai Naveen)", onClick: contact });
    items.push({ label: "See all topics", onClick: home });
    push("ui", <Chips items={items} />);
  }

  function ask(raw: string) {
    const text = raw.trim();
    if (!text) return;
    setQ("");
    setSugg([]);
    push("me", text);
    const talk = smallTalk(text);
    if (talk) {
      const line = TALK_REPLY[talk](person.firstName);
      push("bot", <p>{line}</p>, line);
      if (talk === "greet" || talk === "who") push("ui", categoryChips());
      if (talk === "upset") {
        log("unhelpful");
        push("ui", <Chips items={[{ label: "See all topics", onClick: home }, { label: "Contact Manima (Srikanth / Sai Naveen)", onClick: contact }]} />);
      }
      return;
    }
    const g = guard(text, { roles, dhamSales: byId.has("dhamsales-live") });
    if (g) {
      push("bot", (
        <div>
          <p>{g}</p>
          <p className="mt-1.5 rounded-lg border-l-4 border-navy-700 bg-blue-50 px-2.5 py-1.5 text-xs text-ink-700">Data protection: this help shows only what your role can already see in the app.</p>
        </div>
      ), g);
      const own = topics.filter((t) => t.lv === "numbers").slice(0, 3);
      if (own.length) push("ui", <TopicList list={own} />);
      return;
    }
    const d = decide(match(index, text));
    if (d.answer) {
      const also = d.also;
      answer(d.answer, also.length ? () => {
        push("ui", <p className="pl-10 text-xs text-ink-500">Or did you mean</p>);
        push("ui", <TopicList list={also} />);
      } : undefined);
      return;
    }
    if (d.choose) {
      push("bot", <p>Did you mean one of these?</p>, "Did you mean one of these?");
      push("ui", <TopicList list={d.choose} />);
      push("ui", <Chips items={[{ label: "None of these", onClick: () => { log("unmatched", undefined, text); notFound(); } }]} />);
      return;
    }
    log("unmatched", undefined, text);
    notFound();
  }

  const home = useCallback(() => {
    setEntries([]);
    push("bot", (
      <div>
        <p><b>Hare Krishna, {person.firstName}!</b> 🙏 I&apos;m Grantha Sahayak, your book seva helper.</p>
        <p className="mt-1">Tap a topic or type 2 or 3 words.{canListen ? " You can also tap the mic and speak." : ""}</p>
      </div>
    ), `Hare Krishna, ${person.firstName}! Tap a topic or type a few words.`);
    const at = typeof window !== "undefined" ? window.location.pathname : pathname;
    const here = topics.filter((t) => t.pg?.some((p) => at === p || (p !== "/dashboard" && at.startsWith(p + "/")))).slice(0, 4);
    if (here.length) {
      push("ui", <p className="pl-10 text-xs font-medium text-ink-500">For this page</p>);
      push("ui", <TopicList list={here} />);
    }
    push("ui", categoryChips());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topics, pathname, person.firstName, canListen]);

  /** The category buttons (How to do things, My numbers, ...), shown on the chat home and after a greeting. */
  function categoryChips() {
    const levels = new Set<string>(topics.map((t) => t.lv));
    return <Chips items={LEVELS.filter((l) => l.k === "contact" || levels.has(l.k)).map((l) => ({
      tone: "cat" as const,
      label: <><Icon d={l.icon} className="h-4 w-4 text-brand-600" />{l.label}</>,
      onClick: () => {
        push("me", l.label);
        const list = l.k === "contact"
          ? topics.filter((t) => t.special === "contact" || t.special === "ask" || t.id === "sevak-live")
          : topics.filter((t) => t.lv === l.k);
        const intro = INTRO[l.k](list.length);
        push("bot", <p>{intro}</p>, intro);
        push("ui", <TopicList list={list} tags={l.k === "contact"} />);
      },
    }))} />;
  }

  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  /*
   * After the person asks or taps something, bring their question to the top of the chat, so the reply
   * (and any list under it) starts right below it in view instead of hiding under the fold.
   */
  const lastMe = useRef(0);
  useEffect(() => {
    const log = logRef.current;
    const me = [...entries].reverse().find((e) => e.from === "me");
    if (!log || !me || me.id === lastMe.current) return;
    lastMe.current = me.id;
    const el = log.querySelector<HTMLElement>(`[data-entry="${me.id}"]`);
    if (el) log.scrollTo({ top: Math.max(0, el.offsetTop - 12), behavior: "smooth" });
  }, [entries]);

  function openChat() {
    setOpen(true);
    setBubble(false);
    if (fresh) {
      setFresh(false);
      try { localStorage.setItem("gb-help-used", "1"); } catch { /* */ }
    }
    log("open");
    home();
  }
  function close() {
    setOpen(false);
    recRef.current?.stop();
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !sugg.length) close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /* suggestions while typing */
  function onType(v: string) {
    setQ(v);
    setHl(-1);
    setSugg(v.trim().length >= 2 ? match(index, v, true).map((x) => x.t) : []);
  }
  function pick(t: HelpTopic) {
    setQ("");
    setSugg([]);
    push("me", t.t);
    answer(t);
  }

  /* voice in */
  function mic() {
    if (listening) { recRef.current?.stop(); return; }
    const r = recognizer();
    if (!r) return;
    recRef.current = r;
    r.lang = "en-IN";
    r.interimResults = true;
    r.continuous = false;
    let said = "";
    r.onresult = (e) => {
      said = Array.from(e.results).map((x) => x[0].transcript).join(" ");
      setQ(said);
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") push("bot", <p>The microphone is not allowed. You can still type, or allow the mic in your browser settings.</p>);
    };
    r.onend = () => {
      setListening(false);
      if (said.trim()) { log("voice"); ask(said); }
    };
    try { r.start(); setListening(true); } catch { setListening(false); }
  }

  return (
    <>
      <Defs />
      {!open && !pathname.startsWith("/welcome") && (
        <div className="fixed right-3 z-40 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] lg:right-6 lg:bottom-6 print:hidden">
          {bubble && (
            <div className="help-bubble absolute bottom-full right-0 mb-3 w-[min(17rem,calc(100vw-2rem))] rounded-2xl rounded-br-md bg-white p-3 pr-8 text-sm text-ink-800 shadow-lift ring-1 ring-amber-200">
              <button type="button" aria-label="Close" onClick={() => setBubble(false)} className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full text-ink-400 hover:bg-stone-100">×</button>
              <p className="font-display font-bold text-navy-900">Hare Krishna, {person.firstName}! 🙏</p>
              <p className="mt-0.5">Any question about books, sales or money? Ask me. I answer at once, any time.</p>
              <button type="button" onClick={openChat} className="mt-2 font-semibold text-brand-700 underline-offset-2 hover:underline">Ask now →</button>
            </div>
          )}
          <button
            type="button"
            onClick={openChat}
            aria-label="Open help chat"
            data-testid="help-fab"
            data-compact={compact || undefined}
            className={`help-fab relative flex items-center rounded-full bg-navy-900 py-1.5 pl-1.5 font-display text-[15px] font-bold text-white shadow-lift ring-1 ring-amber-300/40 transition-all duration-300 hover:bg-navy-800 active:scale-95 ${compact ? "gap-0 pr-1.5" : "gap-2 pr-4"} ${fresh ? "help-new" : ""}`}
          >
            {!compact && <><span className="help-halo" /><span className="help-halo two" /></>}
            <span className="relative"><HelpAvatar size={compact ? 36 : 42} /></span>
            <span className={`overflow-hidden whitespace-nowrap transition-all duration-300 ${compact ? "max-w-0 opacity-0" : "max-w-16 opacity-100"}`}>Help</span>
            {fresh && <span className="absolute -right-1 -top-1 rounded-full bg-brand-600 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white shadow">New</span>}
            {fresh && Array.from({ length: 8 }, (_, i) => (
              <span key={i} className="help-petal" style={{ ["--r" as string]: `${i * 45}deg`, ["--x" as string]: `${Math.round(Math.cos((i * Math.PI) / 4) * 46)}px`, ["--y" as string]: `${Math.round(Math.sin((i * Math.PI) / 4) * 46)}px`, animationDelay: `${0.5 + i * 0.04}s` } as CSSProperties} />
            ))}
          </button>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-end bg-navy-950/30 lg:bg-transparent lg:p-6 print:hidden" onClick={(e) => { if (e.target === e.currentTarget) close(); }}>
          <section role="dialog" aria-label="Help chat" className="help-sheet flex h-[100dvh] w-full flex-col overflow-hidden bg-[#fffdf9] shadow-2xl lg:h-[min(720px,calc(100dvh-3rem))] lg:w-[420px] lg:rounded-3xl lg:ring-1 lg:ring-stone-200">
            <header className="flex items-center gap-2.5 bg-gradient-to-b from-navy-900 to-navy-800 px-3 pb-3 pt-[calc(0.75rem+env(safe-area-inset-top))] text-white">
              <HelpAvatar size={42} />
              <div className="min-w-0 flex-1">
                <p className="font-display text-base font-bold leading-tight">Grantha Sahayak</p>
                <p className="text-xs text-white/70">Help for {person.roleLabel} · answers from the app</p>
              </div>
              <button type="button" onClick={() => { setVoiceOn((v) => !v); if (voiceOn && "speechSynthesis" in window) window.speechSynthesis.cancel(); }} aria-pressed={voiceOn} aria-label={voiceOn ? "Stop reading answers aloud" : "Read answers aloud"} title="Read answers aloud" className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${voiceOn ? "bg-amber-300 text-navy-900" : "bg-white/10 hover:bg-white/20"}`}>
                <Icon d={SPEAKER} />
              </button>
              <button type="button" onClick={home} aria-label="Start again" className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"><Icon d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" /></button>
              <button type="button" onClick={close} aria-label="Close help" className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/20"><Icon d="M6 6l12 12M18 6L6 18" /></button>
            </header>

            <div ref={logRef} className="relative flex-1 space-y-3 overflow-y-auto overscroll-contain bg-[radial-gradient(circle_at_50%_0,rgb(233_167_42/0.08),transparent_60%)] px-3 py-4" aria-live="polite">
              {entries.map((e) =>
                e.from === "me" ? (
                  <div key={e.id} data-entry={e.id} className="help-msg flex justify-end"><div className="max-w-[85%] rounded-2xl rounded-br-md bg-navy-900 px-3 py-2 text-[15px] text-white [overflow-wrap:anywhere]">{e.node}</div></div>
                ) : e.from === "bot" ? (
                  <div key={e.id} className="help-msg flex items-end gap-2">
                    <HelpAvatar size={30} />
                    <div className="relative min-w-0 max-w-[88%] rounded-2xl rounded-bl-md border border-stone-200 bg-white px-3 py-2 pr-9 text-[15px] text-ink-900 [overflow-wrap:anywhere]">
                      {e.node}
                      {e.say && <button type="button" onClick={() => speak(e.say!)} aria-label="Listen" className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-lg text-ink-400 hover:bg-stone-100 hover:text-ink-700"><Icon d={SPEAKER} className="h-4 w-4" /></button>}
                    </div>
                  </div>
                ) : (
                  <div key={e.id} className="help-msg">{e.node}</div>
                ),
              )}
            </div>

            <footer className="relative border-t border-stone-200 bg-white px-2.5 pb-[calc(0.6rem+env(safe-area-inset-bottom))] pt-2">
              {sugg.length > 0 && (
                <div className="absolute inset-x-2.5 bottom-full mb-1 rounded-2xl border border-stone-200 bg-white p-1.5 shadow-lift" role="listbox" aria-label="Suggestions">
                  <p className="px-2 py-0.5 text-[11px] text-ink-500">Suggestions</p>
                  {sugg.map((t, i) => (
                    <button key={t.id} type="button" role="option" aria-selected={i === hl} onClick={() => pick(t)} className={`block min-h-10 w-full rounded-xl px-2.5 py-2 text-left text-sm ${i === hl ? "bg-brand-50" : "hover:bg-brand-50/60"}`}>{t.t}</button>
                  ))}
                </div>
              )}
              <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (hl >= 0 && sugg[hl]) pick(sugg[hl]); else ask(q); }}>
                {canListen && (
                  <button type="button" onClick={mic} aria-pressed={listening} aria-label={listening ? "Stop listening" : "Speak your question"} className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border transition ${listening ? "help-mic-on border-red-300 bg-red-50 text-red-700" : "border-stone-200 bg-white text-navy-900 hover:bg-stone-50"}`}>
                    <Icon d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3" />
                  </button>
                )}
                <input
                  ref={inputRef}
                  value={q}
                  onChange={(e) => onType(e.target.value)}
                  onKeyDown={(e) => {
                    if (!sugg.length) return;
                    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setHl((h) => (h + (e.key === "ArrowDown" ? 1 : -1) + sugg.length) % sugg.length); }
                    if (e.key === "Escape") { e.stopPropagation(); setSugg([]); }
                  }}
                  placeholder={listening ? "Listening… speak in English" : canListen ? "Type or tap the mic" : "Type 2 or 3 words"}
                  aria-label="Type your question"
                  enterKeyHint="send"
                  autoComplete="off"
                  className="min-h-12 min-w-0 flex-1 rounded-2xl border border-stone-200 bg-stone-50 px-3 text-base text-ink-900 placeholder:text-ink-400 focus:border-brand-400 focus:bg-white focus:outline-none"
                />
                <button type="submit" aria-label="Ask" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-white shadow transition hover:bg-brand-700 active:scale-95"><Icon d="M4 12h15M13 6l6 6-6 6" /></button>
              </form>
              <p className="mt-1.5 text-center text-[11px] text-ink-500">Answers come from the app. Nothing is changed from here.</p>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}

/** Message to the Sector Sevak, sent as an app notification. */
function AskForm({ initial, onSent }: { initial: string; onSent: (to: string) => void }) {
  const [text, setText] = useState(initial);
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState<string | null>(null);
  if (state === "sent") return null;
  return (
    <form
      className="ml-10 space-y-2 rounded-2xl border border-stone-200 bg-white p-2.5"
      onSubmit={async (e) => {
        e.preventDefault();
        setState("sending");
        setError(null);
        try {
          const r = await fetch("/api/help", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ask: text }) });
          const j = (await r.json()) as { ok?: boolean; to?: string; error?: string };
          if (!r.ok || !j.ok) throw new Error(j.error ?? "Couldn't send. Please try again.");
          setState("sent");
          onSent(j.to ?? "your Sector Sevak");
        } catch (err) {
          setState("idle");
          setError((err as Error).message);
        }
      }}
    >
      <label htmlFor="help-ask" className="block text-xs font-medium text-ink-600">Your message</label>
      <textarea id="help-ask" value={text} onChange={(e) => setText(e.target.value)} maxLength={300} rows={3} required className="w-full rounded-xl border border-stone-200 bg-stone-50 p-2 text-base focus:border-brand-400 focus:bg-white focus:outline-none" placeholder="What do you need help with?" />
      {error && <p className="text-xs text-red-700">{error}</p>}
      <button type="submit" disabled={state === "sending"} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-brand-600 px-4 text-sm font-semibold text-white disabled:opacity-70">
        {state === "sending" ? <><Lotus size={20} />Sending…</> : "Send to Sector Sevak"}
      </button>
    </form>
  );
}
