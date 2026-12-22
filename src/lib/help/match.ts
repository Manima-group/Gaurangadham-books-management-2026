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
 * Chat-type messages (no question about the app): greetings, "how are you", "who are you", thanks, okay, bye, no,
 * and "this is wrong". When the whole message is one of these, the help answers with one short friendly line:
 * no "Did this help?", no contact card, nothing saved as "not understood".
 * A real question that also has such words ("ok how to enter sales", "hi, my money") is matched as usual.
 */
export type SmallTalk = "greet" | "howareyou" | "who" | "thanks" | "ok" | "bye" | "no" | "upset";
/** Whole phrases first (they can contain words that mean something else alone, like "good" in "good night"). */
const PHRASES: [SmallTalk, RegExp][] = [
  ["who", /\b(who|wat|what|wht)\s*(r|are|re|is)\s*(u|you|yu|this)\b|\byour\s*name\b|\bur\s*name\b|\bare\s*(u|you)\s*(a\s*)?(bot|robot|human|person|real|ai|machine|computer|chat\s*bot|man|lady)\b|\bwho\s*(made|built|created)\s*(u|you|this)\b|\bmeeru\s*evaru\b|\bnuvvu\s*evaru\b|\bevaru\s*(meeru|nuvvu)\b|\btum\s*kaun\b|\baap\s*kaun\b|\bkaun\s*(ho|hai)\b/],
  ["howareyou", /\bhow\s*(r|are|re|is)\s*(u|you|yu|it\s*going|things|everything)\b|\bhow\s*(do\s*)?(u|you)\s*do\b|\bhru\b|\bwhat'?s?\s*up\b|\bwassup\b|\bsup\b|\bela\s*(unnaru|unnav|unnavu|unnaaru|unnaav)\b|\bbagunnara\b|\bbagunnava\b|\bkaise\s*(ho|hain|hai)\b|\bkya\s*haal\b|\bkaisa\s*hai\b/],
  ["greet", /\bgood\s*(morning|afternoon|evening|day)\b|\bhare\s*krishna\b|\bhari\s*bol\b|\bharibol\b|\bradhe\s*radhe\b|\bjai\s*(sri\s*|shri\s*)?(krishna|radhe|gauranga|nitai)\b|\bjaya\s*(sri\s*)?(krishna|radhe|gauranga)\b|\bnamaskaram\b|\bnamaskar\b|\bnamaste\b|\bpranam\w*\b|\bdandavat\w*\b|హరే\s*కృష్ణ|हरे\s*कृष्ण|नमस्ते|नमस्कार|प्रणाम|నమస్తే|నమస్కారం/],
  ["bye", /\bgood\s*night\b|\bsee\s*(u|you|ya)\b|\btalk\s*later\b|\bphir\s*milenge\b|\bmalli\s*kaluddam\b/],
  ["upset", /\b(not|no|wrong|bad|incorrect)\s*(correct|right|working|work|useful|helpful|answer|reply|response|good|clear)\b|\b(useless|rubbish|nonsense|stupid|waste|worst|bakwas|bekar|bekaar|pichi|chetta)\b|\b(you|u)\s*(don'?t|do\s*not|didn'?t|did\s*not|dont|cant|can'?t)\s*(understand|know|get)\b|\bnot\s*(understanding|understood)\b|\b(wrong|bad|incorrect)\b/],
];
const TALK: Record<"greet" | "thanks" | "ok" | "bye" | "no", string> = {
  greet: "hi hii hiii hey heyy hello helo hello hallo hlo hey namaste namaskar namaskaram vanakkam",
  thanks: "thank thanks thankyou thanku thnx thx tq ty tnx thanq welcome dhanyavad dhanyavaad dhanyawad dhanyavadalu dhanyavaadalu shukriya shukriyaa great nice super awesome wonderful excellent perfect helpful useful good cool amazing ధన్యవాదాలు ధన్యవాదం धन्यवाद शुक्रिया",
  ok: "ok okay okey okk k kk fine done alright right understood understand got clear noted sure yes yeah yep ya haa haan han ha hmm hm sare sari sarey sarle accha acha achha theek thik lol haha hehe ठीक अच्छा हाँ हां సరే సరి అవును",
  bye: "bye byee goodbye tata alvida later",
  no: "no not nope nothing leave vaddu vaddhu nahi nahin నో వద్దు नहीं",
};
const FILLER = new Set("hai hain ho है हैं what whats tell me see seeing response reply replies answer answers your yours getting given i im i'm am you u it its is that this all so very much fine sir madam mam ji garu andi prabhu prabhuji ra re now for the a an and then be my dear friend bro brother sister akka anna didi bhaiya bhai sahayak grantha bot chatbot app again also too ok".split(" "));
/** Strongest meaning wins: "okay got it thank you" is thanks, "ok bye" is goodbye. */
const RANK: Record<SmallTalk, number> = { ok: 0, no: 1, greet: 2, bye: 3, thanks: 4, howareyou: 5, who: 6, upset: 7 };
const TALK_OF: Record<string, SmallTalk> = {};
for (const [k, ws] of Object.entries(TALK) as [SmallTalk, string][]) for (const w of ws.split(" ")) TALK_OF[w] ??= k;
const THANKS_EMOJI = /[🙏👍👌❤️😊🙂😀😃😄😁🥰😍💐🌸🌺✨👏]/u;

export function smallTalk(q: string): SmallTalk | null {
  const raw = q.toLowerCase().trim();
  if (!raw) return null;
  // Only emoji or punctuation: 🙏 👍 😊 → thanks, anything else → okay.
  if (!/[\p{L}\p{N}]/u.test(raw)) return THANKS_EMOJI.test(raw) ? "thanks" : "ok";
  let text = raw.replace(/[’']/g, "'").replace(/[^\p{L}\p{M}\p{N}'\s]/gu, " ").replace(/\s+/g, " ").trim()
    .replace(/(^|\s)h\s+i+(?=\s|$)/g, "$1hi"); // "H,i how are you"
  // "H,i" / "h i" / "h e l l o" typed with stray commas or spaces.
  const joined = text.replace(/\s/g, "");
  if (TALK_OF[joined] === "greet") return "greet";
  let kind: SmallTalk | null = null;
  const take = (k: SmallTalk) => { if (!kind || RANK[k] > RANK[kind]) kind = k; };
  for (const [k, re] of PHRASES) {
    const g = new RegExp(re.source, "gu");
    if (g.test(text)) { take(k); text = text.replace(new RegExp(re.source, "gu"), " "); }
  }
  const ws = text.split(/\s+/).filter(Boolean);
  if (ws.length > 8) return null;
  for (const w of ws) {
    const k = TALK_OF[w] ?? TALK_OF[w.replace(/'/g, "")];
    if (k) { take(k); continue; }
    if (FILLER.has(w) || /^(ha)+h?$|^(he)+h?$|^o+k+$|^(hm)+$|^hi+$|^hey+$/.test(w)) { if (/^hi+$|^hey+$/.test(w)) take("greet"); continue; }
    return null; // a real word about the app: answer it as a question
  }
  return kind;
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
