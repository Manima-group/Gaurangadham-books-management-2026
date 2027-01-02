import "server-only";
import type { AppUser } from "@/lib/session";
import type { HelpRole, HelpTopic } from "./types";

/**
 * The help chat's topic library. Every answer is written here in advance: no AI.
 * `r` = which roles get the topic ("all" = everyone). `need` = a grant the person must have.
 * Only the topics a person may see are sent to their phone (topicsFor), never the whole list.
 * Paths must be real pages; tests/help.test.ts checks every `go` path against the app folder.
 */
type Need = "dist" | "avail" | "dhamSales" | "stalls";
type Def = HelpTopic & { r: "all" | HelpRole[]; need?: Need };

const T: Def[] = [
  /* ---------------- everyone ---------------- */
  { id: "changes", r: "all", lv: "words", t: "What does \"Changes Required\" mean?", k: "changes required sent back rejected correction meaning status fix",
    a: ["The Sector Sevak found something to fix. The report shows their note.", "Open the report, correct it and send it again. Nothing is lost."], go: ["Open My Reports", "/my/reports"] },
  { id: "onway", r: "all", lv: "words", t: "What does \"On the way\" mean?", k: "on the way transit batch meaning onway status coming",
    a: ["Central has sent the books, but the Dham's Sector Sevak has not yet confirmed they arrived.", "Until then they count in neither Central nor the Dham, so the totals still add up."] },
  { id: "transfer-vs-given", r: "all", lv: "words", t: "Books Transfer or Given to devotee: what's the difference?", k: "transfer given difference meaning assign",
    a: ["**Books Transfer** moves books between people or places: request, send, then receive.", "**Given to devotee** is a direct hand-out by the Sector Sevak from the Dham's stock."] },
  { id: "reviewed", r: "all", lv: "words", t: "What does \"Being Reviewed\" mean?", k: "being reviewed submitted waiting meaning status",
    a: ["The report was sent and the Sector Sevak has not checked it yet. Book stock changes once it is approved."] },
  { id: "install", r: "all", lv: "basic", t: "How do I install the app on my phone?", k: "install app phone home screen download apk add icon",
    steps: ["Open **books.manima.co.in** in Chrome (Safari on iPhone).", "Tap the menu (three dots, or Share on iPhone), then **Install app** or **Add to Home screen**.", "The app icon appears with your other apps."] },
  { id: "offline", r: "all", lv: "basic", t: "Can I use the app without internet?", k: "offline internet signal network no data",
    a: ["Yes for entering sales: they are kept on your phone and sent when the signal comes back.", "Live numbers in this help need internet."] },
  { id: "about-bot", r: "all", lv: "basic", t: "What can this help do?", k: "hello hi hey namaste hare krishna who you understand able bot chatbot assistant talk help working use",
    a: ["Hare Krishna! I answer questions about this app from a fixed list, in English. Type 2 or 3 words, like **enter sales**, **my money** or **download report**, or tap a topic. Suggestions appear while you type.", "If I can't answer, I'll show you who to ask."] },
  { id: "notif", r: "all", lv: "basic", t: "How do I turn on notifications?", k: "notification notify alert popup bell",
    a: ["Open **Notifications** (the bell at the top) and switch on phone pop-ups. Allow them when your phone asks."], go: ["Open Notifications", "/notifications"] },
  { id: "login", r: "all", lv: "basic", t: "I can't log in", k: "password login log logged forgot sign cant open locked",
    a: ["Check the phone number you log in with. If it still fails, your Sector Sevak or the Chakra Sevak can help you get back in."], next: ["manima"] },
  { id: "version", r: "all", lv: "basic", t: "Which app version do I have?", k: "version update latest build new",
    a: ["Open the side menu: the version is at the bottom, under the Manima box. Pull the page down to get the newest one."] },
  { id: "voice", r: "all", lv: "basic", t: "Can I speak instead of typing?", k: "voice speak talk mic microphone listen audio read aloud sound",
    a: ["Yes. Tap the **mic** and say 2 or 3 words in English, like \"money to submit\".", "Tap the **speaker** at the top to hear answers read aloud. Both use your phone's own voice features and are free."] },
  { id: "manima", r: "all", lv: "basic", t: "Talk to the app team (Manima)", k: "manima team support developer contact app problem bug error srikanth sainaveen", special: "contact" },

  /* ---------------- devotee ---------------- */
  { id: "ask", r: ["dev"], lv: "basic", t: "Ask my Sector Sevak", k: "ask sevak sector contact message whatsapp", special: "ask" },
  { id: "sevak-live", r: ["dev"], lv: "numbers", t: "Who is my Sector Sevak?", k: "who sevak sector my incharge leader", live: "sevak", next: ["ask"] },
  { id: "sales-enter", r: ["dev"], need: "dist", lv: "basic", doing: true, pg: ["/my/sales", "/dashboard"], t: "How do I enter today's sales?", k: "enter sales today add sold book entry submit",
    steps: ["Open **Today's Sales**.", "Add where you went, then pick each book and how many you gave.", "Enter the money received and tap **Submit Today's Sales**."], a: ["Your Sector Sevak then checks and approves it."],
    go: ["Open Today's Sales", "/my/sales"], next: ["sales-missed", "week-live"] },
  { id: "sales-missed", r: ["dev"], need: "dist", lv: "advanced", doing: true, pg: ["/my/sales"], t: "I forgot to enter a past day", k: "forgot past day missed yesterday old date previous backdate",
    a: ["On **Today's Sales**, tap the date at the top and pick the day. You can go back up to 15 days.", "Older than that: ask your Sector Sevak, who can add it for you."], go: ["Open Today's Sales", "/my/sales"], next: ["ask"] },
  { id: "money-submit", r: ["dev"], need: "dist", lv: "basic", doing: true, pg: ["/my/money", "/dashboard"], t: "How do I submit money?", k: "submit money pay give cash upi deposit hand",
    steps: ["Open **Submit Money**.", "Enter the amount and choose cash, UPI or bank.", "Tap **Submit Money**. Your Sector Sevak confirms when they receive it."], go: ["Open Submit Money", "/my/money"], next: ["due-live"] },
  { id: "books-live", r: ["dev"], need: "dist", lv: "numbers", pg: ["/my/books", "/dashboard"], t: "How many books do I have?", k: "how many books have left with me stock hold", live: "books", go: ["Open My Books", "/my/books"], next: ["count-flow"] },
  { id: "due-live", r: ["dev"], need: "dist", lv: "numbers", pg: ["/my/money", "/dashboard"], t: "How much money do I still have to submit?", k: "money pending due still submit many have balance owe give", live: "due", go: ["Submit money now", "/my/money"], next: ["money-flow"] },
  { id: "report-live", r: ["dev"], need: "dist", lv: "numbers", pg: ["/my/reports", "/dashboard"], t: "Is my report approved?", k: "report approve status accepted check", live: "report", go: ["Open My Reports", "/my/reports"], next: ["changes"] },
  { id: "yday-live", r: ["dev"], need: "dist", lv: "numbers", pg: ["/dashboard", "/my/history"], t: "How many books did I sell yesterday?", k: "yesterday sales sold previous day last day my", live: "yesterday", next: ["sales-missed"] },
  { id: "week-live", r: ["dev"], need: "dist", lv: "numbers", pg: ["/dashboard", "/my/history"], t: "How many books did I sell?", k: "how many sold sales my total week today count", live: "week", go: ["Open Sales & History", "/my/history"] },
  { id: "price", r: ["dev", "sec"], lv: "basic", t: "What is the price of a book?", k: "price rate cost mrp gita bhagavatam",
    a: ["Tap **Prices** at the top of the screen. Search by name in English, Telugu or Hindi.", "If your Dham has its own selling price, the list shows it."] },
  { id: "send-books", r: ["dev"], need: "dist", lv: "basic", doing: true, pg: ["/transfers", "/my/books"], t: "How do I send or return books?", k: "send return books back give transfer",
    steps: ["Open **Send Books**.", "Choose who gets them and which books.", "Tap **Send Books**. They confirm when they receive them."], go: ["Open Send Books", "/transfers/send"] },
  { id: "request-books", r: ["dev"], need: "dist", lv: "basic", doing: true, pg: ["/transfers", "/my/books"], t: "How do I get more books?", k: "more books request need get new stock",
    a: ["Open **Books Transfer** and tap **Request Books**. Pick the books and send the request. Your Sector Sevak approves and sends them."], go: ["Open Books Transfer", "/transfers"] },
  { id: "stall", r: ["dev", "sec"], lv: "words", t: "What is a Shared Book Stall?", k: "stall shared book table meaning",
    a: ["One table of books run by several devotees together. Sales are entered on the stall, and its books and money are counted together."], go: ["Open Shared Book Stall", "/stalls"] },
  { id: "event", r: ["dev", "sec"], need: "stalls", lv: "advanced", t: "How does an Event Stall work?", k: "event stall team festival camp",
    a: ["For an event, devotees work in teams at stalls. Each stall's sales are entered on the stall, separate from daily sales."], go: ["Open Event Stalls", "/events"] },
  { id: "avail", r: ["dev"], need: "avail", lv: "advanced", t: "Who has a book I need?", k: "who has book available availability find where",
    a: ["Open **Book Availability** and search the book. It shows who holds it, so you can request it."], go: ["Open Book Availability", "/availability"] },
  { id: "dhamsales-live", r: ["dev"], need: "dhamSales", lv: "numbers", t: "How is my Dham doing?", k: "dham total sales team doing all how", live: "dhamSales", go: ["Open Dham Sales", "/dham-sales"] },
  { id: "count-flow", r: ["dev"], need: "dist", lv: "fix", pg: ["/my/books"], t: "My book count looks wrong", k: "wrong count mismatch books missing less numbers incorrect",
    flow: { q: "Did you enter all of today's sales?", no: { end: "Open **Today's Sales** and enter them. Your book count goes down once the sale is saved.", go: ["Open Today's Sales", "/my/sales"] },
      yes: { q: "Was any report marked \"Changes Required\"?", yes: { end: "Open that report. It shows the Sector Sevak's note. Fix it and send it again.", go: ["Open My Reports", "/my/reports"] },
        no: { q: "Did anyone give or take books from you recently?", yes: { end: "Open **My Books**. Each book shows what was given, sent, sold and returned.", go: ["Open My Books", "/my/books"] },
          no: { end: "Your Sector Sevak can check your stock history with you.", ask: true } } } } },
  { id: "money-flow", r: ["dev"], need: "dist", lv: "fix", pg: ["/my/money"], t: "My money total doesn't match", k: "money wrong mismatch total not matching extra less",
    flow: { q: "Did you submit money in the last 2 days?",
      yes: { q: "Has your Sector Sevak confirmed it?", no: { end: "It counts once they confirm receipt. It shows as waiting on **Submit Money**.", go: ["Open Submit Money", "/my/money"] },
        yes: { end: "Check each day on **Sales & History**. A sale with a wrong amount changes the total.", go: ["Open Sales & History", "/my/history"] } },
      no: { q: "Do all your sales show the right money?", yes: { end: "Your Sector Sevak can compare your sales and money with you.", ask: true }, no: { end: "Correct the sale's money on **My Reports** and send it again.", go: ["Open My Reports", "/my/reports"] } } } },
  { id: "wrongbook-dev", r: ["dev"], need: "dist", lv: "fix", t: "I entered the wrong book", k: "wrong book entered mistake changed swap",
    flow: { q: "Has your Sector Sevak approved that day's report?", no: { end: "Open the report, change the book and send it again.", go: ["Open My Reports", "/my/reports"] },
      yes: { end: "Ask your Sector Sevak to tap **Correct this report**. It comes back to you to fix.", ask: true } } },
  { id: "dl-sales", r: ["dev"], need: "dist", lv: "download", pg: ["/my/history", "/my/reports"], t: "Download my sales", k: "download sales pdf excel sheet export print my history reports", dl: { kind: "my-sales", label: "My sales" } },
  { id: "dl-books", r: ["dev"], need: "dist", lv: "download", pg: ["/my/books"], t: "Download my books list", k: "download books list pdf excel stock print", dl: { kind: "my-books", label: "My books" } },

  /* ---------------- Sector Sevak / Co-Sevak ---------------- */
  { id: "approve", r: ["sec"], lv: "basic", doing: true, pg: ["/reports", "/dashboard", "/pending"], t: "How do I approve a daily report?", k: "approve report review accept daily check",
    steps: ["Open **Daily Reports** and tap the report.", "Tap **Review Report** and check the books and money.", "Tap **Approve**, or **Send Back for Correction** with a note."], go: ["Open Daily Reports", "/reports"], next: ["waiting-live"] },
  { id: "give", r: ["sec"], lv: "basic", doing: true, pg: ["/stock/assign-devotees", "/dashboard"], t: "How do I give books to a devotee?", k: "give books devotee assign hand issue",
    a: ["Open **Assign Books**, pick the devotee, enter the books and save. It shows as **Given to devotee** in their books."], go: ["Open Assign Books", "/stock/assign-devotees"] },
  { id: "takeback", r: ["sec"], lv: "basic", doing: true, pg: ["/stock/assign-devotees", "/stock"], t: "How do I take books back from a devotee?", k: "take back books return devotee collect",
    a: ["Open **Take Back**, pick the devotee and the books, and save."], go: ["Open Take Back", "/stock/take-back"] },
  { id: "receive-central", r: ["sec"], lv: "basic", doing: true, pg: ["/transfers", "/dashboard"], t: "How do I confirm books from Central arrived?", k: "confirm receive central arrived received batch came",
    a: ["Open **Books from Central**, find the batch marked **On the way**, count the books and tap **Confirm Receipt**. If something is short, enter the difference."], go: ["Open Books from Central", "/central/request"] },
  { id: "waiting-live", r: ["sec"], lv: "numbers", pg: ["/dashboard", "/reports", "/pending"], t: "What is waiting for me?", k: "waiting pending reports review todo", live: "waiting", go: ["Open Daily Reports", "/reports?status=submitted"] },
  { id: "notin-live", r: ["sec"], lv: "numbers", pg: ["/money", "/dashboard", "/pending"], t: "How much money is not handed in yet?", k: "money not handed pending collected due devotees", live: "notIn", go: ["Open Pending Submissions", "/pending"] },
  { id: "onway-live", r: ["sec"], lv: "numbers", pg: ["/transfers", "/dashboard"], t: "Books on the way to my Dham", k: "on the way books coming central batch", live: "onway", go: ["Open Books from Central", "/central/request"] },
  { id: "dham-live", r: ["sec"], lv: "numbers", pg: ["/dashboard"], t: "How is my Dham doing today?", k: "dham today sales total how doing", live: "dham" },
  { id: "add-devotee", r: ["sec"], lv: "basic", doing: true, pg: ["/people", "/people/requests"], t: "How do I add a new devotee?", k: "add new devotee register join qr registration",
    a: ["Share your Dham's registration QR. New devotees appear in **Registration Requests** for you to approve. Or tap **Add a devotee** on your devotees page."], go: ["Open Registration Requests", "/people/requests"], next: ["qr"] },
  { id: "qr", r: ["sec"], lv: "advanced", doing: true, t: "Why can't I make a new QR?", k: "qr new code cannot make create",
    a: ["Each Dham has only one active registration QR. Turn the old one off first, then make the new one."] },
  { id: "dev2dev", r: ["sec"], lv: "advanced", doing: true, t: "Move books from one devotee to another", k: "move books devotee another between swap shift one",
    steps: ["Open **Books Transfer** and tap **Request Books**.", "Receiver: the devotee who needs them. Source: the devotee who has them.", "You can approve, send and confirm received yourself."], go: ["Open Books Transfer", "/transfers"] },
  { id: "missed-for", r: ["sec"], lv: "advanced", doing: true, pg: ["/reports"], t: "Add a missed day for a devotee", k: "missed day devotee add past sales old forgot",
    a: ["On **Daily Reports**, tap **Add missed sales for a devotee**. Pick the devotee and the day, then enter the sales. It is saved as approved and the devotee is told."], go: ["Add missed sales", "/reports/add"] },
  { id: "closing", r: ["sec"], lv: "words", t: "What is Daily Closing?", k: "closing daily close end day",
    a: ["At the end of the day you check that the Dham's books and money add up, then close the day."], go: ["Open Daily Closing", "/closing"] },
  { id: "cosevak", r: ["sec"], lv: "advanced", doing: true, pg: ["/people"], t: "How do I add a Co-Sevak?", k: "co sevak cosevak helper add assistant",
    a: ["Open **My Devotees & Co-Sevaks**, open the person and change **Works as** to Co-Sevak. They get the same screens as you. Only choose someone you trust."], go: ["Open My Devotees", "/people"] },
  { id: "dhamprices", r: ["sec"], lv: "advanced", doing: true, t: "How do I set my Dham's own prices?", k: "dham price own set change rate",
    a: ["Open **Dham Settings** and set the selling price per book. Past sales keep the price they were sold at."], go: ["Open Dham Settings", "/dham-settings"] },
  { id: "wrongbook-sec", r: ["sec"], lv: "fix", t: "A devotee was given the wrong book", k: "wrong book given devotee mistake swap",
    flow: { q: "Was the wrong book already reported as sold?",
      yes: { end: "1. Open the report and tap **Correct this report**. 2. In Stock history, undo the **Given to devotee**. 3. Give the right book; the devotee edits and sends the report again.", go: ["Open Daily Reports", "/reports"] },
      no: { end: "Use **Take Back** for the wrong book, then give the right one in **Assign Books**.", go: ["Open Take Back", "/stock/take-back"] } } },
  { id: "transfer-flow", r: ["sec", "dev"], lv: "fix", pg: ["/transfers"], t: "A transfer has not arrived", k: "transfer not arrived received missing late",
    flow: { q: "Does it show \"On the way\" or \"Sent\"?",
      yes: { q: "Has it been more than 3 days?", yes: { end: "Ask the sender to check. If books are short, the receiver enters the difference when confirming.", ask: true },
        no: { end: "Books usually take 1 to 3 days. The receiver confirms when they come.", go: ["Open Books Transfer", "/transfers"] } },
      no: { end: "It may still be waiting for approval. Open **Books Transfer** to see which step it is on.", go: ["Open Books Transfer", "/transfers"] } } },
  { id: "dl-report", r: ["sec"], lv: "download", pg: ["/reports", "/dashboard"], t: "Download my Dham's daily reports", k: "download report reports dham daily pdf excel export print", dl: { kind: "reports", label: "Daily Sales Reports" } },
  { id: "dl-money", r: ["sec"], lv: "download", pg: ["/money"], t: "Download collected money", k: "download money collected pdf excel export", dl: { kind: "money", label: "Collected money" } },
  { id: "bydate", r: ["sec", "chk"], lv: "basic", pg: ["/stock/by-date", "/stock"], t: "Which devotee took which books, and when?", k: "devotee took taken given books date when who whom register list by date",
    a: ["Open **Books by Date**. Dates are on the left and devotees are across the top. Pick the dates, a devotee or a book, then download the table as Excel or PDF."], go: ["Open Books by Date", "/stock/by-date"] },
  { id: "dl-bydate", r: ["sec"], lv: "download", pg: ["/stock/by-date", "/stock"], t: "Download books given to each devotee by date", k: "download books given devotee date taken sold returned pdf excel export", dl: { kind: "books-by-date", label: "Books by Date, all devotees and all dates" } },
  { id: "received", r: ["sec", "chk"], lv: "basic", pg: ["/stock/received", "/stock"], t: "What did the Dham receive, and when?", k: "received dham installment instalment date",
    a: ["Open **Books Received**. It lists each installment with its date, where it came from and the copies. Tap **From Temple Store** to see only those, then download the list as Excel or PDF."], go: ["Open Books Received", "/stock/received"] },
  { id: "dl-received", r: ["sec"], lv: "download", pg: ["/stock/received", "/temple/from-store", "/stock"], t: "Download books received by my Dham", k: "download received dham installment instalment pdf excel export", dl: { kind: "books-received", label: "Books Received, every installment" } },
  { id: "dl-stock", r: ["sec"], lv: "download", pg: ["/stock"], t: "Download book stock", k: "download stock books pdf excel export", dl: { kind: "stock", label: "Book stock" } },

  /* ---------------- Central Store Sevak ---------------- */
  { id: "receive-into", r: ["cen"], lv: "basic", doing: true, pg: ["/stock/receive", "/central"], t: "How do I receive books into Central?", k: "receive central entry add stock new books arrived",
    a: ["Open **Receive into Central**, choose the source, enter each book and count, and save. Each entry shows in the entry history with your name."], go: ["Open Receive into Central", "/stock/receive"] },
  { id: "undo-entry", r: ["cen"], lv: "fix", doing: true, pg: ["/stock/history"], t: "How do I undo a wrong Central entry?", k: "undo wrong entry mistake delete central",
    a: ["Open the Central entry history, find the entry and tap **Undo**. Then enter it again correctly. You can undo your own receipts."], go: ["Open entry history", "/stock/history?dham=central"] },
  { id: "send-dham", r: ["cen"], lv: "basic", doing: true, pg: ["/central"], t: "How do I send books to a Dham?", k: "send dham books dispatch",
    a: ["On **Central Store**, open the Dham's request, check the books and tap **Send to Dham**. It shows **On the way** until the Dham confirms."], go: ["Open Central Store", "/central"] },
  { id: "left-live", r: ["cen", "chk"], lv: "numbers", pg: ["/central"], t: "How many books are left in Central?", k: "left central stock remaining books balance", live: "left", go: ["Open Central Store", "/central/stock"] },
  { id: "mine-live", r: ["cen"], lv: "numbers", pg: ["/stock/history", "/central"], t: "My Central entries today", k: "my entries today entered", live: "mine" },
  { id: "unconf-live", r: ["cen", "chk"], lv: "numbers", pg: ["/central"], t: "Batches not yet confirmed by Dhams", k: "not confirmed batches pending dham on the way", live: "unconf" },
  { id: "returns", r: ["cen", "sec"], lv: "advanced", pg: ["/returns"], t: "How do end of drive returns work?", k: "return end drive central back finish",
    a: ["At the end of a drive, Dhams send unsold books back. Central counts them and confirms on **End of Drive Returns**."], go: ["Open Returns", "/returns"] },
  { id: "dl-returns", r: ["cen"], lv: "download", pg: ["/returns"], t: "Download end of drive returns", k: "download returns end drive pdf excel export", dl: { kind: "returns", label: "End of Drive Returns" } },

  /* ---------------- Chakra Sevak ---------------- */
  { id: "norep-live", r: ["chk"], lv: "numbers", pg: ["/dashboard", "/monitor"], t: "Which Dhams have not reported today?", k: "dhams not reported today missing report", live: "noRep", go: ["Open All Dhams Overview", "/monitor"] },
  { id: "regs-live", r: ["chk"], lv: "numbers", pg: ["/people/requests", "/dashboard"], t: "Pending registrations", k: "pending registrations requests new join devotees approve", live: "regs", go: ["Open Registration Requests", "/people/requests"] },
  { id: "today-all-live", r: ["chk"], lv: "numbers", pg: ["/dashboard", "/monitor", "/distribution"], t: "Today's sales in all Dhams", k: "sales today sold total all dhams distribution value many", live: "todayAll", go: ["Open Dham-wise Distribution", "/distribution"] },
  { id: "top-live", r: ["chk"], lv: "numbers", pg: ["/dashboard", "/monitor", "/distribution"], t: "Top Dhams this week", k: "top dham best week rank sales sold", live: "top", go: ["Open Dham-wise Distribution", "/distribution"] },
  { id: "chk-money", r: ["chk"], lv: "basic", t: "Collected money from all Dhams", k: "money collected cash submitted amount paisa all dhams", a: ["**Collected Money** shows the money each Dham's Sector Sevak has received and submitted."], go: ["Open Collected Money", "/money"] },
  { id: "chk-reports", r: ["chk"], lv: "basic", t: "Daily sales reports of all Dhams", k: "reports daily sales approved all dhams see", a: ["**Daily Reports** lists every Dham's daily sales reports and their status."], go: ["Open Daily Reports", "/reports"] },
  { id: "chk-stock", r: ["chk"], lv: "basic", t: "Book stock in every Dham", k: "stock books dham holding where", a: ["**Book Stock** shows books held in Central, each Dham and on the way. The totals add up."], go: ["Open Book Stock", "/stock"] },
  { id: "chk-avail", r: ["chk"], lv: "basic", t: "Where is a book available?", k: "availability available find which dham book have", a: ["**Book Availability** shows which Dham or devotee has a book right now."], go: ["Open Book Availability", "/availability"] },
  { id: "chk-books", r: ["chk"], lv: "basic", t: "Add a book or change a price", k: "books price add new edit change rate list", a: ["Open **Books & Prices**. Add a book, or edit its price. Past sales keep the price they were sold at."], go: ["Open Books & Prices", "/books"] },
  { id: "chk-people", r: ["chk"], lv: "basic", t: "Find a Sevak or devotee", k: "people devotees sevaks find search person list", a: ["**Sevaks & Devotees** lists everyone. Search by name or phone."], go: ["Open Sevaks & Devotees", "/people"] },
  { id: "chk-closing", r: ["chk"], lv: "basic", t: "Daily closing of all Dhams", k: "closing close day lock daily", a: ["**Daily Closing** shows which Dhams have closed the day."], go: ["Open Daily Closing", "/closing"] },
  { id: "chk-sankalp", r: ["chk"], lv: "basic", t: "Sankalp targets", k: "sankalp target goal promise", a: ["**Sankalp** shows each Dham's target and how far they have reached."], go: ["Open Sankalp", "/sankalp"] },
  { id: "chk-transfers", r: ["chk"], lv: "basic", t: "Books moving between Dhams", k: "transfer transfers move send between dhams", a: ["**Books Transfer** shows every transfer between Dhams and its status."], go: ["Open Books Transfer", "/transfers"] },
  { id: "chk-activity", r: ["chk"], lv: "basic", t: "Who did what (activity)", k: "activity history who changed did", a: ["**Activity History** shows every change, who made it and when."], go: ["Open Activity History", "/activity"] },
  { id: "sec-stock", r: ["sec"], lv: "basic", t: "Book stock in my Dham", k: "stock books dham holding left balance", a: ["**Book Stock** shows the books your Dham holds, what each devotee has and what is on the way."], go: ["Open Book Stock", "/stock"] },
  { id: "sec-money", r: ["sec"], lv: "basic", t: "Money collected in my Dham", k: "money collected cash submitted amount paisa received", a: ["**Collected Money** shows the money devotees have submitted to you, and what you passed on."], go: ["Open Collected Money", "/money"] },
  { id: "yday-all-live", r: ["chk"], lv: "numbers", pg: ["/dashboard", "/distribution"], t: "Yesterday's sales in all Dhams", k: "yesterday sales sold previous day last day all dhams", live: "yesterday", go: ["Open Dham-wise Distribution", "/distribution"] },
  { id: "yday-dham-live", r: ["sec"], lv: "numbers", pg: ["/dashboard", "/reports"], t: "My Dham's sales yesterday", k: "yesterday sales sold previous day last day dham", live: "yesterday", go: ["Open Daily Reports", "/reports"] },
  { id: "add-dham", r: ["chk"], lv: "basic", doing: true, pg: ["/dhams"], t: "How do I add a Dham?", k: "add dham new create", a: ["Open **Manage Dhams**, add the Dham, then link its Sector Sevak."], go: ["Open Manage Dhams", "/dhams"] },
  { id: "give-avail", r: ["chk"], lv: "advanced", doing: true, t: "How do I give Book Availability access?", k: "availability access grant permission give",
    a: ["Open **Sevaks & Devotees**, open the person and switch on **Book Availability**. Devotees also need Book Distribution on."], go: ["Open Sevaks & Devotees", "/people"] },
  { id: "wa-report", r: ["chk"], lv: "advanced", doing: true, pg: ["/whatsapp-report"], t: "How do I set the WhatsApp daily report?", k: "whatsapp report daily send time recipients",
    a: ["Open **WhatsApp Daily Report**. Add recipients, pick each one's report and set the send time."], go: ["Open WhatsApp Daily Report", "/whatsapp-report"] },
  { id: "darshan", r: ["chk"], lv: "advanced", doing: true, t: "How do I give someone view-only access?", k: "view only darshan read access visitor",
    a: ["Make them a **Darshan Sevak** on **Sevaks & Devotees**. Choose the level they see and the last day. They can look but not change anything."], go: ["Open Sevaks & Devotees", "/people"] },
  { id: "insights", r: ["chk"], lv: "advanced", t: "What are people asking the help?", k: "insights asked asking people unmatched chatbot popular", special: "insights" },
  { id: "dl-dist", r: ["chk"], lv: "download", pg: ["/dashboard", "/monitor", "/distribution"], t: "Download Dham-wise distribution", k: "download dhams distribution all pdf excel export", dl: { kind: "distribution", query: "period=week", label: "Dham-wise distribution, last 7 days" } },
  { id: "dl-reports-all", r: ["chk"], lv: "download", pg: ["/reports"], t: "Download all daily reports", k: "download reports daily all pdf excel export", dl: { kind: "reports", label: "Daily Sales Reports" } },

  /* ---------------- Contact Sevak ---------------- */
  { id: "add-contact", r: ["con", "dev"], lv: "basic", doing: true, pg: ["/contacts/new", "/dashboard"], t: "How do I add a contact?", k: "add contact new person outreach collect",
    a: ["Open **Add Contact**, enter the name and phone and save. You can add the next one right away."], go: ["Open Add Contact", "/contacts/new"] },
  { id: "dup", r: ["con"], lv: "words", pg: ["/contacts/mine"], t: "Why is my contact marked duplicate?", k: "duplicate marked same already contact",
    a: ["Someone already added the same phone number. A Sevak can mark it **Not a duplicate** if it is a different person."] },
  { id: "contacts-live", r: ["con"], lv: "numbers", pg: ["/contacts/mine", "/dashboard"], t: "How many contacts have I added?", k: "how many contacts added today month my", live: "contacts", go: ["Open My Contacts", "/contacts/mine"] },
];

export const ALL_TOPICS: readonly HelpTopic[] = T;

/** Roles whose topics this person gets. */
export function helpRoles(u: Pick<AppUser, "role" | "isCentral" | "approvalStatus">): HelpRole[] {
  const r: HelpRole[] = [];
  if (u.role === "devotee") r.push("dev");
  if (u.role === "manager") r.push("sec");
  if (u.role === "admin") r.push("chk");
  if (u.role === "contact" || u.role === "temple_store") r.push("con");
  if (u.isCentral && u.role !== "admin") r.push("cen");
  return r;
}

/** The topics this person may see. Built from the same flags the side menu uses. */
export function topicsFor(u: AppUser): HelpTopic[] {
  const roles = helpRoles(u);
  const approved = u.approvalStatus === "approved";
  const has: Record<Need, boolean> = { dist: u.canDistribute, avail: u.canSeeAvailability, dhamSales: u.canViewDhamSales, stalls: u.eventStalls };
  // The person's own role topics first, general app topics ("all") after, so lists start with what they do every day.
  const ordered = [...T.filter((t) => t.r !== "all"), ...T.filter((t) => t.r === "all")];
  return ordered.filter((t) => {
    if (t.r !== "all" && !t.r.some((x) => roles.includes(x))) return false;
    // A devotee whose registration is still pending: only general topics, outreach and asking.
    if (!approved && t.r !== "all" && !["add-contact", "ask"].includes(t.id)) return false;
    if (t.need && (u.role === "devotee" || t.need === "stalls") && !has[t.need]) return false;
    if (t.special === "ask" && !u.dhamId) return false;
    // Darshan Sevaks only look: no downloads, nothing to ask.
    if (u.readOnly && (t.dl || t.special === "ask")) return false;
    return true;
  }).map(({ r: _r, need: _n, ...t }) => t);
}

/** Which live keys a person may ask for (the server checks this on every call). */
export function liveKeysFor(u: AppUser): Set<string> {
  return new Set(topicsFor(u).flatMap((t) => (t.live ? [t.live] : [])));
}
