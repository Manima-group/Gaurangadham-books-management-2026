/** App name — change here to rename the app everywhere. */
export const APP_NAME = "Gaurangadham Grantha Seva";
export const APP_TAGLINE = "Book Distribution System";
/** Portrait of Srila Prabhupada shown next to the app name. */
export const PRABHUPADA_IMG = "/brand/prabhupada.webp";

/**
 * Developer branding shown in the intro animation, login page and sidebar.
 * Logo files live in /public/brand/ (emblem cut from the Manima logo, Dec 2026 version).
 */
export const MANIMA_LOGO = "/brand/manima-logo@2x.webp"; // navy — for light backgrounds
export const MANIMA_LOGO_LIGHT_SVG = "/brand/manima-logo-light@2x.webp"; // ivory — for dark backgrounds
export const MANIMA_LOGO_LIGHT = "/brand/manima-logo-light@2x.webp"; // intro face layer
export const MANIMA_LOGO_DEPTH = "/brand/manima-logo-depth@2x.webp"; // intro 3D thickness layers
/** Full logo (emblem + "Manima" word) in glowing gold — the page loading spinner. */
export const MANIMA_LOGO_GOLD = "/brand/manima-logo-gold@2x.webp";
export const MANIMA_LOGO_GOLD_DEPTH = "/brand/manima-logo-gold-depth@2x.webp";
export const MANIMA_NAME = "Manima AI-Tech Solutions";
export const MANIMA_SITE = "manima.co.in";
export const MANIMA_URL = "https://www.manima.co.in";

/**
 * "Contact Manima" in the help chat, shown when the help can't answer.
 * Phone: 10-digit mobile number (India), or "" until it is given (the card then shows the name only).
 */
export const MANIMA_HELP_CONTACTS: { name: string; phone: string }[] = [
  { name: "Srikanth", phone: "+91 96667 50500" },
  { name: "Sai Naveen", phone: "+91 93912 67369" },
];
