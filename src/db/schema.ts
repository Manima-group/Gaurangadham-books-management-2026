/**
 * Database schema.
 *
 * Internal names (stock_movement, remittance-style tables etc.) stay technical here.
 * User-facing wording lives in src/lib/terms.ts and is never taken from table names.
 *
 * Money is stored as integer PAISE (₹1 = 100 paise) to avoid rounding errors.
 */
import {
  pgTable,
  text,
  timestamp,
  boolean,
  integer,
  date,
  jsonb,
  serial,
  uniqueIndex,
  index,
  primaryKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/* ------------------------------------------------------------------ */
/* Better Auth tables                                                  */
/* ------------------------------------------------------------------ */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  // App fields
  role: text("role", { enum: ["admin", "manager", "devotee", "contact", "viewer", "temple_store"] }).notNull().default("devotee"), // temple_store = Temple Store Sevak (Temple Store only) · contact = Contact Collection Sevak · viewer = Darshan Sevak (sees all, changes nothing)
  dhamId: integer("dham_id"),
  phone: text("phone").unique(),
  isActive: boolean("is_active").notNull().default(true),
  onboarded: boolean("onboarded").notNull().default(false),
  /** An extra Chakra/Sector Sevak added to help maintain the app (shown with a "Co-Sevak" badge). */
  isCoSevak: boolean("is_co_sevak").notNull().default(false),
  /** Who added this person (user id). */
  addedBy: text("added_by"),
  /** Given by a Chakra Sevak: may see Book Availability across all Dhams. */
  canSeeAvailability: boolean("can_see_availability").notNull().default(false),
  /**
   * Self-registration (QR) state. Existing and Sevak-created people are "approved".
   * pending / rejected people can log in but only see their status page.
   * (Suspension uses the existing is_active=false, which also ends their sessions.)
   */
  approvalStatus: text("approval_status", { enum: ["pending", "approved", "rejected"] }).notNull().default("approved"),
  /** Devotees only: may do book work (sales, books, money, transfers, shared stalls). Existing people keep access (true). */
  canDistributeBooks: boolean("can_distribute_books").notNull().default(true),
  /** Devotees only: read-only sales summary of their own Dham. */
  canViewDhamSales: boolean("can_view_dham_sales").notNull().default(false),
  /** App feedback: logins counted so the ask starts from the 2nd login; set once feedback is given (never asked again). */
  loginCount: integer("login_count").notNull().default(0),
  feedbackAt: timestamp("feedback_at"),
  /** Darshan Sevak: view access ends after this day (IST). Null = no end date. */
  accessUntil: date("access_until"),
  /** Darshan Sevak: which screens they see — "admin" (all Dhams, default), "manager" (the Dham in dham_id), "devotee" (watches view_user_id). */
  viewAs: text("view_as", { enum: ["admin", "manager", "devotee"] }),
  /** Darshan Sevak with Devotee view: the devotee whose screens they watch. */
  viewUserId: text("view_user_id"),
  /** Central Store Sevak: receives into and sends from the Central Store. Given by a Chakra Sevak. */
  isCentralStoreSevak: boolean("is_central_store_sevak").notNull().default(false),
  /** Temple Store Sevak: confirms books given back and money settled at the temple (Temple sale). Given by a Chakra Sevak. */
  isTempleStoreSevak: boolean("is_temple_store_sevak").notNull().default(false),
  /** This person may record Temple sales (OFF by default). Set by a Chakra Sevak or their Sector Sevak. */
  canTempleSale: boolean("can_temple_sale").notNull().default(false),
  /** The one main login: shown as "Admin". Other Chakra Sevaks can't edit, deactivate or delete it. */
  isMainAdmin: boolean("is_main_admin").notNull().default(false),
  /** Registration invite (QR) used to sign up, if any. */
  registeredVia: integer("registered_via"),
  reviewedBy: text("reviewed_by"),
  reviewedAt: timestamp("reviewed_at"),
  reviewNote: text("review_note"),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Organisation setup                                                  */
/* ------------------------------------------------------------------ */

export const organization = pgTable("organization", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  city: text("city"),
  contactPhone: text("contact_phone"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  /** Chakra Sevak switch: ask every user once for app feedback (off by default). */
  feedbackEnabled: boolean("feedback_enabled").notNull().default(false),
  /** Chakra Sevak switch. ON: QR sign-ups wait for Sector Sevak approval (old flow).
   *  OFF (default): QR sign-ups get approved at once with Book Distribution on. */
  qrNeedsApproval: boolean("qr_needs_approval").notNull().default(false),
  /** Chakra Sevak setting: access every new devotee gets once approved (QR join, approval or added by a Sevak).
   *  Dham Sales View is low risk (own-Dham totals only) → ON by default; Book Availability shows mobile numbers → OFF. */
  newDevoteeDhamSales: boolean("new_devotee_dham_sales").notNull().default(true),
  newDevoteeAvailability: boolean("new_devotee_availability").notNull().default(false),
  /** Chakra Sevak switch. ON (default): a Temple sale must be settled the same day (a visit left open is overdue
   *  and blocks a new one). OFF: a visit may stay open, with a daily reminder. */
  templeSameDaySettle: boolean("temple_same_day_settle").notNull().default(true),
  /** Chakra Sevak master switch for Temple sale (OFF by default). Also needs the Dham's and the person's switch. */
  templeSalesEnabled: boolean("temple_sales_enabled").notNull().default(false),
});

export const dham = pgTable("dham", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  city: text("city"),
  address: text("address"),
  isActive: boolean("is_active").notNull().default(true),
  /** ON: devotees' daily sales wait for Sector Sevak approval (old flow). OFF (default): recorded at once. */
  sevakChecksSales: boolean("sevak_checks_sales").notNull().default(false),
  /** ON: devotee-to-devotee transfers use request → approve → send → receive. OFF (default): Quick Send. */
  transfersNeedApproval: boolean("transfers_need_approval").notNull().default(false),
  /** Chakra Sevak setting: most Co-Sevaks this Dham's Sector Sevak may make (the Chakra Sevak is never limited). */
  maxCoSevaks: integer("max_co_sevaks").notNull().default(1),
  /** Chakra Sevak switch: this Dham's Sector Sevak may set its own selling prices (never below the official price). */
  ownPricesAllowed: boolean("own_prices_allowed").notNull().default(false),
  /** Chakra Sevak switch: this Dham's people may use Temple sale (OFF by default; app switch + person switch needed too). */
  templeSalesEnabled: boolean("temple_sales_enabled").notNull().default(false),
  /** Chakra Sevak switch: Event Stalls (events with many stalls and devotee teams). OFF: the app is unchanged. */
  eventStallsEnabled: boolean("event_stalls_enabled").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** A Dham's own selling price for a book. The official book price is still what goes back to the Central Store. */
export const dhamBookPrice = pgTable(
  "dham_book_price",
  {
    id: serial("id").primaryKey(),
    dhamId: integer("dham_id").notNull(),
    bookId: integer("book_id").notNull(),
    pricePaise: integer("price_paise").notNull(),
    updatedBy: text("updated_by").notNull(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("dham_book_price_uq").on(t.dhamId, t.bookId)],
);

/** "Distribution Drive" in the UI. */
export const campaign = pgTable("campaign", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  dhamId: integer("dham_id"), // null = all Dhams
  startDate: date("start_date").notNull(),
  endDate: date("end_date"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** "Book" in the UI. `sku` is shown as "Book Code". */
export const book = pgTable("book", {
  id: serial("id").primaryKey(),
  sku: text("sku").notNull().unique(),
  title: text("title").notNull(),
  language: text("language").notNull().default("English"),
  coverUrl: text("cover_url"),
  /** Book name in Telugu / Hindi script for the Book prices list (optional; a "English / native" title also counts). */
  nameTe: text("name_te"),
  nameHi: text("name_hi"),
  pricePaise: integer("price_paise").notNull(),
  /** "Big book" (e.g. Bhagavad Gita) or "Small book" (e.g. booklets) — used to count distribution by size. */
  size: text("size", { enum: ["big", "small"] }).notNull().default("small"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const bookPriceHistory = pgTable("book_price_history", {
  id: serial("id").primaryKey(),
  bookId: integer("book_id").notNull(),
  oldPricePaise: integer("old_price_paise"),
  newPricePaise: integer("new_price_paise").notNull(),
  changedBy: text("changed_by").notNull(),
  changedAt: timestamp("changed_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Stock ledger ("Book Movement History")                              */
/* ------------------------------------------------------------------ */

/**
 * Every book movement is one row: `qty` copies move from `fromHolder` to `toHolder`.
 * Holders: "external" | "central" | "dham:<id>" | "devotee:<userId>" | "sold" | "damaged".
 * A holder's stock = sum(qty in) - sum(qty out). Nothing is ever overwritten.
 */
export const stockMovement = pgTable(
  "stock_movement",
  {
    id: serial("id").primaryKey(),
    kind: text("kind", {
      enum: ["received", "assign_dham", "assign_devotee", "sold", "returned", "damaged", "correction", "transfer_out", "transfer_in", "transfer_return", "transfer_loss", "stall_transfer", "returned_temple", "lost", "damaged_return", "temple_take", "temple_return"],
    }).notNull(),
    bookId: integer("book_id").notNull(),
    qty: integer("qty").notNull(),
    fromHolder: text("from_holder").notNull(),
    toHolder: text("to_holder").notNull(),
    dhamId: integer("dham_id"), // Dham this movement belongs to (null = central store only)
    devoteeId: text("devotee_id"),
    campaignId: integer("campaign_id"),
    reportId: integer("report_id"),
    movementDate: date("movement_date").notNull(),
    reference: text("reference"),
    note: text("note"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    /** Set when this movement was undone: id of the "correction" movement that reverses it. */
    reversedBy: integer("reversed_by"),
    /** Source lot these copies come from (null = stock that existed before source lots: "Unknown / legacy"). */
    lotId: integer("lot_id"),
    /** Shared Book Stall this movement was posted for, if any. */
    stallId: integer("stall_id"),
    /** Event Stalls: the stall day whose closing posted this movement, if any. */
    eventStallDayId: integer("event_stall_day_id"),
    /** Temple sale this movement belongs to (books taken from / sold at / given back to the Temple Store). */
    templeVisitId: integer("temple_visit_id"),
  },
  (t) => [
    index("sm_dham_idx").on(t.dhamId),
    index("sm_from_idx").on(t.fromHolder),
    index("sm_to_idx").on(t.toHolder),
    index("sm_devotee_idx").on(t.devoteeId),
    index("sm_dham_date_idx").on(t.dhamId, t.movementDate),
    index("sm_kind_date_idx").on(t.kind, t.movementDate),
    index("sm_report_idx").on(t.reportId),
    index("sm_lot_idx").on(t.lotId),
    index("sm_stall_idx").on(t.stallId),
    index("sm_event_day_idx").on(t.eventStallDayId),
    index("sm_temple_visit_idx").on(t.templeVisitId),
  ],
);

/* ------------------------------------------------------------------ */
/* Daily sales reports                                                 */
/* ------------------------------------------------------------------ */

export const dailyReport = pgTable(
  "daily_report",
  {
    id: serial("id").primaryKey(),
    devoteeId: text("devotee_id").notNull(),
    dhamId: integer("dham_id").notNull(),
    campaignId: integer("campaign_id"),
    reportDate: date("report_date").notNull(),
    status: text("status", {
      enum: ["draft", "submitted", "approved", "changes_required", "rejected"],
    })
      .notNull()
      .default("draft"),
    totalSold: integer("total_sold").notNull().default(0),
    salesPaise: integer("sales_paise").notNull().default(0),
    collectedPaise: integer("collected_paise").notNull().default(0),
    /** How the collected money was received. Null on reports made before payment modes existed. */
    paymentMode: text("payment_mode", { enum: ["cash", "upi", "split"] }),
    cashPaise: integer("cash_paise"),
    upiPaise: integer("upi_paise"),
    remarks: text("remarks"),
    reviewNote: text("review_note"),
    reviewedBy: text("reviewed_by"),
    reviewedAt: timestamp("reviewed_at"),
    submittedAt: timestamp("submitted_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    /** How many times the devotee/Sevak edited it after sending. */
    revision: integer("revision").notNull().default(0),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("report_devotee_date_uq").on(t.devoteeId, t.reportDate),
    index("report_dham_date_idx").on(t.dhamId, t.reportDate),
    index("report_status_idx").on(t.status, t.dhamId),
    index("report_date_idx").on(t.reportDate),
    index("report_campaign_idx").on(t.campaignId),
  ],
);

/** Before/after of every edit to a sent report. */
export const dailyReportRevision = pgTable(
  "daily_report_revision",
  {
    id: serial("id").primaryKey(),
    reportId: integer("report_id").notNull(),
    revision: integer("revision").notNull(),
    editedBy: text("edited_by").notNull(),
    before: jsonb("before").notNull(),
    after: jsonb("after").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("drr_report_idx").on(t.reportId)],
);

export const dailyReportLine = pgTable(
  "daily_report_line",
  {
  id: serial("id").primaryKey(),
  reportId: integer("report_id").notNull(),
  bookId: integer("book_id").notNull(),
  openingQty: integer("opening_qty").notNull(),
  soldQty: integer("sold_qty").notNull().default(0),
  returnedQty: integer("returned_qty").notNull().default(0),
  damagedQty: integer("damaged_qty").notNull().default(0),
  pricePaise: integer("price_paise").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  /** Official book price at the time of sale, when the Dham sold at its own higher price. Null = same as price_paise. */
  officialPricePaise: integer("official_price_paise"),
  /** Place where these copies were sold. Null = returns/damage for the day, or old reports without places. */
  venueId: integer("venue_id"),
  },
  (t) => [index("line_report_idx").on(t.reportId), index("line_book_idx").on(t.bookId), index("line_venue_idx").on(t.venueId)],
);

/** A place where a devotee distributed books on a day (one report can have many). */
export const dailyReportVenue = pgTable(
  "daily_report_venue",
  {
    id: serial("id").primaryKey(),
    reportId: integer("report_id").notNull(),
    name: text("name").notNull(), // e.g. "Ameerpet Metro Station"
    area: text("area"), // e.g. "Gate 2, near ticket counter"
    timeSlot: text("time_slot", { enum: ["morning", "afternoon", "evening"] }),
    sort: integer("sort").notNull().default(0),
  },
  (t) => [index("venue_report_idx").on(t.reportId), index("venue_name_idx").on(t.name)],
);

/* ------------------------------------------------------------------ */
/* Money submissions ("Submit Collected Money")                        */
/* ------------------------------------------------------------------ */

export const moneySubmission = pgTable(
  "money_submission",
  {
  id: serial("id").primaryKey(),
  devoteeId: text("devotee_id").notNull(),
  dhamId: integer("dham_id").notNull(),
  amountPaise: integer("amount_paise").notNull(),
  method: text("method", { enum: ["cash", "upi", "bank", "split"] }).notNull(),
  reference: text("reference"),
  /** Split only: the cash and UPI parts (sum = amount). */
  cashPaise: integer("cash_paise"),
  upiPaise: integer("upi_paise"),
  /** Money handed over for a Shared Book Stall's collections. */
  stallId: integer("stall_id"),
  /** Money handed over for an Event Stall day's collections (event_stall_day.id). */
  eventStallDayId: integer("event_stall_day_id"),
  /** One key per filled form: a repeated tap or an offline replay never saves twice. */
  clientKey: text("client_key"),
  submissionDate: date("submission_date").notNull(),
  remarks: text("remarks"),
  status: text("status", { enum: ["submitted", "received", "disputed"] })
    .notNull()
    .default("submitted"),
  receivedBy: text("received_by"),
  receivedAt: timestamp("received_at"),
  reviewNote: text("review_note"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("money_devotee_idx").on(t.devoteeId),
    index("money_dham_status_idx").on(t.dhamId, t.status),
    index("money_date_idx").on(t.submissionDate),
    uniqueIndex("money_client_key_uq").on(t.devoteeId, t.clientKey),
    index("money_event_day_idx").on(t.eventStallDayId),
  ],
);

/* ------------------------------------------------------------------ */
/* Daily closing                                                       */
/* ------------------------------------------------------------------ */

export const dailyClosing = pgTable(
  "daily_closing",
  {
    id: serial("id").primaryKey(),
    dhamId: integer("dham_id").notNull(),
    closingDate: date("closing_date").notNull(),
    figures: jsonb("figures").notNull(),
    hasDifferences: boolean("has_differences").notNull().default(false),
    note: text("note"),
    closedBy: text("closed_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("closing_dham_date_uq").on(t.dhamId, t.closingDate)],
);

/* ------------------------------------------------------------------ */
/* Notifications & activity history                                    */
/* ------------------------------------------------------------------ */

export const notification = pgTable(
  "notification",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    title: text("title").notNull(),
    body: text("body"),
    link: text("link"),
    isRead: boolean("is_read").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("notif_user_idx").on(t.userId, t.isRead)],
);

/** Phones/browsers that turned on pop-up notifications (Web Push). One row per phone. */
export const pushSubscription = pgTable(
  "push_subscription",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    device: text("device"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at"),
  },
  (t) => [uniqueIndex("push_sub_endpoint_uq").on(t.endpoint), index("push_sub_user_idx").on(t.userId)],
);

export const activityLog = pgTable(
  "activity_log",
  {
  id: serial("id").primaryKey(),
  userId: text("user_id"),
  dhamId: integer("dham_id"),
  action: text("action").notNull(), // plain-language sentence shown to users
  entity: text("entity"),
  entityId: text("entity_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("activity_created_idx").on(t.createdAt), index("activity_dham_idx").on(t.dhamId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Stock checkpoints — saved balances so stock is not re-added from    */
/* the full history on every page load.                                */
/* ------------------------------------------------------------------ */

/** A checkpoint covers every stock_movement with id <= uptoMovementId. */
export const stockCheckpoint = pgTable("stock_checkpoint", {
  id: serial("id").primaryKey(),
  uptoMovementId: integer("upto_movement_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Net copies per holder, Dham and book at the checkpoint (same grouping the stock queries use). */
export const stockCheckpointBalance = pgTable(
  "stock_checkpoint_balance",
  {
    checkpointId: integer("checkpoint_id").notNull(),
    holder: text("holder").notNull(),
    dhamId: integer("dham_id"),
    bookId: integer("book_id").notNull(),
    qty: integer("qty").notNull(),
  },
  (t) => [index("cpb_cp_holder_idx").on(t.checkpointId, t.holder), index("cpb_cp_dham_idx").on(t.checkpointId, t.dhamId)],
);

/**
 * Books Transfer (reference BT-00001): Dham shelf or devotee → Dham shelf or devotee.
 * requested → approved (approved qty reserved, nothing moves) → accepted (sender prepares)
 * → sent/"dispatched" (stock leaves the sender, held as `transit:<id>`) → received quantities
 * credited line by line → completed. Short receipts stay in transit as partially_received /
 * disputed until received or reconciled (returned to sender or written off).
 * fromDhamId / toDhamId are the Dhams of the two holders (used for scoping and approval).
 */
export const dhamTransfer = pgTable(
  "dham_transfer",
  {
    id: serial("id").primaryKey(),
    fromDhamId: integer("from_dham_id").notNull(), // Dham of the source (approves)
    toDhamId: integer("to_dham_id").notNull(), // Dham of the destination
    /** `dham:<id>` or `devotee:<id>`; null on older rows = the Dham shelf. */
    fromHolder: text("from_holder"),
    toHolder: text("to_holder"),
    status: text("status", {
      enum: ["requested", "approved", "accepted", "sent", "partially_received", "disputed", "received", "completed", "declined", "cancelled"],
    }).notNull().default("requested"),
    note: text("note"),
    reply: text("reply"),
    senderId: text("sender_id"), // devotee who carries/sends the books (optional for Dham shelves)
    requestedBy: text("requested_by").notNull(),
    requestedAt: timestamp("requested_at").notNull().defaultNow(),
    approvedBy: text("approved_by"),
    approvedAt: timestamp("approved_at"),
    acceptedBy: text("accepted_by"),
    acceptedAt: timestamp("accepted_at"),
    sentBy: text("sent_by"),
    sentAt: timestamp("sent_at"),
    receivedBy: text("received_by"),
    receivedAt: timestamp("received_at"),
    closedBy: text("closed_by"), // declined / cancelled / completed by
    /** standard = request/approve flow; quick = devotee Quick Send; return = devotee returns books to the Dham. */
    mode: text("mode", { enum: ["standard", "quick", "return"] }).notNull().default("standard"),
    /** One key per filled Quick Send form: a double tap or replay is saved once. */
    clientKey: text("client_key"),
    closedAt: timestamp("closed_at"),
  },
  (t) => [index("dt_from_idx").on(t.fromDhamId, t.status), index("dt_to_idx").on(t.toDhamId, t.status), index("dt_status_idx").on(t.status), uniqueIndex("dt_client_key_uq").on(t.requestedBy, t.clientKey)],
);

export const dhamTransferLine = pgTable(
  "dham_transfer_line",
  {
    id: serial("id").primaryKey(),
    transferId: integer("transfer_id").notNull(),
    bookId: integer("book_id").notNull(),
    requestedQty: integer("requested_qty").notNull(),
    approvedQty: integer("approved_qty"), // older rows: approval was stored in sent_qty
    sentQty: integer("sent_qty"), // dispatched quantity
    receivedQty: integer("received_qty").notNull().default(0),
    returnedQty: integer("returned_qty").notNull().default(0), // sent back to the sender on reconciliation
    lostQty: integer("lost_qty").notNull().default(0), // written off by a Chakra Sevak on reconciliation
    issue: text("issue"), // missing / damaged / wrong book note from the receiver
  },
  (t) => [index("dtl_transfer_idx").on(t.transferId), index("dtl_book_idx").on(t.bookId)],
);

/** Every status change of a transfer: who, when, what quantities, remarks. Never edited. */
export const dhamTransferEvent = pgTable(
  "dham_transfer_event",
  {
    id: serial("id").primaryKey(),
    transferId: integer("transfer_id").notNull(),
    status: text("status").notNull(),
    byUser: text("by_user").notNull(),
    at: timestamp("at").notNull().defaultNow(),
    qty: integer("qty"),
    note: text("note"),
  },
  (t) => [index("dte_transfer_idx").on(t.transferId)],
);

/* ------------------------------------------------------------------ */
/* Outreach Contacts — people met at book tables and programmes.       */
/* Kept apart from books, stock and money.                             */
/* ------------------------------------------------------------------ */

export const outreachEvent = pgTable(
  "outreach_event",
  {
    id: serial("id").primaryKey(),
    dhamId: integer("dham_id"),
    name: text("name").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("oe_dham_idx").on(t.dhamId)],
);

export const outreachContact = pgTable(
  "outreach_contact",
  {
    id: serial("id").primaryKey(),
    collectorId: text("collector_id").notNull(),
    dhamId: integer("dham_id"),
    eventId: integer("event_id"),
    fullName: text("full_name").notNull(), // for children's programmes: the parent / guardian
    mobile: text("mobile").notNull(), // normalised 10-digit Indian mobile
    altMobile: text("alt_mobile"),
    email: text("email"),
    area: text("area").notNull(),
    city: text("city"),
    ageGroup: text("age_group"),
    language: text("language"),
    contactTime: text("contact_time"),
    location: text("location"), // where collected, if not a listed event
    remarks: text("remarks"),
    childName: text("child_name"), // first name only, for Children's Club; guardian details above
    consent: boolean("consent").notNull(),
    consentAt: timestamp("consent_at"),
    purpose: text("purpose").notNull().default("Invite to the selected spiritual activities"),
    duplicateOf: integer("duplicate_of"),
    dupStatus: text("dup_status", { enum: ["none", "possible", "duplicate", "not_duplicate"] }).notNull().default("none"),
    clientKey: text("client_key"), // stops a double tap or retry from saving twice
    collectedAt: timestamp("collected_at").notNull().defaultNow(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("oc_collector_idx").on(t.collectorId, t.collectedAt),
    index("oc_dham_idx").on(t.dhamId, t.collectedAt),
    index("oc_mobile_idx").on(t.mobile),
    uniqueIndex("oc_client_key_uq").on(t.collectorId, t.clientKey),
  ],
);

export const outreachContactInterest = pgTable(
  "outreach_contact_interest",
  {
    contactId: integer("contact_id").notNull(),
    interest: text("interest").notNull(),
  },
  (t) => [primaryKey({ columns: [t.contactId, t.interest] }), index("oci_interest_idx").on(t.interest)],
);

/** Who did what to a contact record. Holds no names or numbers. */
export const outreachContactAudit = pgTable(
  "outreach_contact_audit",
  {
    id: serial("id").primaryKey(),
    contactId: integer("contact_id").notNull(),
    userId: text("user_id").notNull(),
    action: text("action").notNull(), // created, edited, deleted, duplicate_marked, exported…
    at: timestamp("at").notNull().defaultNow(),
  },
  (t) => [index("oca_contact_idx").on(t.contactId)],
);

/* ------------------------------------------------------------------ */
/* Self-registration (QR invite) and access changes                    */
/* ------------------------------------------------------------------ */

/** A Sector Sevak's registration link / QR for their Dham. The token is an invitation, never a login. */
export const registrationInvite = pgTable(
  "registration_invite",
  {
    id: serial("id").primaryKey(),
    token: text("token").notNull(),
    dhamId: integer("dham_id").notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    expiresAt: timestamp("expires_at").notNull(),
    revokedAt: timestamp("revoked_at"),
    revokedBy: text("revoked_by"),
  },
  (t) => [uniqueIndex("invite_token_uq").on(t.token), index("invite_dham_idx").on(t.dhamId)],
);

/** Sign-up attempts, for rate limiting (IP stored only as a hash). */
export const registrationAttempt = pgTable(
  "registration_attempt",
  {
    id: serial("id").primaryKey(),
    inviteId: integer("invite_id"),
    ipHash: text("ip_hash").notNull(),
    ok: boolean("ok").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("regatt_ip_idx").on(t.ipHash, t.createdAt), index("regatt_invite_idx").on(t.inviteId, t.createdAt)],
);

/** Every approval decision and access toggle change: who, whom, what, old -> new, why. */
export const accessAudit = pgTable(
  "access_audit",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    actorId: text("actor_id").notNull(),
    permission: text("permission", { enum: ["approval", "book_distribution", "dham_sales_view", "central_store", "role", "temple_store", "temple_sale"] }).notNull(),
    oldValue: text("old_value"),
    newValue: text("new_value").notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("access_audit_user_idx").on(t.userId)],
);

/* ------------------------------------------------------------------ */
/* Stock source lots (External Central / Temple Store)                 */
/* ------------------------------------------------------------------ */

/** One inward batch. Movements carry lot_id, so the origin survives every transfer, sale and return. */
export const stockLot = pgTable(
  "stock_lot",
  {
    id: serial("id").primaryKey(),
    bookId: integer("book_id").notNull(),
    /** dham_own = a Dham's own books (e.g. last year's stock): counted in every total, but their money is never owed to the temple. */
    source: text("source", { enum: ["external_central", "temple_store", "unknown", "dham_own"] }).notNull(),
    /** dham_own only: the Dham that owns these copies (they keep this owner wherever they move). */
    ownerDhamId: integer("owner_dham_id"),
    /** temple_store only: the Temple Store send (recorded by the Temple Store Sevak) these copies came in. Null = entered by a Sector Sevak. */
    templeSendId: integer("temple_send_id"),
    qtyReceived: integer("qty_received").notNull(),
    receivedInto: text("received_into").notNull(), // holder: central | dham:<id>
    reference: text("reference"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("lot_book_idx").on(t.bookId), index("lot_source_idx").on(t.source)],
);

/* ------------------------------------------------------------------ */
/* Shared Book Stall                                                    */
/* ------------------------------------------------------------------ */

export const bookStall = pgTable(
  "book_stall",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    eventDate: date("event_date").notNull(),
    location: text("location"),
    description: text("description"),
    organizingDhamId: integer("organizing_dham_id").notNull(),
    mode: text("mode", { enum: ["same_dham", "multi_dham"] }).notNull().default("same_dham"),
    status: text("status", {
      enum: ["draft", "active", "closing", "disputed", "pending_approval", "pending_settlement", "closed", "cancelled"],
    })
      .notNull()
      .default("draft"),
    coordinatorId: text("coordinator_id").notNull(),
    createdBy: text("created_by").notNull(),
    /** Bumped whenever the closing allocation changes; confirmations of older versions no longer count. */
    allocationVersion: integer("allocation_version").notNull().default(0),
    closingNote: text("closing_note"),
    postedAt: timestamp("posted_at"),
    closedAt: timestamp("closed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("stall_dham_status_idx").on(t.organizingDhamId, t.status), index("stall_coord_idx").on(t.coordinatorId)],
);

export const stallParticipant = pgTable(
  "stall_participant",
  {
    id: serial("id").primaryKey(),
    stallId: integer("stall_id").notNull(),
    userId: text("user_id").notNull(),
    dhamId: integer("dham_id").notNull(),
    status: text("status", { enum: ["invited", "accepted", "declined", "removed"] }).notNull().default("invited"),
    invitedBy: text("invited_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    respondedAt: timestamp("responded_at"),
  },
  (t) => [uniqueIndex("stall_part_uq").on(t.stallId, t.userId), index("stall_part_user_idx").on(t.userId)],
);

/** Copies an owner puts on the stall. Confirmed contributions of an open stall are RESERVED, not moved. */
export const stallContribution = pgTable(
  "stall_contribution",
  {
    id: serial("id").primaryKey(),
    stallId: integer("stall_id").notNull(),
    userId: text("user_id").notNull(), // owner
    bookId: integer("book_id").notNull(),
    qty: integer("qty").notNull(),
    status: text("status", { enum: ["proposed", "confirmed", "withdrawn"] }).notNull().default("proposed"),
    proposedBy: text("proposed_by").notNull(),
    clientKey: text("client_key"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    confirmedAt: timestamp("confirmed_at"),
  },
  (t) => [
    index("stall_contrib_stall_idx").on(t.stallId),
    index("stall_contrib_user_idx").on(t.userId, t.status),
    uniqueIndex("stall_contrib_key_uq").on(t.stallId, t.clientKey),
  ],
);

/** One group sale at the stall (no owner chosen). A reversal is another row with negative lines. */
export const stallSale = pgTable(
  "stall_sale",
  {
    id: serial("id").primaryKey(),
    stallId: integer("stall_id").notNull(),
    clientKey: text("client_key").notNull(),
    operatorId: text("operator_id").notNull(),
    recipientId: text("recipient_id").notNull(), // who actually received the money
    mode: text("mode", { enum: ["cash", "upi", "split"] }).notNull(),
    totalPaise: integer("total_paise").notNull(),
    cashPaise: integer("cash_paise").notNull().default(0),
    upiPaise: integer("upi_paise").notNull().default(0),
    reversalOf: integer("reversal_of"),
    reversedBy: integer("reversed_by"),
    note: text("note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("stall_sale_key_uq").on(t.stallId, t.clientKey), index("stall_sale_recipient_idx").on(t.recipientId)],
);

export const stallSaleLine = pgTable(
  "stall_sale_line",
  {
    id: serial("id").primaryKey(),
    saleId: integer("sale_id").notNull(),
    stallId: integer("stall_id").notNull(),
    bookId: integer("book_id").notNull(),
    qty: integer("qty").notNull(), // negative on reversals
    pricePaise: integer("price_paise").notNull(),
    amountPaise: integer("amount_paise").notNull(),
  },
  (t) => [index("stall_line_stall_idx").on(t.stallId, t.bookId), index("stall_line_sale_idx").on(t.saleId)],
);

/** Physical count per title at closing. loss = contributed - sold - remaining (documented with a note). */
export const stallCount = pgTable(
  "stall_count",
  {
    id: serial("id").primaryKey(),
    stallId: integer("stall_id").notNull(),
    bookId: integer("book_id").notNull(),
    contributed: integer("contributed").notNull(),
    sold: integer("sold").notNull(),
    remaining: integer("remaining").notNull(),
    loss: integer("loss").notNull().default(0),
    note: text("note"),
    countedBy: text("counted_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("stall_count_uq").on(t.stallId, t.bookId)],
);

/** Closing allocation per owner per title (one set per allocation version). */
export const stallAllocation = pgTable(
  "stall_allocation",
  {
    id: serial("id").primaryKey(),
    stallId: integer("stall_id").notNull(),
    version: integer("version").notNull(),
    userId: text("user_id").notNull(),
    bookId: integer("book_id").notNull(),
    contributed: integer("contributed").notNull(),
    suggestedTakeHome: integer("suggested_take_home").notNull(),
    takeHome: integer("take_home").notNull(),
    loss: integer("loss").notNull().default(0),
    transferIn: integer("transfer_in").notNull().default(0),
    transferOut: integer("transfer_out").notNull().default(0),
    attributedSold: integer("attributed_sold").notNull(),
    attributedValuePaise: integer("attributed_value_paise").notNull().default(0),
  },
  (t) => [uniqueIndex("stall_alloc_uq").on(t.stallId, t.version, t.userId, t.bookId)],
);

/** Copies one owner hands to another at closing (a real ownership move, posted as stall_transfer). */
export const stallTransferLine = pgTable(
  "stall_transfer_line",
  {
    id: serial("id").primaryKey(),
    stallId: integer("stall_id").notNull(),
    version: integer("version").notNull(),
    fromUserId: text("from_user_id").notNull(),
    toUserId: text("to_user_id").notNull(),
    bookId: integer("book_id").notNull(),
    qty: integer("qty").notNull(),
  },
  (t) => [index("stall_xfer_idx").on(t.stallId, t.version)],
);

export const stallConfirmation = pgTable(
  "stall_confirmation",
  {
    id: serial("id").primaryKey(),
    stallId: integer("stall_id").notNull(),
    version: integer("version").notNull(),
    userId: text("user_id").notNull(),
    decision: text("decision", { enum: ["confirmed", "disputed"] }).notNull(),
    reason: text("reason"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("stall_conf_uq").on(t.stallId, t.version, t.userId)],
);

/** Sector Sevak (or Chakra Sevak) approval of the closing, one per participating Dham. */
export const stallApproval = pgTable(
  "stall_approval",
  {
    id: serial("id").primaryKey(),
    stallId: integer("stall_id").notNull(),
    version: integer("version").notNull(),
    dhamId: integer("dham_id").notNull(),
    approvedBy: text("approved_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("stall_appr_uq").on(t.stallId, t.version, t.dhamId)],
);

export const stallEvent = pgTable(
  "stall_event",
  {
    id: serial("id").primaryKey(),
    stallId: integer("stall_id").notNull(),
    actorId: text("actor_id").notNull(),
    action: text("action").notNull(),
    detail: jsonb("detail"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("stall_event_idx").on(t.stallId)],
);

/* Sankalp: each Dham's book commitment for a Distribution Drive. Locked once the Drive starts. */
export const dhamSankalp = pgTable(
  "dham_sankalp",
  {
    id: serial("id").primaryKey(),
    campaignId: integer("campaign_id").notNull(),
    dhamId: integer("dham_id").notNull(),
    bigTarget: integer("big_target").notNull(),
    smallTarget: integer("small_target").notNull(),
    setBy: text("set_by").notNull(),
    setAt: timestamp("set_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sankalp_campaign_dham_uq").on(t.campaignId, t.dhamId)],
);

export const dhamSankalpAudit = pgTable("dham_sankalp_audit", {
  id: serial("id").primaryKey(),
  sankalpId: integer("sankalp_id").notNull(),
  actorId: text("actor_id").notNull(),
  oldValue: jsonb("old_value"),
  newValue: jsonb("new_value").notNull(),
  reason: text("reason"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/* Central Store → Dham: request (optional), shipment ("on the way"), receipt confirmed by the Dham's Sevak. */
export const centralRequest = pgTable("central_request", {
  id: serial("id").primaryKey(),
  dhamId: integer("dham_id").notNull(),
  requestedBy: text("requested_by").notNull(),
  status: text("status", { enum: ["requested", "partly_sent", "sent", "declined", "cancelled"] }).notNull().default("requested"),
  note: text("note"),
  declineReason: text("decline_reason"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  closedAt: timestamp("closed_at"),
});

export const centralRequestLine = pgTable("central_request_line", {
  id: serial("id").primaryKey(),
  requestId: integer("request_id").notNull(),
  bookId: integer("book_id").notNull(),
  qtyRequested: integer("qty_requested").notNull(),
});

export const centralShipment = pgTable(
  "central_shipment",
  {
    id: serial("id").primaryKey(),
    requestId: integer("request_id"),
    dhamId: integer("dham_id").notNull(),
    sentBy: text("sent_by").notNull(),
    clientKey: text("client_key"),
    status: text("status", { enum: ["on_the_way", "received", "partly_received"] }).notNull().default("on_the_way"),
    note: text("note"),
    sentAt: timestamp("sent_at").notNull().defaultNow(),
    receivedBy: text("received_by"),
    receivedAt: timestamp("received_at"),
    receiveNote: text("receive_note"),
  },
  (t) => [uniqueIndex("cs_client_key_uq").on(t.sentBy, t.clientKey), index("cs_dham_idx").on(t.dhamId, t.status)],
);

export const centralShipmentLine = pgTable("central_shipment_line", {
  id: serial("id").primaryKey(),
  shipmentId: integer("shipment_id").notNull(),
  bookId: integer("book_id").notNull(),
  qtySent: integer("qty_sent").notNull(),
  qtyReceived: integer("qty_received").notNull().default(0),
  qtyShort: integer("qty_short").notNull().default(0),
  qtyDamaged: integer("qty_damaged").notNull().default(0),
});

/* ------------------------------------------------------------------ */
/* End of Drive: a Dham returns leftover books to Central or the Temple */
/* ------------------------------------------------------------------ */

/** One return from a Dham. To Central: on the way until the Central Store Sevak confirms. To Temple: recorded at once. */
export const dhamReturn = pgTable(
  "dham_return",
  {
    id: serial("id").primaryKey(),
    dhamId: integer("dham_id").notNull(),
    target: text("target", { enum: ["central", "temple"] }).notNull(),
    status: text("status", { enum: ["on_the_way", "received", "partly_received", "recorded"] }).notNull(),
    reference: text("reference"),
    note: text("note"),
    clientKey: text("client_key"),
    sentBy: text("sent_by").notNull(),
    sentAt: timestamp("sent_at").notNull().defaultNow(),
    receivedBy: text("received_by"),
    receivedAt: timestamp("received_at"),
    receiveNote: text("receive_note"),
  },
  (t) => [uniqueIndex("dr_client_key_uq").on(t.sentBy, t.clientKey), index("dr_dham_idx").on(t.dhamId, t.status)],
);

export const dhamReturnLine = pgTable("dham_return_line", {
  id: serial("id").primaryKey(),
  returnId: integer("return_id").notNull(),
  bookId: integer("book_id").notNull(),
  qtySent: integer("qty_sent").notNull(),
  qtyReceived: integer("qty_received").notNull().default(0),
  qtyShort: integer("qty_short").notNull().default(0),
  qtyDamaged: integer("qty_damaged").notNull().default(0),
  /** Damaged copies sent back on purpose (from the Dham's damaged shelf). Separate from good copies. */
  qtySentDamaged: integer("qty_sent_damaged").notNull().default(0),
});

/* ------------------------------------------------------------------ */
/* App feedback (one per user; anonymous rows keep no user, name or Dham) */
/* ------------------------------------------------------------------ */
export const appFeedback = pgTable(
  "app_feedback",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id"), // null when anonymous
    role: text("role").notNull(),
    dhamId: integer("dham_id"), // null when anonymous
    rating: integer("rating").notNull(), // 1–5
    tags: text("tags").notNull().default(""), // comma-separated quick tags
    comment: text("comment"),
    anonymous: boolean("anonymous").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("app_feedback_created_idx").on(t.createdAt)],
);

/**
 * Feedback popup tracking: one row per thing that happened with the popup, so the Chakra Sevak can see
 * how often it was shown, skipped, answered, and who opened the Google review link.
 * kind: shown (via login | logout) · dismissed (via later | close) · logout (skipped and logged out) · given · google (tapped the review link).
 * Always the real user (also for anonymous feedback: only that they gave, never what).
 */
export const feedbackPopupEvent = pgTable(
  "feedback_popup_event",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    kind: text("kind", { enum: ["shown", "dismissed", "logout", "given", "google"] }).notNull(),
    via: text("via"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("feedback_popup_event_user_idx").on(t.userId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Lost books: the devotee pays the book price (counts as money collected) */
/* ------------------------------------------------------------------ */
export const lostCharge = pgTable(
  "lost_charge",
  {
    id: serial("id").primaryKey(),
    devoteeId: text("devotee_id").notNull(),
    dhamId: integer("dham_id"),
    bookId: integer("book_id").notNull(),
    qty: integer("qty").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    movementId: integer("movement_id"),
    note: text("note"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("lost_charge_devotee_idx").on(t.devoteeId), index("lost_charge_dham_idx").on(t.dhamId)],
);

/* ------------------------------------------------------------------ */
/* Daily WhatsApp sales report (Meta WhatsApp Cloud API)               */
/* ------------------------------------------------------------------ */

/** One row (id = 1): when and how the daily WhatsApp report is sent. Set by a Chakra Sevak. */
export const whatsappSettings = pgTable("whatsapp_settings", {
  id: integer("id").primaryKey().default(1),
  isEnabled: boolean("is_enabled").notNull().default(false),
  /** IST, "HH:MM". */
  sendTime: text("send_time").notNull().default("08:00"),
  /** Which day the report covers. */
  reportDay: text("report_day", { enum: ["yesterday", "today"] }).notNull().default("yesterday"),
  /** Shown at the top of every message ({{1}}), since the sending number is shared by several apps. */
  appName: text("app_name").notNull().default("Gaurangadham Grantha Seva"),
  /** Names of the Meta-approved templates and their language code. */
  dhamTemplate: text("dham_template").notNull().default("dham_daily_sales"),
  allTemplate: text("all_template").notNull().default("all_dhams_daily_sales"),
  templateLang: text("template_lang").notNull().default("en"),
  /** IST day of the last automatic send: makes the daily send happen once even if triggered many times. */
  lastSentFor: date("last_sent_for"),
  lastRunAt: timestamp("last_run_at"),
  lastRunResult: text("last_run_result"),
  /** Auto-reply to people who answer a report: at most once per number per 24 hours. Off by default. */
  autoReplyOn: boolean("auto_reply_on").notNull().default(false),
  autoReplyText: text("auto_reply_text").notNull().default("🙏 Hare Krishna. This is an automatic report and replies here are not read. For help, please contact Manima Ai Tech Solution (Naveen/Srikanth)."),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/**
 * A person who gets the daily report (any person in the app; number = user.phone).
 * `report` picks the template: "dham" = one Dham's figures (`dhamId`), "all" = all Dhams.
 * Null (rows made before this choice existed): Chakra Sevak → all, others → their own Dham.
 */
export const whatsappRecipient = pgTable(
  "whatsapp_recipient",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    report: text("report", { enum: ["dham", "all"] }),
    dhamId: integer("dham_id"),
    lastSentAt: timestamp("last_sent_at"),
    /** "ok" or the error of the last try. */
    lastResult: text("last_result"),
    /** Meta's id of the last report sent, and what Meta said happened to it (webhook). */
    lastMessageId: text("last_message_id"),
    lastStatus: text("last_status", { enum: ["sent", "delivered", "read", "failed"] }),
    lastStatusAt: timestamp("last_status_at"),
    addedBy: text("added_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("wa_recipient_user_uq").on(t.userId)],
);

/** Messages people send to the WhatsApp number (from Meta's webhook). Read-only inbox for the Chakra Sevak. */
export const whatsappInbox = pgTable(
  "whatsapp_inbox",
  {
    id: serial("id").primaryKey(),
    /** Meta's message id: the same message delivered twice is saved once. */
    waMessageId: text("wa_message_id").notNull(),
    /** Digits with country code, as Meta sends it (e.g. 919666750500). */
    fromPhone: text("from_phone").notNull(),
    /** The person in the app with this number, if any. */
    userId: text("user_id"),
    profileName: text("profile_name"),
    kind: text("kind").notNull(),
    body: text("body"),
    receivedAt: timestamp("received_at").notNull().defaultNow(),
    seenAt: timestamp("seen_at"),
  },
  (t) => [uniqueIndex("wa_inbox_msg_uq").on(t.waMessageId), index("wa_inbox_received_idx").on(t.receivedAt)],
);

/** One row per number that has written to us: last auto-reply time (once per 24 h) and mute. */
export const whatsappContact = pgTable("whatsapp_contact", {
  phone: text("phone").primaryKey(),
  lastAutoReplyAt: timestamp("last_auto_reply_at"),
  /** Muted: no auto-reply, and not counted as new. */
  isMuted: boolean("is_muted").notNull().default(false),
  updatedBy: text("updated_by"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Event Stalls (Dham switch: dham.event_stalls_enabled)                */
/* ------------------------------------------------------------------ */

/** An event (festival, big site) of one Dham, with any number of stalls. */
export const bookEvent = pgTable(
  "book_event",
  {
    id: serial("id").primaryKey(),
    dhamId: integer("dham_id").notNull(),
    name: text("name").notNull(),
    place: text("place"),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    /** active (shown as Upcoming / Running / Past by its dates) or finished (ended by the Sevak). */
    status: text("status", { enum: ["active", "finished"] }).notNull().default("active"),
    /** Event shared stalls: the stalls share one pool of Dham books (books can be moved between them) and show one event total. */
    sharedStalls: boolean("shared_stalls").notNull().default(false),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("book_event_dham_idx").on(t.dhamId, t.startDate)],
);

/** A stall under an event. `inChargeId` is the devotee in charge now. */
export const eventStall = pgTable(
  "event_stall",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id").notNull(),
    dhamId: integer("dham_id").notNull(),
    name: text("name").notNull(),
    placeNote: text("place_note"),
    inChargeId: text("in_charge_id"),
    isClosed: boolean("is_closed").notNull().default(false),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("event_stall_event_idx").on(t.eventId)],
);

/** A devotee on a stall. Moving or removing ends the row (removed_at) — history is kept. One open row per devotee per event. */
export const eventStallMember = pgTable(
  "event_stall_member",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id").notNull(),
    stallId: integer("stall_id").notNull(),
    userId: text("user_id").notNull(),
    addedBy: text("added_by").notNull(),
    addedAt: timestamp("added_at").notNull().defaultNow(),
    removedAt: timestamp("removed_at"),
    removedBy: text("removed_by"),
  },
  (t) => [
    index("event_member_stall_idx").on(t.stallId),
    index("event_member_user_idx").on(t.userId),
    uniqueIndex("event_member_one_stall").on(t.eventId, t.userId).where(sql`removed_at is null`),
  ],
);

/** One stall on one day. Books given to it are kept aside (not moved) until the day is closed. One open day per stall. */
export const eventStallDay = pgTable(
  "event_stall_day",
  {
    id: serial("id").primaryKey(),
    stallId: integer("stall_id").notNull(),
    eventId: integer("event_id").notNull(),
    dhamId: integer("dham_id").notNull(),
    day: date("day").notNull(),
    status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
    inChargeId: text("in_charge_id"),
    openedBy: text("opened_by").notNull(),
    openedAt: timestamp("opened_at").notNull().defaultNow(),
    closedBy: text("closed_by"),
    closedAt: timestamp("closed_at"),
    note: text("note"),
  },
  (t) => [index("event_day_stall_idx").on(t.stallId, t.day), uniqueIndex("event_day_one_open").on(t.stallId).where(sql`status = 'open'`)],
);

/** Books put on a stall day, from the Dham shelf (dham:<id>) or a devotee's own books (devotee:<userId>). */
export const eventStallIssue = pgTable(
  "event_stall_issue",
  {
    id: serial("id").primaryKey(),
    dayId: integer("day_id").notNull(),
    stallId: integer("stall_id").notNull(),
    holder: text("holder").notNull(),
    bookId: integer("book_id").notNull(),
    qty: integer("qty").notNull(),
    addedBy: text("added_by").notNull(),
    clientKey: text("client_key"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("event_issue_day_idx").on(t.dayId), index("event_issue_holder_idx").on(t.holder), uniqueIndex("event_issue_key_uq").on(t.dayId, t.clientKey)],
);

/** Quick Sell at a stall day. An undo is another row with negative amounts. */
export const eventStallSale = pgTable(
  "event_stall_sale",
  {
    id: serial("id").primaryKey(),
    dayId: integer("day_id").notNull(),
    stallId: integer("stall_id").notNull(),
    clientKey: text("client_key").notNull(),
    operatorId: text("operator_id").notNull(),
    recipientId: text("recipient_id").notNull(),
    mode: text("mode", { enum: ["cash", "upi", "split"] }).notNull(),
    totalPaise: integer("total_paise").notNull(),
    cashPaise: integer("cash_paise").notNull().default(0),
    upiPaise: integer("upi_paise").notNull().default(0),
    reversalOf: integer("reversal_of"),
    reversedBy: integer("reversed_by"),
    note: text("note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("event_sale_key_uq").on(t.dayId, t.clientKey), index("event_sale_recipient_idx").on(t.recipientId)],
);

export const eventStallSaleLine = pgTable(
  "event_stall_sale_line",
  {
    id: serial("id").primaryKey(),
    saleId: integer("sale_id").notNull(),
    dayId: integer("day_id").notNull(),
    bookId: integer("book_id").notNull(),
    qty: integer("qty").notNull(),
    pricePaise: integer("price_paise").notNull(),
    officialPricePaise: integer("official_price_paise").notNull(),
    amountPaise: integer("amount_paise").notNull(),
  },
  (t) => [index("event_sale_line_day_idx").on(t.dayId, t.bookId)],
);

/** Day-end result per holder and book. */
export const eventStallCloseLine = pgTable(
  "event_stall_close_line",
  {
    id: serial("id").primaryKey(),
    dayId: integer("day_id").notNull(),
    holder: text("holder").notNull(),
    bookId: integer("book_id").notNull(),
    given: integer("given").notNull(),
    sold: integer("sold").notNull(),
    back: integer("back").notNull(),
    missing: integer("missing").notNull(),
  },
  (t) => [index("event_close_day_idx").on(t.dayId)],
);

/** A devotee who brought own books confirms getting them back, or reports a problem. */
export const eventStallAck = pgTable(
  "event_stall_ack",
  {
    id: serial("id").primaryKey(),
    dayId: integer("day_id").notNull(),
    userId: text("user_id").notNull(),
    status: text("status", { enum: ["ok", "problem"] }).notNull(),
    note: text("note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("event_ack_uq").on(t.dayId, t.userId)],
);

/** A helper who is not registered in the app, on a stall team (name + optional mobile). Can't sell, hold money or be in-charge. */
export const eventStallGuest = pgTable(
  "event_stall_guest",
  {
    id: serial("id").primaryKey(),
    eventId: integer("event_id").notNull(),
    stallId: integer("stall_id").notNull(),
    name: text("name").notNull(),
    phone: text("phone"),
    addedBy: text("added_by").notNull(),
    addedAt: timestamp("added_at").notNull().defaultNow(),
    removedAt: timestamp("removed_at"),
    removedBy: text("removed_by"),
  },
  (t) => [index("event_guest_event_idx").on(t.eventId)],
);

/**
 * Help chat log: totals only, so the Chakra Sevak sees what people ask and what to add next.
 * No user id is kept: nobody can see who asked what. `words` is kept only for questions the help didn't understand,
 * with digits removed (no amounts or phone numbers).
 */
export const helpLog = pgTable(
  "help_log",
  {
    id: serial("id").primaryKey(),
    role: text("role").notNull(), // devotee | manager | admin | contact | viewer, plus "+central"
    kind: text("kind", { enum: ["open", "topic", "unmatched", "helpful", "unhelpful", "ask", "contact", "download", "voice"] }).notNull(),
    topicId: text("topic_id"),
    words: text("words"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("help_log_created_idx").on(t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Temple sale ("At the temple")                                       */
/* ------------------------------------------------------------------ */

/**
 * One visit to the temple: a devotee takes books from the Temple Store, sells them there, gives the rest back
 * and settles the money at the temple. Counted under the devotee and their Dham, shown as "At the temple".
 * The copies are held by the visit (holder tv:<id>), never by the devotee or the Dham store.
 * open → settled (devotee gave back + paid) → confirmed (Temple Store Sevak); cancelled only while open with nothing sold.
 */
export const templeVisit = pgTable(
  "temple_visit",
  {
    id: serial("id").primaryKey(),
    devoteeId: text("devotee_id").notNull(),
    dhamId: integer("dham_id").notNull(),
    visitDate: date("visit_date").notNull(),
    status: text("status", { enum: ["open", "settled", "confirmed", "cancelled"] }).notNull().default("open"),
    /** Money handed over at the temple (cash + UPI). Above the books' value = donation. */
    cashPaise: integer("cash_paise").notNull().default(0),
    upiPaise: integer("upi_paise").notNull().default(0),
    upiRef: text("upi_ref"),
    note: text("note"),
    settledAt: timestamp("settled_at"),
    settledBy: text("settled_by"),
    confirmedAt: timestamp("confirmed_at"),
    confirmedBy: text("confirmed_by"),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("tv_devotee_idx").on(t.devoteeId, t.status), index("tv_dham_date_idx").on(t.dhamId, t.visitDate), index("tv_status_idx").on(t.status)],
);

export const templeVisitLine = pgTable(
  "temple_visit_line",
  {
    id: serial("id").primaryKey(),
    visitId: integer("visit_id").notNull(),
    bookId: integer("book_id").notNull(),
    takenQty: integer("taken_qty").notNull(),
    returnedQty: integer("returned_qty").notNull().default(0),
    /** Always taken − returned, set when the visit is settled. */
    soldQty: integer("sold_qty").notNull().default(0),
    /** Official book price when the books were taken (Dham prices don't apply at the temple). */
    pricePaise: integer("price_paise").notNull(),
  },
  (t) => [index("tvl_visit_idx").on(t.visitId)],
);

/* ------------------------------------------------------------------ */
/* Temple Store → Dhams                                                 */
/* ------------------------------------------------------------------ */

/** Books the Temple Store Sevak sends to a Dham. They join the Dham's stock only when its Sector Sevak accepts. */
export const templeSend = pgTable(
  "temple_send",
  {
    id: serial("id").primaryKey(),
    dhamId: integer("dham_id").notNull(),
    /** The Temple Store Sevak's date for this send; accepted copies are dated on it. */
    sendDate: date("send_date").notNull(),
    place: text("place"),
    note: text("note"),
    /** marathon = the app's book price list (default). */
    priceBasis: text("price_basis").notNull().default("marathon"),
    status: text("status", { enum: ["on_the_way", "received", "partly_received", "cancelled"] }).notNull().default("on_the_way"),
    sentBy: text("sent_by").notNull(),
    clientKey: text("client_key"),
    receivedBy: text("received_by"),
    receivedAt: timestamp("received_at"),
    receiveNote: text("receive_note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("ts_dham_idx").on(t.dhamId, t.status), uniqueIndex("ts_client_key_uq").on(t.sentBy, t.clientKey)],
);

export const templeSendLine = pgTable(
  "temple_send_line",
  {
    id: serial("id").primaryKey(),
    sendId: integer("send_id").notNull(),
    bookId: integer("book_id").notNull(),
    qtySent: integer("qty_sent").notNull(),
    /** Price per copy when sent (marathon list). Money due to the Temple Store uses this. */
    pricePaise: integer("price_paise").notNull(),
    qtyReceived: integer("qty_received").notNull().default(0),
    /** Of the accepted copies: how many were already in the Dham (typed earlier by its Sector Sevak) and so were matched, not added again. */
    qtyMatched: integer("qty_matched").notNull().default(0),
  },
  (t) => [index("tsl_send_idx").on(t.sendId)],
);

/**
 * Temple Store books a Sector Sevak typed in before the Temple Store Sevak recorded the send ("earlier entries"),
 * matched to the send line they belong to. A lot can be matched to more than one line, never beyond its copies.
 */
export const templeSendMatch = pgTable(
  "temple_send_match",
  {
    id: serial("id").primaryKey(),
    lineId: integer("line_id").notNull(),
    lotId: integer("lot_id").notNull(),
    qty: integer("qty").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("tsm_line_idx").on(t.lineId), index("tsm_lot_idx").on(t.lotId)],
);

/** Money a Dham paid to the Temple Store Sevak for books from Temple Store sends. */
export const templePayment = pgTable(
  "temple_payment",
  {
    id: serial("id").primaryKey(),
    dhamId: integer("dham_id").notNull(),
    payDate: date("pay_date").notNull(),
    cashPaise: integer("cash_paise").notNull().default(0),
    upiPaise: integer("upi_paise").notNull().default(0),
    upiRef: text("upi_ref"),
    note: text("note"),
    receivedBy: text("received_by").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("tp_dham_idx").on(t.dhamId)],
);

/* ------------------------------------------------------------------ */
/* Festival greetings: an animated greeting each person sees once       */
/* ------------------------------------------------------------------ */
export const greeting = pgTable("greeting", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  /** Shown only to the Chakra Sevak. */
  name: text("name").notNull(),
  /** Picture path inside the app. */
  photo: text("photo").notNull(),
  title: text("title").notNull(),
  titleTe: text("title_te"),
  titleHi: text("title_hi"),
  message: text("message").notNull(),
  verse: text("verse"),
  showPrabhupada: boolean("show_prabhupada").notNull().default(true),
  /** IST, both days included. */
  fromDate: date("from_date").notNull(),
  toDate: date("to_date").notNull(),
  isOn: boolean("is_on").notNull().default(false),
  /** When the phone notification was sent: it goes only once. */
  notifiedAt: timestamp("notified_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const greetingSeen = pgTable(
  "greeting_seen",
  {
    greetingId: integer("greeting_id").notNull().references(() => greeting.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    seenAt: timestamp("seen_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.greetingId, t.userId] })],
);

/** Pictures the Chakra Sevak uploaded for greetings (made small in the browser first), served by /api/greetings/photo/<id>. */
export const greetingPhoto = pgTable("greeting_photo", {
  id: text("id").primaryKey(),
  mime: text("mime").notNull(),
  /** base64 */
  data: text("data").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

/** Greetings whose phone notification goes by itself on the first morning (a row = yes). */
export const greetingAutoPush = pgTable("greeting_auto_push", {
  greetingId: integer("greeting_id").primaryKey().references(() => greeting.id, { onDelete: "cascade" }),
});
