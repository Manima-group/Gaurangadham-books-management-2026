/** Ready pictures and ready words for festival greetings. Used by the editor and the greeting itself. */

export const GREETING_PHOTOS = [
  { src: "/greetings/radha-krishna.webp", name: "Radha Krishna", pos: "50% 55%" },
  { src: "/greetings/radha-krishna-white.webp", name: "Radha Krishna, white dress", pos: "42% 50%" },
  { src: "/greetings/krishna-balaram.webp", name: "Krishna Balaram", pos: "50% 45%" },
  { src: "/greetings/flower-altar.webp", name: "Flower altar", pos: "50% 50%" },
  { src: "/greetings/prabhupada-seat.webp", name: "Srila Prabhupada", pos: "50% 40%" },
] as const;

/** An uploaded picture's address; group 1 is its id. */
export const UPLOADED_PHOTO = /^\/api\/greetings\/photo\/([0-9a-f-]{36})$/;

export const photoPosition = (src: string) => GREETING_PHOTOS.find((p) => p.src === src)?.pos ?? "50% 30%";

export type GreetingDraft = {
  name: string; photo: string; title: string; titleTe: string; titleHi: string; message: string; verse: string; showPrabhupada: boolean;
};

const MANTRA = "Hare Krishna Hare Krishna Krishna Krishna Hare Hare";
const ready = (name: string, photo: number, titleTe: string, titleHi: string, message: string, verse = MANTRA): GreetingDraft => ({
  name, photo: GREETING_PHOTOS[photo].src, title: `Happy ${name}`, titleTe, titleHi, message, verse, showPrabhupada: true,
});

/** "Start from" choices: everything is filled in, only the dates are left to pick. */
export const GREETING_READY: Record<string, GreetingDraft> = {
  "gaura-purnima": ready("Gaura Purnima", 3, "గౌర పూర్ణిమ శుభాకాంక్షలు", "गौर पूर्णिमा की हार्दिक शुभकामनाएँ", "May the mercy of Sri Chaitanya Mahaprabhu fill your heart and your home with the holy name."),
  janmashtami: ready("Janmashtami", 0, "శ్రీ కృష్ణ జన్మాష్టమి శుభాకాంక్షలు", "श्री कृष्ण जन्माष्टमी की हार्दिक शुभकामनाएँ", "May Sri Krishna, who appeared at midnight in Mathura, appear in your heart today."),
  kartik: ready("Kartik", 1, "కార్తీక మాస శుభాకాంక్షలు", "कार्तिक मास की हार्दिक शुभकामनाएँ", "May each lamp you offer to Lord Damodara bring light and devotion to your family.", "Hare Rama Hare Rama Rama Rama Hare Hare"),
  blank: { name: "", photo: GREETING_PHOTOS[0].src, title: "", titleTe: "", titleHi: "", message: "", verse: "", showPrabhupada: true },
};
