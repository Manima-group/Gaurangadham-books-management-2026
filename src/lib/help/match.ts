/**
 * Help chat word matcher. No AI: key words, spelling tolerance (edit distance) and a word list that maps
 * Telugu / Hindi words and common Roman spellings to the same meaning. Runs in the browser, under 1 ms a question.
 */
import type { HelpTopic } from "./types";

const SYN: Record<string, string> = {
  money: "paisa paise paisalu dabbulu dabbu rupees rupee rs amount cash upi payment pay amt dhanam డబ్బు డబ్బులు पैसे पैसा रुपये",
  book: "books buks bks bk pustakam pustakalu pustak pustake kitab kitabe kitaab grantha granth పుస్తకం పుస్తకాలు किताब किताबें पुस्तक",
  sales: "sale sell sold selling ammakam ammakalu ammanu becha bechna bikri bechi distributed అమ్మకాలు बिक्री",
  give: "ivvali ivvu icha dena dedo diya diye hand assign issue",
  return: "tirigi vapas wapas returning वापस",
  report: "reports reportu riport రిపోర్ట్ रिपोर्ट",
  approve: "approval approved accept",
  wrong: "mistake galat thappu tappu error incorrect wronge తప్పు गलत",
  price: "rate cost mrp dhara keemat kimat ధర कीमत दाम",
  submit: "submitting deposit jama kattali katte",
  receive: "received recieve recived arrived came vachayi aaya",
  pending: "waiting due baki baaki remaining balance",
  login: "password pwd signin sign",
  devotee: "devotees bhakta bhakt bhaktulu భక్తులు भक्त",
  today: "ivala ivvala aaj aj ఈరోజు आज",
  how: "ela kaise kese hw",
  many: "much enni kitne kitni kitna entha ఎన్ని ఎంత कितनी कितने कितना",
  have: "unnayi unnai unnay hain hai ఉన్నాయి ఉంది है हैं",
  contact: "contacts",
  transfer: "transfers trnsfer",
  central: "centre center centrl",
  download: "downlod dowload export excel xls xlsx pdf sheet print",
};
const STOP = new Set("i me my mine the a an to is am are do does did of in for it on please pls plz can could what whats which hai ka ki ke ko se ni nu na lo ga ra andi ji mujhe naku nenu".split(" "));
const CANON: Record<string, string> = {};
for (const [c, ws] of Object.entries(SYN)) {
  CANON[c] = c;
  for (const w of ws.split(" ")) CANON[w] = c;
}
const VOCAB = Object.keys(CANON).filter((w) => /^[a-z]+$/.test(w));

export function lev(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let p = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1));
      p = t;
    }
  }
  return d[b.length];
}
/**
 * Spelling tolerance. Short words are only "near" with the same first letter and at most one change, so
 * real words never turn into each other ("bell" must not become "sell", "same" must not become "sale").
 */
const near = (w: string, k: string) =>
  w.length >= 4 && k.length >= 4 && w[0] === k[0] && lev(w, k) <= (k.length >= 8 ? 2 : 1);
/** Fuzzy only for what people type; topic key words are written correctly, so they map exactly. */
function canon(w: string, fuzzy: boolean) {
  if (CANON[w]) return CANON[w];
  if (fuzzy && w.length >= 4) for (const v of VOCAB) if (near(w, v)) return CANON[v];
  return w;
}
const split = (s: string) =>
  s.toLowerCase().replace(/[’']s\b/g, " ").replace(/[^\p{L}\p{M}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w && !STOP.has(w));
/** Words of a question, with spellings and Telugu/Hindi words mapped to one meaning. */
export const words = (s: string) => split(s).map((w) => canon(w, true));
const keyWords = (s: string) => split(s).map((w) => canon(w, false));

/** The "what can this help do / hello" topic: only answers when nothing else fits better. */
const ABOUT = "about-bot";

type Indexed = { t: HelpTopic; kw: Set<string>; tw: Set<string>; /** key words as written, for "pass" → password */ kr: string[] };
export type HelpIndex = { items: Indexed[]; idf: (k: string) => number };

/** Build once per person (their own topics only). */
export function buildIndex(topics: HelpTopic[]): HelpIndex {
  const items = topics.map((t) => ({ t, kw: new Set(keyWords(t.k)), tw: new Set(keyWords(t.t)), kr: split(t.k) }));
  const df: Record<string, number> = {};
  for (const i of items) for (const k of i.kw) df[k] = (df[k] ?? 0) + 1;
  // Rarer key words count more: "undo" says more than "book", which is in many topics.
  return { items, idf: (k) => 1 + Math.log(Math.max(items.length, 1) / (df[k] ?? 1)) };
}

function score(ix: HelpIndex, qt: string[], raw: string[], it: Indexed, typing: boolean) {
  let s = 0, n = 0;
  qt.forEach((w, i) => {
    let hit = 0;
    for (const k of it.kw) {
      if (k === w) { hit = ix.idf(k); break; }
      if (near(w, k)) hit = Math.max(hit, 0.8 * ix.idf(k));
    }
    if (!hit && it.tw.has(w)) hit = 0.6;
    // While typing, the last word is usually half written: "sal", "repo", "dow".
    if (typing && i === qt.length - 1 && raw[i].length >= 2) {
      const part = raw[i];
      const wt = part.length >= 4 ? 0.9 : 0.7;
      for (const k of it.kw) if (k !== part && (k.startsWith(part) || k.startsWith(w))) hit = Math.max(hit, wt * ix.idf(k));
      for (const k of it.kr) if (k !== part && k.startsWith(part)) hit = Math.max(hit, wt * ix.idf(canon(k, false)));
      if (!hit) for (const k of it.tw) if (k.startsWith(part)) hit = Math.max(hit, 0.5);
    }
    if (hit) n++;
    s += hit;
  });
  return s * (n >= 2 ? 1 + 0.15 * (n - 1) : 1);
}

/**
 * Best topics for the words typed: up to 3 for a question, up to 5 suggestions while typing
 * (`typing` also matches the start of the last word, and needs less to show something).
 */
export function match(ix: HelpIndex, q: string, typing = false): { t: HelpTopic; s: number }[] {
  const raw = split(q);
  const qt = raw.map((w) => canon(w, true));
  if (!qt.length) return [];
  let m = ix.items
    .map((it) => ({ t: it.t, s: score(ix, qt, raw, it, typing) }))
    .filter((x) => x.s >= (typing ? 0.9 : 1.8))
    .sort((a, b) => b.s - a.s);
  // "help me enter sales" is about entering sales, not about the help itself.
  const other = m.find((x) => x.t.id !== ABOUT);
  if (other && !m.some((x) => x.t.id === ABOUT && x.s >= other.s * 2)) m = m.filter((x) => x.t.id !== ABOUT);
  return m.slice(0, typing ? 5 : qt.length === 1 ? 5 : 3);
}

/** One clear winner, or a short list to choose from. */
export function decide(m: { t: HelpTopic; s: number }[]): { answer?: HelpTopic; also: HelpTopic[]; choose?: HelpTopic[] } {
  if (!m.length) return { also: [] };
  if (m.length === 1 || m[0].s >= m[1].s * 1.25) return { answer: m[0].t, also: m.slice(1).filter((x) => x.s >= m[0].s * 0.6).map((x) => x.t) };
  return { also: [], choose: m.map((x) => x.t) };
}

/**
 * Friendly early answer when someone asks for data their role can't see. The real protection is on the server
 * (live answers only ever use the signed-in person's own id and Dham); this only explains it kindly.
 */
export type GuardCtx = { roles: string[]; dhamSales: boolean };
const OTHER = /\b(his|her|their|others?|other devotees?|everyone|every devotee|all devotees|someone else)\b/;
const NAMEQ = /\b([a-z]{3,})\s*(prabhu|das|dasi|devi|ji|garu)\b/;
const DATAW = /(book|money|sale|report|stock|paisa|dabb|pustak|kitab|sold|cash|contact)/;
const PHONE = /\b(phone|mobile|number|address|nambar)\b/;
export function guard(q: string, c: GuardCtx): string | null {
  const s = q.toLowerCase();
  const has = (r: string) => c.roles.includes(r);
  if (PHONE.test(s) && !/(manima|team|app|support|sevak|srikanth|sainaveen)/.test(s) && /(devotee|his|her|their|of|ka|ki)/.test(s))
    return "Phone numbers and addresses are never shown in this chat. People who are allowed can see them on the devotees page.";
  if ((has("dev") || has("con")) && !has("sec") && !has("chk")) {
    if (has("con") && !has("dev") && /(book|sale|sold|money|paisa|stock|report)/.test(s))
      return "As a Contact Sevak you work with outreach contacts. Books, sales and money are handled by devotees and their Sector Sevak.";
    if ((OTHER.test(s) || NAMEQ.test(s) || /\b(all dhams?|other dhams?)\b/.test(s)) && DATAW.test(s) && !(c.dhamSales && /\bdham\b/.test(s) && !NAMEQ.test(s)))
      return "I can only show your own books, sales and money. Your Sector Sevak can help with other devotees.";
  }
  if (has("sec") && !has("chk") && /\b(other dhams?|all dhams?|every dham)\b/.test(s) && DATAW.test(s))
    return "I can only show your own Dham's numbers. The Chakra Sevak sees all Dhams.";
  if (has("cen") && !has("sec") && !has("chk") && /devotee/.test(s) && /(money|sale|paisa)/.test(s))
    return "As Central Store Sevak you see Central stock and your own entries. A devotee's money is with their Sector Sevak.";
  return null;
}
