import type { TourStep } from "./tour";

/**
 * Guided tour, per role. Every step that is a job to do says exactly where to tap:
 * `path` is shown like breadcrumbs (☰ Menu › Books › Book Stock › 📥 Receive Books) and `how` lists the taps
 * on that page, using the same words as the buttons. Keep these in step with src/lib/nav.ts and the button labels.
 */

const HELP: TourStep = {
  icon: "ⓘ",
  title: "Stuck? Tap Help on any page",
  body: "Every page has an ⓘ Help button next to its title. It says what the page is for and what to do next. You can see this tour again any time.",
  path: ["☰ Menu", "Me", "🧭 Show the guided tour again"],
};

const ADMIN: TourStep[] = [
  { icon: "🙏", title: "Welcome, Chakra Sevak", body: "You see everything across all Dhams: books, sales and money. Each step below shows exactly where to tap. On a phone, the menu is the ☰ button at the top left. On a computer, it is always on the left." },
  {
    icon: "✅", title: "First, finish the setup", body: "Add Dhams, the book list with prices, a Distribution Drive, Sector Sevaks and Devotees.",
    path: ["☰ Menu", "Setup", "✅ Setup Progress"], href: "/setup",
    how: ["Each line shows what is done and what is left.", "Tap a line that is not done to open the page where you add it."],
  },
  {
    icon: "📥", title: "Receive books", body: "When new books arrive, record them first. They are added to stock straight away.",
    path: ["☰ Menu", "Books", "📦 Book Stock", "📥 Receive Books"], href: "/stock/receive",
    how: ["Which book arrived? Choose the book.", "Type how many copies arrived.", "Choose where they arrived: Central Store or a Dham.", "Check the date, then tap Confirm Receipt."],
  },
  {
    icon: "🛕", title: "Send books to a Dham", body: "Give a Dham the copies its devotees will distribute.",
    path: ["☰ Menu", "Books", "📦 Book Stock", "🛕 Assign Books to Dham"], href: "/stock/assign-dham",
    how: ["Choose the Dham and tap Continue.", "Type how many copies of each book to send.", "Tap Confirm — Assign to (Dham name)."],
  },
  {
    icon: "🏬", title: "Requests from Dhams (Central Store)", body: "Sector Sevaks can ask the Central Store for books. Their requests wait here.",
    path: ["☰ Menu", "Central", "🏬 Central Store"], href: "/central",
    how: ["Open a request under Requests from Dhams.", "Check the copies and tap Send to Dham.", "The Dham confirms when the books arrive."],
  },
  {
    icon: "📝", title: "Review daily reports", body: "Devotees send their sales every evening. Sector Sevaks usually approve them; you can too.",
    path: ["Bottom bar", "📝 Reports"], href: "/reports?status=submitted",
    how: ["Tap Waiting for review.", "Open a report and check the numbers.", "Tap ✓ Approve Report, or Send back for correction with a note."],
  },
  {
    icon: "📊", title: "Watch everything from Home", body: "Home shows books available, books sold, money yet to submit and Dhams that need attention. Tap any number to see exactly what makes it up.",
    path: ["Bottom bar", "🏠 Home"], href: "/dashboard",
  },
  HELP,
];

const MANAGER: TourStep[] = [
  { icon: "🙏", title: "Welcome, Sector Sevak", body: "You look after the books and money of your Dham. You only ever see your own Dham. Each step below shows exactly where to tap. On a phone, the menu is the ☰ button at the top left." },
  {
    icon: "📥", title: "Receive books at your Dham", body: "When books arrive at your Dham, record them. They are added to your Dham's stock.",
    path: ["☰ Menu", "Stock", "📦 Book Stock", "📥 Receive Books"], href: "/stock/receive",
    how: ["Which book arrived? Choose the book.", "Type how many copies arrived.", "Check the date, then tap Confirm Receipt."],
  },
  {
    icon: "🚚", title: "Need more books? Ask the Central Store", body: "Request copies from the Central Store. You are told when they are sent.",
    path: ["☰ Menu", "Stock", "🚚 Books from Central"], href: "/central/request",
    how: ["Type how many copies of each book you need.", "Tap Request from Central.", "When the books arrive, tap ✓ Confirm received."],
  },
  {
    icon: "🤲", title: "Give books to devotees", body: "Devotees see the books on their phone right away.",
    path: ["☰ Menu", "Stock", "🤲 Assign Books"], href: "/stock/assign-devotees",
    how: ["Choose the devotee.", "Type how many copies of each book to give.", "Tap Confirm — Give to (devotee's name)."],
  },
  {
    icon: "📝", title: "Review daily reports", body: "Every evening devotees send their sales and you get a notification.",
    path: ["Bottom bar", "📝 Reports"], href: "/reports?status=submitted",
    how: ["Tap Waiting for review.", "Open a report and check the numbers.", "Tap ✓ Approve Report, or Send back for correction with a note."],
  },
  {
    icon: "💰", title: "Receive collected money", body: "When a devotee hands over money, confirm it so their balance goes down.",
    path: ["Bottom bar", "💰 Money"], href: "/money?status=submitted",
    how: ["Find the hand-over under Money submitted.", "Tap ✓ Mark as Received, or Doesn't match if the amount is wrong."],
  },
  {
    icon: "⏳", title: "Who still has to report or pay?", body: "See who has not sent today's report and who still holds money. Tap 📞 to call them.",
    path: ["☰ Menu", "Today", "⏳ Pending Submissions"], href: "/pending",
  },
  {
    icon: "🔒", title: "End of the day: Daily Closing", body: "Check that books and money for the day match.",
    path: ["☰ Menu", "Today", "🔒 Daily Closing"], href: "/closing",
  },
  HELP,
];

const DEVOTEE: TourStep[] = [
  { icon: "🙏", title: "Hare Krishna! Welcome", body: "This app keeps track of the books given to you, the books you sell and the money you collect. It takes a few minutes a day. The buttons at the bottom of your phone take you to each place." },
  {
    icon: "📚", title: "See your books", body: "Every book your Sector Sevak gave you, how many you sold and how many are left.",
    path: ["Bottom bar", "📚 Books"], href: "/my/books",
  },
  {
    icon: "📝", title: "Every evening: add today's sales", body: "Just type how many copies of each book you sold. The app works out the money for you.",
    path: ["Bottom bar", "📝 Sales"], href: "/my/sales",
    how: ["Type the number sold next to each book.", "Optional: add the place and time of day.", "Tap Send ✓. Your Sector Sevak reviews it."],
  },
  {
    icon: "💰", title: "Hand over the money", body: "When you give money to your Sector Sevak, record it here. You can hand over in parts.",
    path: ["Bottom bar", "💰 Money"], href: "/my/money",
    how: ["Type the amount you are submitting.", "Choose Cash, UPI or both. For UPI, add the transaction number.", "Tap Submit Money."],
  },
  {
    icon: "🚚", title: "Books sent to you by another devotee", body: "When someone sends you books, you get a notification.",
    path: ["☰ Menu", "Books", "🚚 Books Transfer"], href: "/transfers",
    how: ["Open the transfer waiting for you.", "Tap ✓ Yes, I received (or 📥 Confirm received), or Not received."],
  },
  { icon: "🔔", title: "You'll be told what happens", body: "When your Sector Sevak approves your report or receives your money, you get a notification on the 🔔 bell at the top." },
  HELP,
];

/** Devotee who only collects contacts (no books given yet). */
const OUTREACH: TourStep[] = [
  { icon: "🙏", title: "Hare Krishna! Welcome", body: "You help people who want to hear about Children's Club, Satsang, Gita classes and more. This app keeps their details safely." },
  {
    icon: "➕", title: "Add a contact", body: "Only with their permission: tick “They agreed to be contacted” only if they said yes.",
    path: ["Bottom bar", "➕ Outreach"], href: "/contacts/new",
    how: ["Tick what they are interested in.", "Type their name, mobile number and area. For Children's Club, take the parent's details.", "Tap ➕ Save contact."],
  },
  { icon: "📇", title: "See your contacts", body: "Everyone you added, with your totals. You can correct a contact if something was typed wrongly.", path: ["☰ Menu", "Outreach", "📇 My Contacts"], href: "/contacts/mine" },
  HELP,
];

const CENTRAL: TourStep[] = [
  {
    icon: "📥", title: "Central Store: receive books", body: "You look after the Central Store. Record every batch that arrives.",
    path: ["☰ Menu", "Central", "📥 Receive into Central"], href: "/stock/receive",
    how: ["Which book arrived? Choose the book.", "Type how many copies arrived.", "Check the date, then tap Confirm Receipt."],
  },
  {
    icon: "🏬", title: "Central Store: send books to Dhams", body: "Sector Sevaks ask for books. Their requests wait on the Central Store page.",
    path: ["☰ Menu", "Central", "🏬 Central Store"], href: "/central",
    how: ["Open a request under Requests from Dhams and tap Send to Dham.", "Or use Send without a request: choose the Dham, type copies, tap Send to Dham."],
  },
  {
    icon: "📦", title: "Central Store: books coming back", body: "At the end of a drive, Dhams send books back.",
    path: ["☰ Menu", "Central", "📦 Returns to Central"], href: "/returns",
    how: ["Open the batch on its way to Central.", "Count the copies and tap ✓ Confirm received at Central."],
  },
];

const CONTACT: TourStep[] = [
  { icon: "🙏", title: "Hare Krishna! Welcome", body: "You help people who want to hear about Children's Club, Satsang, Gita classes and more. This app keeps their details safely." },
  {
    icon: "➕", title: "Add a contact", body: "Only with their permission: tick “They agreed to be contacted” only if they said yes.",
    path: ["Bottom bar", "➕ Add"], href: "/contacts/new",
    how: ["Tick what they are interested in.", "Type their name, mobile number and area. For Children's Club, take the parent's details.", "Tap ➕ Save contact."],
  },
  { icon: "📇", title: "My Contacts", body: "See everyone you added and your totals. You can correct a contact if something was typed wrongly.", path: ["Bottom bar", "📇 My Contacts"], href: "/contacts/mine" },
];

const TEMPLE_STORE: TourStep[] = [
  { icon: "🙏", title: "Hare Krishna! Welcome, Temple Store Sevak", body: "Everything you do is in one place: the Temple Store. You see only the Temple Store and contact collection." },
  { icon: "🛕", title: "Temple Store home", body: "Home shows what is with the Dhams, what is waiting and what each Dham owes the Temple Store.", path: ["Bottom bar", "🏠 Home"], href: "/dashboard" },
  { icon: "🚚", title: "Send books to a Dham", body: "Record the books you give a Dham. The Dham's Sector Sevak accepts them before they join that Dham.", path: ["☰ Menu", "Temple Store", "🚚 Send to Dhams"], href: "/temple/dhams" },
  { icon: "💰", title: "Returns and money", body: "Confirm the books a Dham sends back and the money it pays you.", path: ["☰ Menu", "Temple Store", "💰 Dham accounts"], href: "/temple/accounts" },
  { icon: "⚖️", title: "Tally with Dhams", body: "Check that your records and each Dham's records match.", path: ["☰ Menu", "Temple Store", "⚖️ Tally with Dhams"], href: "/temple/tally" },
  HELP,
];

const DARSHAN: TourStep[] = [
  { icon: "🙏", title: "Welcome, Darshan Sevak", body: "You can look at everything you were given access to, but you cannot change anything. Buttons that change data are hidden for you." },
  { icon: "📊", title: "Start from Home", body: "Home shows books, sales and money. Tap any number to see exactly what makes it up.", path: ["Bottom bar", "🏠 Home"], href: "/dashboard" },
  { icon: "📝", title: "Daily reports and money", body: "See every devotee's report and every hand-over of money.", path: ["Bottom bar", "📝 Reports"], href: "/reports" },
  { icon: "🔎", title: "Where every book is", body: "Shelf copies and copies with devotees, Dham by Dham.", path: ["☰ Menu", "Books", "🔎 Book Availability"], href: "/availability" },
  HELP,
];

export function stepsFor(u: { role: string; readOnly: boolean; isCentral: boolean; canDistribute: boolean; isCoSevak?: boolean }): TourStep[] {
  if (u.readOnly) return u.role === "devotee" ? [DARSHAN[0], DEVOTEE[1], HELP] : DARSHAN;
  if (u.role === "admin") return ADMIN;
  if (u.role === "manager") return MANAGER;
  if (u.role === "contact") return CONTACT;
  if (u.role === "temple_store") return TEMPLE_STORE;
  // Devotee: books, Central Store, outreach — whatever was given to them.
  if (u.canDistribute) return u.isCentral ? [...DEVOTEE.slice(0, -1), ...CENTRAL, HELP] : DEVOTEE;
  if (u.isCentral) return [{ icon: "🙏", title: "Hare Krishna! Welcome", body: "Each step below shows exactly where to tap. On a phone, the menu is the ☰ button at the top left." }, ...CENTRAL, HELP];
  return OUTREACH;
}
