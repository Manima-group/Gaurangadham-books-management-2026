/** Shared help-chat types. Safe for the browser: no topics, no data. */

/** Which topic set a person gets. One person can have more than one (a Sector Sevak who is also the Central Store Sevak). */
export type HelpRole = "dev" | "sec" | "cen" | "chk" | "con";
/** basic = how do I · numbers = live from the app · fix = yes/no guide · advanced · words = what does it mean · download */
export type HelpLevel = "basic" | "numbers" | "fix" | "advanced" | "words" | "download";

/** A yes/no guide. Ends on a page to open, or a hand-over to the Sector Sevak. */
export type HelpFlow = { q: string; yes: HelpFlow; no: HelpFlow } | { end: string; go?: [string, string]; ask?: boolean };

export type HelpTopic = {
  id: string;
  /** Title shown on the button. */
  t: string;
  /** Key words (any language, any spelling) that point to this topic. */
  k: string;
  lv: HelpLevel;
  /** Pages where this topic is suggested first. */
  pg?: string[];
  /** Paragraphs. **bold** is allowed. */
  a?: string[];
  /** Numbered steps. **bold** is allowed. */
  steps?: string[];
  /** Live answer key: the server works it out for the signed-in person only. */
  live?: string;
  /** Button that opens the page: [label, path]. */
  go?: [string, string];
  /** Follow-up topic ids. */
  next?: string[];
  flow?: HelpFlow;
  /** Export kind under /api/export/<kind> (with ?format=pdf|xlsx and the query below). */
  dl?: { kind: string; query?: string; label: string };
  /** Special topics. */
  special?: "contact" | "ask" | "insights";
  /** Answer is about doing something; a Darshan Sevak sees a "view only" note. */
  doing?: boolean;
};

export type LiveAnswer = { title: string; rows: [string, string][]; note?: string };

/** What the chat knows about the person (no data, only what to show). */
export type HelpPerson = {
  firstName: string;
  roleLabel: string;
  readOnly: boolean;
  /** Ask my Sector Sevak is offered (devotees with a Dham). */
  canAsk: boolean;
  /** WhatsApp number of the person's Sector Sevak, digits only, or null. */
  sevakWhatsApp: string | null;
  sevakName: string | null;
};

export type HelpContact = { name: string; phone: string };
