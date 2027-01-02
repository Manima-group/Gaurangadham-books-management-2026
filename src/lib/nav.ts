import type { Role } from "./terms";

export type NavItem = { href: string; label: string; icon: string; mobile?: boolean; group?: string; short?: string; needs?: "availability" | "distribute" | "dhamSales" | "eventStalls"; /** open to a devotee whose registration is still pending */ outreach?: boolean };

/**
 * Menu items, grouped into short sections. The side menu shows one strip button per section and only the
 * pages of the open section, so no menu needs scrolling. Keep each section to about 8 pages at most.
 * Same destinations and the same per-role access as before — only the grouping.
 */
export const NAV: Record<Role, NavItem[]> = {
  viewer: [], // Darshan Sevak: signed in as role "admin" with readOnly, so the Chakra Sevak menu is used
  admin: [
    { href: "/dashboard", label: "Home", icon: "🏠", mobile: true, group: "Today" },
    { href: "/dham", label: "Dhams & Devotees", short: "Dhams", icon: "🛕", mobile: true, group: "Today" },
    { href: "/reports", label: "Daily Reports", short: "Reports", icon: "📝", mobile: true, group: "Today" },
    { href: "/money", label: "Collected Money", short: "Money", icon: "💰", mobile: true, group: "Today" },
    { href: "/closing", label: "Daily Closing", icon: "🔒", group: "Today" },
    { href: "/monitor", label: "All Dhams Overview", icon: "📊", group: "Overview" },
    { href: "/distribution", label: "Dham-wise Distribution", icon: "🏆", group: "Overview" },
    { href: "/stock", label: "Book Stock", short: "Stock", icon: "📦", group: "Books" },
    { href: "/availability", label: "Book Availability", icon: "🔎", group: "Books" },
    { href: "/transfers", label: "Books Transfer", icon: "🚚", group: "Books" },
    { href: "/stock/by-date", label: "Books by Date", icon: "📅", group: "Books" },
    { href: "/stock/received", label: "Books Received", icon: "📥", group: "Books" },
    { href: "/books", label: "Books & Prices", icon: "📚", group: "Books" },
    { href: "/stalls", label: "Shared Book Stall", icon: "🎪", group: "Stalls & Returns" },
    { href: "/events", label: "Event Stalls", icon: "🏕️", needs: "eventStalls", group: "Stalls & Returns" },
    { href: "/stock/sources", label: "Stock Sources", icon: "🏷️", group: "Books" },
    { href: "/returns", label: "End of Drive Returns", icon: "📦", group: "Stalls & Returns" },
    { href: "/contacts", label: "Outreach Contacts", icon: "📇", group: "Outreach" },
    { href: "/contacts/reports", label: "Outreach Reports", icon: "📈", group: "Outreach" },
    { href: "/people", label: "Sevaks & Devotees", icon: "👥", group: "People" },
    { href: "/people/requests", label: "Registration Requests", icon: "📝", group: "People" },
    { href: "/dham-settings", label: "Dham Settings", icon: "⚙️", group: "Setup" },
    { href: "/whatsapp-report", label: "WhatsApp Daily Report", icon: "📲", group: "Setup" },
    { href: "/sankalp", label: "Sankalp", icon: "🏆", group: "Today" },
    { href: "/dhams", label: "Manage Dhams", icon: "🗺️", group: "Setup" },
    { href: "/drives", label: "Distribution Drives", icon: "🚩", group: "Setup" },
    { href: "/setup", label: "Setup Progress", icon: "✅", group: "Setup" },
    { href: "/activity", label: "Activity History", icon: "🕘", group: "Overview" },
    { href: "/greetings", label: "Festival Greetings", icon: "🌸", group: "Setup" },
    { href: "/feedback", label: "App Feedback", icon: "⭐", group: "Setup" },
    { href: "/help-insights", label: "Help insights", icon: "💬", group: "Setup" },
    { href: "/workflow", label: "How It Works", icon: "🔄", group: "Setup" },
  ],
  manager: [
    { href: "/dashboard", label: "Home", icon: "🏠", mobile: true, group: "Today" },
    { href: "/dham", label: "My Dham & Devotees", short: "Devotees", icon: "🛕", mobile: true, group: "Today" },
    { href: "/reports", label: "Daily Reports", short: "Reports", icon: "📝", mobile: true, group: "Today" },
    { href: "/pending", label: "Pending Submissions", icon: "⏳", group: "Today" },
    { href: "/money", label: "Collected Money", short: "Money", icon: "💰", mobile: true, group: "Today" },
    { href: "/closing", label: "Daily Closing", icon: "🔒", group: "Today" },
    { href: "/distribution", label: "Who Distributed", icon: "🏆", group: "Today" },
    { href: "/stock", label: "Book Stock", short: "Stock", icon: "📦", group: "Stock" },
    { href: "/stock/by-date", label: "Books by Date", icon: "📅", group: "Stock" },
    { href: "/stock/received", label: "Books Received", icon: "📥", group: "Stock" },
    { href: "/stock/assign-devotees", label: "Assign Books", icon: "🤲", group: "Stock" },
    { href: "/availability", label: "Book Availability", icon: "🔎", group: "Stock" },
    { href: "/transfers", label: "Books Transfer", icon: "🚚", group: "Transfer & Stalls" },
    { href: "/stalls", label: "Shared Book Stall", icon: "🎪", group: "Transfer & Stalls" },
    { href: "/events", label: "Event Stalls", icon: "🏕️", needs: "eventStalls", group: "Transfer & Stalls" },
    { href: "/stock/sources", label: "Stock Sources", icon: "🏷️", group: "Stock" },
    { href: "/returns", label: "End of Drive Returns", icon: "📦", group: "Transfer & Stalls" },
    { href: "/contacts", label: "Outreach Contacts", icon: "📇", group: "Outreach" },
    { href: "/contacts/reports", label: "Outreach Reports", icon: "📈", group: "Outreach" },
    { href: "/my/sales", label: "My Sales", icon: "🛍️", group: "My Sales" },
    { href: "/my/books", label: "My Books", icon: "📚", group: "My Sales" },
    { href: "/transfers/send", label: "Send / Return Books", icon: "📤", group: "My Sales" },
    { href: "/my/history", label: "My Sales & History", icon: "🕘", group: "My Sales" },
    { href: "/my/money", label: "My Money", icon: "💰", group: "My Sales" },
    { href: "/my/reports", label: "My Reports", icon: "🗂️", group: "My Sales" },
    { href: "/people", label: "My Devotees & Co-Sevaks", icon: "👥", group: "People & Settings" },
    { href: "/people/requests", label: "Registration Requests", icon: "📝", group: "People & Settings" },
    { href: "/dham-settings", label: "Dham Settings", icon: "⚙️", group: "People & Settings" },
    { href: "/sankalp", label: "Sankalp", icon: "🏆", group: "Today" },
    { href: "/activity", label: "Activity History", icon: "🕘", group: "People & Settings" },
    { href: "/workflow", label: "How It Works", icon: "🔄", group: "People & Settings" },
  ],
  devotee: [
    { href: "/dashboard", label: "Home", icon: "🏠", mobile: true, group: "Today" },
    { href: "/my/sales", label: "Today's Sales", short: "Sales", icon: "📝", mobile: true, needs: "distribute", group: "Today" },
    { href: "/my/books", label: "My Books", short: "Books", icon: "📚", mobile: true, needs: "distribute", group: "Today" },
    { href: "/my/money", label: "Submit Money", short: "Money", icon: "💰", mobile: true, needs: "distribute", group: "Today" },
    { href: "/my/reports", label: "My Reports", short: "Reports", icon: "🗂️", mobile: true, needs: "distribute", group: "Today" },
    { href: "/my/history", label: "Sales & History", icon: "🕘", needs: "distribute", group: "Today" },
    { href: "/stalls", label: "Shared Book Stall", icon: "🎪", needs: "distribute", group: "Books & Stalls" },
    { href: "/events", label: "My Event Stall", icon: "🏕️", needs: "eventStalls", group: "Books & Stalls" },
    { href: "/transfers", label: "Books Transfer", icon: "🚚", needs: "distribute", group: "Books & Stalls" },
    { href: "/transfers/send", label: "Send Books", icon: "📤", needs: "distribute", group: "Books & Stalls" },
    { href: "/availability", label: "Book Availability", icon: "🔎", needs: "availability", group: "Books & Stalls" },
    { href: "/dham-sales", label: "Dham Sales", icon: "📊", needs: "dhamSales", group: "Today" },
    { href: "/contacts/new", label: "Collect Contacts", short: "Outreach", icon: "➕", outreach: true, group: "Outreach" },
    { href: "/contacts/mine", label: "My Contacts", short: "Contacts", icon: "📇", outreach: true, group: "Outreach" },
  ],
  // Temple Store Sevak: its own menu is built in navFor (Temple Store + contact collection).
  temple_store: [{ href: "/dashboard", label: "Home", icon: "🏠", mobile: true }],
  // Contact Collection Sevak: outreach only — nothing about books, stock or money.
  contact: [
    { href: "/dashboard", label: "Dashboard", icon: "🏠", mobile: true },
    { href: "/contacts/new", label: "Add Contact", short: "Add", icon: "➕", mobile: true },
    { href: "/contacts/mine", label: "My Contacts", icon: "📇", mobile: true },
    { href: "/account", label: "Profile", icon: "👤", mobile: true },
  ],
};

/** Menu for this person: items needing an access grant show only when a Chakra Sevak gave it. */
export function navFor(u: { role: Role; canSeeAvailability: boolean; approvalStatus: string; canDistribute: boolean; canViewDhamSales: boolean; isCentral?: boolean; eventStalls?: boolean; templeSale?: boolean; templeDham?: boolean; templeOn?: boolean; isTempleStore?: boolean; templeStoreOnly?: boolean }): NavItem[] {
  // Awaiting approval: Home and outreach (contact collection) only. Rejected: Home only.
  // The account link is always in the menu footer.
  if (u.approvalStatus !== "approved")
    return NAV[u.role].filter((i) => i.href === "/dashboard" || (u.approvalStatus === "pending" && u.role === "devotee" && i.outreach));
  // Temple Store Sevak (its own role): only the Temple Store and contact collection.
  if (u.templeStoreOnly)
    return [
      { href: "/dashboard", label: "Home", icon: "🏠", mobile: true, group: "Today" },
      { href: "/temple", label: "Temple Store", short: "Temple", icon: "🛕", mobile: true, group: "Temple Store" },
      { href: "/temple/dhams", label: "Send to Dhams", icon: "🚚", group: "Temple Store" },
      { href: "/temple/accounts", label: "Dham accounts", icon: "💰", group: "Temple Store" },
      { href: "/temple/tally", label: "Tally with Dhams", icon: "⚖️", group: "Temple Store" },
      { href: "/temple/import", label: "Import past sends", icon: "📥", group: "Temple Store" },
      ...NAV.devotee.filter((i) => i.outreach).map((i) => ({ ...i, mobile: true })),
    ];
  const items = NAV[u.role].filter(
    (i) =>
      (i.needs !== "availability" || u.canSeeAvailability) &&
      (i.needs !== "distribute" || u.canDistribute) &&
      (i.needs !== "dhamSales" || u.canViewDhamSales) &&
      (i.needs !== "eventStalls" || (!!u.eventStalls && u.canDistribute)),
  );
  // Central Store Sevak (any role) and Chakra Sevak: Central Store section.
  if (u.isCentral)
    items.push(
      { href: "/central", label: "Central Store", short: "Central", icon: "🏬", group: "Central Store", mobile: u.role === "devotee" && !u.canDistribute },
      { href: "/stock/receive", label: "Receive into Central", icon: "📥", group: "Central Store" },
      { href: "/returns", label: "Returns to Central", icon: "📦", group: "Central Store" },
    );
  // Temple sale: behind the app, Dham and person switches (all OFF by default). Chakra Sevak always (to switch it on).
  const temple = { href: "/temple", label: "Temple sale", icon: "🛕" };
  if (u.role !== "admin" && u.isTempleStore) items.push({ href: "/temple", label: "Temple Store", icon: "🛕", group: "Temple Store", mobile: u.role === "devotee" && !u.canDistribute });
  if (u.role !== "admin" && u.isTempleStore) items.push({ href: "/temple/dhams", label: "Send to Dhams", icon: "🚚", group: "Temple Store" }, { href: "/temple/accounts", label: "Dham accounts", icon: "💰", group: "Temple Store" }, { href: "/temple/tally", label: "Tally with Dhams", icon: "⚖️", group: "Temple Store" }, { href: "/temple/import", label: "Import past sends", icon: "📥", group: "Temple Store" });
  if (u.role === "admin") items.push({ href: "/temple/dhams", label: "Temple Store → Dhams", icon: "🚚", group: "Stalls & Returns" }, { href: "/temple/accounts", label: "Temple Store accounts", icon: "💰", group: "Stalls & Returns" }, { href: "/temple/tally", label: "Temple Store tally", icon: "⚖️", group: "Stalls & Returns" });
  if (u.role === "manager") items.push({ href: "/temple/from-store", label: "Books from Temple Store", icon: "🛕", group: "Stock" }, { href: "/temple/tally", label: "Tally with Temple Store", icon: "⚖️", group: "Stock" });
  if (u.role === "admin") items.push({ ...temple, group: "Stalls & Returns" });
  else if (u.role === "manager" && (u.templeSale || u.templeDham)) items.push({ ...temple, group: "Transfer & Stalls" });
  else if (u.role === "devotee" && u.templeSale) items.push({ ...temple, group: "Books & Stalls" });
  if (u.role === "manager") items.push({ href: "/central/request", label: "Books from Central", icon: "🚚", group: "Stock" });
  return items.filter((i, k) => items.findIndex((j) => j.href === i.href) === k);
}

/** Menu sections: short label for the side strip, its line icon (see SectionIcon in components/nav.tsx) and its place in the strip. */
export const SECTIONS: Record<string, { short?: string; icon: string; order: number }> = {
  Today: { icon: "today", order: 0 },
  Overview: { icon: "overview", order: 1 },
  Books: { icon: "books", order: 2 },
  Stock: { icon: "books", order: 2 },
  "Transfer & Stalls": { short: "Transfer", icon: "move", order: 3 },
  "Books & Stalls": { short: "Books", icon: "move", order: 3 },
  "Stalls & Returns": { short: "Stalls", icon: "stalls", order: 3 },
  "My Sales": { icon: "mine", order: 4 },
  "Central Store": { short: "Central", icon: "central", order: 5 },
  "Temple Store": { short: "Temple", icon: "central", order: 5 },
  Outreach: { icon: "outreach", order: 6 },
  People: { icon: "people", order: 7 },
  "People & Settings": { short: "People", icon: "people", order: 7 },
  Setup: { icon: "setup", order: 8 },
};

const PROFILE: NavItem = { href: "/account", label: "Profile", icon: "👤", mobile: true };

/**
 * Mobile bottom bar — at most 5 icons, most-used first, from what this person may open.
 * Devotees: pending → Home, Outreach, Contacts, Profile. With Book Distribution → Home, Sales, Books, Money,
 * then Outreach. Without it → Home, Outreach, Contacts, Dham Sales (if given), Profile. Everything else stays in the ☰ menu.
 */
export function bottomNavFor(u: Parameters<typeof navFor>[0]): NavItem[] {
  const items = navFor(u);
  if (u.role !== "devotee") return items.filter((i) => i.mobile).slice(0, 5);
  const by = (href: string) => items.find((i) => i.href === href);
  const order = u.approvalStatus === "approved" && u.canDistribute
    ? ["/dashboard", "/my/sales", "/my/books", "/my/money", "/contacts/new"]
    : ["/dashboard", "/temple", "/central", "/contacts/new", "/contacts/mine", "/dham-sales"];
  const list = order.map(by).filter((i): i is NavItem => !!i);
  if (!(u.approvalStatus === "approved" && u.canDistribute)) list.push(PROFILE);
  return list.slice(0, 5).map((i) => ({ ...i, mobile: true }));
}
