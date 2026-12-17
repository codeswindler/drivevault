/**
 * First-run data.
 *
 * - SEED_DEMO=true (default outside production): demo borrowers, loans and
 *   payments dated relative to today, plus demo logins (below).
 * - Otherwise, when there are no users yet, an admin is created from
 *   ADMIN_EMAIL / ADMIN_PASSWORD.
 *
 * Demo logins (development only, never use in production):
 *   owner@drivevault.test    / Owner2026!   admin
 *   manager@drivevault.test  / Manager2026! manager (Achieng Otieno)
 *   officer@drivevault.test  / Officer2026! officer (Peter Mwangi)
 *   manager2@drivevault.test / Manager2026! manager (Samuel Kariuki)
 *   brian.kamau@apexbuilders.co.ke / Borrower2026! borrower (overdue loan)
 *   wanjiku.njoroge@kencraft.co.ke / Borrower2026! borrower (two good loans)
 *   grace.wambui@greenleafsalon.co.ke / Borrower2026! borrower (online sign-up awaiting review)
 */
import { count, eq } from "drizzle-orm";
import {
  db,
  auditEventsTable,
  customersTable,
  loansTable,
  paymentsTable,
  usersTable,
  vehiclesTable,
  documentsTable,
  contactsTable,
} from "@workspace/db";
import { deflateSync, crc32 } from "node:zlib";
import { logger } from "./logger";
import { hashPassword } from "./auth";
import { addDays, addMonths, buildSchedule, ltvPercent, nairobiDate } from "./loan-engine";
import { refreshLoan } from "./loan-service";
import { getSettings } from "./settings";

export const DEMO_PASSWORDS = {
  owner: "Owner2026!",
  manager: "Manager2026!",
  officer: "Officer2026!",
  borrower: "Borrower2026!",
};

export async function seedIfEmpty() {
  await getSettings();
  const [{ total }] = await db.select({ total: count() }).from(usersTable);
  if (total > 0) return;

  const demo = (process.env.SEED_DEMO ?? (process.env.NODE_ENV === "production" ? "false" : "true")) === "true";
  if (!demo) {
    const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
    const password = process.env.ADMIN_PASSWORD;
    if (!email || !password) {
      logger.warn("No users exist. Set ADMIN_EMAIL and ADMIN_PASSWORD to create the first admin.");
      return;
    }
    await db.insert(usersTable).values({ email, fullName: "Administrator", role: "admin", passwordHash: await hashPassword(password), mustChangePassword: true });
    logger.info({ email }, "Created first admin login");
    return;
  }
  await seedDemo();
}

const at = (isoDate: string, hourUtc = 7) => new Date(`${isoDate}T${String(hourUtc).padStart(2, "0")}:00:00Z`);

async function seedDemo() {
  logger.info("Seeding DriveVault demo data");
  const today = nairobiDate();
  const ago = (days: number) => addDays(today, -days);

  const [owner, manager, officer, manager2] = await db
    .insert(usersTable)
    .values([
      { email: "owner@drivevault.test", fullName: "Daniel Kiprop", role: "admin", passwordHash: await hashPassword(DEMO_PASSWORDS.owner) },
      { email: "manager@drivevault.test", fullName: "Achieng Otieno", role: "manager", passwordHash: await hashPassword(DEMO_PASSWORDS.manager) },
      { email: "officer@drivevault.test", fullName: "Peter Mwangi", role: "officer", passwordHash: await hashPassword(DEMO_PASSWORDS.officer) },
      { email: "manager2@drivevault.test", fullName: "Samuel Kariuki", role: "manager", passwordHash: await hashPassword(DEMO_PASSWORDS.manager) },
    ])
    .returning();

  const [wanjiku, david, amina, brian, faith, joseph] = await db
    .insert(customersTable)
    .values([
      { fullName: "Wanjiku Njoroge", email: "wanjiku.njoroge@kencraft.co.ke", phone: "+254 712 348 901", nationalId: "28451903", location: "Westlands, Nairobi", kycStatus: "verified", creditScore: 785, createdAt: at(ago(200)) },
      { fullName: "David Ochieng", email: "d.ochieng@riftlogistics.co.ke", phone: "+254 722 910 442", nationalId: "31209448", location: "Kilimani, Nairobi", kycStatus: "verified", creditScore: 740, createdAt: at(ago(140)) },
      { fullName: "Amina Hassan", email: "amina.hassan@coastlineimports.co.ke", phone: "+254 733 501 229", nationalId: "29874115", location: "Nyali, Mombasa", kycStatus: "verified", creditScore: 812, createdAt: at(ago(215)) },
      { fullName: "Brian Kamau", email: "brian.kamau@apexbuilders.co.ke", phone: "+254 701 662 819", nationalId: "33908214", location: "Ruaka, Kiambu", kycStatus: "verified", creditScore: 615, createdAt: at(ago(130)) },
      { fullName: "Faith Mutua", email: "faith.mutua@solarismed.co.ke", phone: "+254 798 204 510", nationalId: "35112098", location: "Karen, Nairobi", kycStatus: "pending", creditScore: 710, createdAt: at(ago(6)) },
      { fullName: "Joseph Otieno", email: "joseph.otieno@lakesidefresh.co.ke", phone: "+254 711 205 377", nationalId: "30558721", location: "Kisumu", kycStatus: "verified", creditScore: 698, createdAt: at(ago(4)) },
    ])
    .returning();

  const [prado, forester, mercedes, cx5, tiguan, hilux, fielder] = await db
    .insert(vehiclesTable)
    .values([
      { customerId: wanjiku.id, registrationNumber: "KDG 412T", make: "Toyota", model: "Land Cruiser Prado", year: 2019, color: "Pearl White", chassisNumber: "TRJ1500084912", logbookNumber: "LB-KE-904812", valuationAmount: 5_800_000, logbookCustodyStatus: "under_lien", trackerStatus: "active", createdAt: at(ago(175)) },
      { customerId: david.id, registrationNumber: "KDA 889P", make: "Subaru", model: "Forester XT", year: 2018, color: "Metallic Slate", chassisNumber: "SJG049201KE", logbookNumber: "LB-KE-772310", valuationAmount: 2_650_000, logbookCustodyStatus: "under_lien", trackerStatus: "active", createdAt: at(ago(135)) },
      { customerId: amina.id, registrationNumber: "KDJ 104M", make: "Mercedes-Benz", model: "C200 AMG Line", year: 2020, color: "Obsidian Black", chassisNumber: "WDD2050422R510", logbookNumber: "LB-KE-881209", valuationAmount: 4_200_000, logbookCustodyStatus: "released", trackerStatus: "not_installed", createdAt: at(ago(210)) },
      { customerId: brian.id, registrationNumber: "KCY 723K", make: "Mazda", model: "CX-5 Touring", year: 2017, color: "Soul Red", chassisNumber: "KE2FW309184", logbookNumber: "LB-KE-651904", valuationAmount: 2_300_000, logbookCustodyStatus: "under_lien", trackerStatus: "offline", createdAt: at(ago(125)) },
      { customerId: faith.id, registrationNumber: "KDK 556R", make: "Volkswagen", model: "Tiguan R-Line", year: 2021, color: "Deep Forest Green", chassisNumber: "WVGZZZ5NZMW029", logbookNumber: "LB-KE-948215", valuationAmount: 3_900_000, logbookCustodyStatus: "pending_verification", trackerStatus: "not_installed", createdAt: at(ago(6)) },
      { customerId: wanjiku.id, registrationNumber: "KDF 219B", make: "Toyota", model: "Hilux Double Cab", year: 2020, color: "Silver Metallic", chassisNumber: "GUN125441029", logbookNumber: "LB-KE-912044", valuationAmount: 4_400_000, logbookCustodyStatus: "under_lien", trackerStatus: "active", createdAt: at(ago(80)) },
      { customerId: joseph.id, registrationNumber: "KCZ 318F", make: "Toyota", model: "Fielder", year: 2016, color: "Silver", chassisNumber: "NZE1616045521", logbookNumber: "LB-KE-603318", valuationAmount: 1_200_000, logbookCustodyStatus: "in_vault", trackerStatus: "active", createdAt: at(ago(4)) },
    ])
    .returning();

  type Plan = {
    n: string; c: typeof wanjiku; v: typeof prado; p: number; r: number; t: number;
    disbursedDaysAgo?: number; createdDaysAgo: number; purpose: string; notes?: string;
    /** Installments paid on their due date, then extra payments. */
    paidOnTime?: number; extra?: Array<{ amount: number | "rest"; daysAgo: number; method: string; ref: string }>;
    status: "pending_approval" | "disbursed"; createdBy: number; approvedBy?: number;
  };
  const plans: Plan[] = [
    { n: "LN-2026-0089", c: amina, v: mercedes, p: 1_800_000, r: 3.0, t: 6, disbursedDaysAgo: 200, createdDaysAgo: 203, purpose: "Port clearance bridge financing", paidOnTime: 4, extra: [{ amount: "rest", daysAgo: 70, method: "bank_transfer", ref: "NCBA-772190" }], status: "disbursed", createdBy: officer.id, approvedBy: manager.id, notes: "Settled early. Logbook released to owner." },
    { n: "LN-2026-0104", c: wanjiku, v: prado, p: 2_800_000, r: 3.2, t: 18, disbursedDaysAgo: 170, createdDaysAgo: 173, purpose: "Working capital for retail outlets", paidOnTime: 5, status: "disbursed", createdBy: officer.id, approvedBy: manager.id, notes: "NTSA lien registered; logbook in vault." },
    { n: "LN-2026-0118", c: david, v: forester, p: 1_450_000, r: 3.5, t: 12, disbursedDaysAgo: 130, createdDaysAgo: 133, purpose: "Fleet maintenance and spare parts", paidOnTime: 4, status: "disbursed", createdBy: officer.id, approvedBy: manager.id },
    { n: "LN-2026-0129", c: brian, v: cx5, p: 1_350_000, r: 3.8, t: 12, disbursedDaysAgo: 135, createdDaysAgo: 137, purpose: "Construction materials bridge", paidOnTime: 2, extra: [{ amount: 40_000, daysAgo: 20, method: "cash", ref: "CSH-DEMO-0001" }], status: "disbursed", createdBy: officer.id, approvedBy: manager2.id },
    { n: "LN-2026-0147", c: wanjiku, v: hilux, p: 1_600_000, r: 3.2, t: 12, disbursedDaysAgo: 75, createdDaysAgo: 78, purpose: "Delivery stock financing", paidOnTime: 2, status: "disbursed", createdBy: officer.id, approvedBy: manager.id, notes: "Repeat borrower with clean history." },
    { n: "LN-2026-0164", c: faith, v: tiguan, p: 2_100_000, r: 3.4, t: 18, createdDaysAgo: 5, purpose: "Clinic diagnostic equipment", status: "pending_approval", createdBy: officer.id, notes: "Awaiting NTSA logbook search and KYC documents." },
    { n: "LN-2026-0171", c: joseph, v: fielder, p: 600_000, r: 4.0, t: 12, createdDaysAgo: 2, purpose: "Fish cold-room refurbishment", status: "pending_approval", createdBy: officer.id, notes: "Logbook verified at NTSA and lodged in vault." },
  ];

  const methods = ["mpesa", "mpesa", "bank_transfer", "mpesa", "card"];
  let refN = 0;
  const mpesaRef = () => {
    refN++;
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    return `S${chars[refN % 24]}${chars[(refN * 7) % 24]}${String(4_000_000 + refN * 7919).slice(-7)}`.slice(0, 10);
  };

  for (const plan of plans) {
    const created = at(ago(plan.createdDaysAgo), 8);
    if (plan.status === "pending_approval") {
      const q = buildSchedule(plan.p, plan.r, plan.t, addMonths(today, 1));
      const [loan] = await db
        .insert(loansTable)
        .values({
          loanNumber: plan.n, customerId: plan.c.id, vehicleId: plan.v.id, principalAmount: plan.p, interestRateMonthly: plan.r, termMonths: plan.t,
          monthlyInstallment: q.monthlyInstallment, totalPayable: q.totalPayable, remainingBalance: q.totalPayable, principalOutstanding: plan.p,
          ltvRatio: ltvPercent(plan.p, plan.v.valuationAmount), status: "pending_approval", purpose: plan.purpose, notes: plan.notes ?? null,
          createdById: plan.createdBy, channel: "branch", createdAt: created,
        })
        .returning();
      await db.insert(auditEventsTable).values({ actorId: plan.createdBy, actorName: plan.createdBy === officer.id ? officer.fullName : manager.fullName, action: "loan_applied", entityType: "loan", entityId: loan.id, summary: `Application ${plan.n} for ${plan.c.fullName}: KES ${plan.p.toLocaleString("en-KE")} over ${plan.t} months at ${plan.r}%/mo`, amount: plan.p, createdAt: created });
      continue;
    }
    const disbursedOn = ago(plan.disbursedDaysAgo!);
    const firstDue = addMonths(disbursedOn, 1);
    const q = buildSchedule(plan.p, plan.r, plan.t, firstDue);
    const [loan] = await db
      .insert(loansTable)
      .values({
        loanNumber: plan.n, customerId: plan.c.id, vehicleId: plan.v.id, principalAmount: plan.p, interestRateMonthly: plan.r, termMonths: plan.t,
        monthlyInstallment: q.monthlyInstallment, totalPayable: q.totalPayable, remainingBalance: q.totalPayable, principalOutstanding: plan.p,
        ltvRatio: ltvPercent(plan.p, plan.v.valuationAmount), status: "active", disbursedAt: at(disbursedOn, 6), firstDueDate: firstDue,
        purpose: plan.purpose, notes: plan.notes ?? null, createdById: plan.createdBy, approvedById: plan.approvedBy, channel: "branch", createdAt: created,
      })
      .returning();
    const approver = [manager, manager2].find((m) => m.id === plan.approvedBy)!;
    await db.insert(auditEventsTable).values([
      { actorId: officer.id, actorName: officer.fullName, action: "loan_applied", entityType: "loan", entityId: loan.id, summary: `Application ${plan.n} for ${plan.c.fullName}`, amount: plan.p, createdAt: created },
      { actorId: approver.id, actorName: approver.fullName, action: "loan_approved", entityType: "loan", entityId: loan.id, summary: `Approved and disbursed ${plan.n} to ${plan.c.fullName}: KES ${plan.p.toLocaleString("en-KE")}, ${plan.t} × KES ${q.monthlyInstallment.toLocaleString("en-KE")} from ${firstDue}`, amount: plan.p, createdAt: at(disbursedOn, 6) },
    ]);

    let paid = 0;
    const pays: Array<{ amount: number; date: string; method: string; ref: string }> = [];
    for (let i = 0; i < (plan.paidOnTime ?? 0); i++) {
      const row = q.schedule[i];
      if (row.dueDate > today) break;
      const method = methods[(i + plan.p) % methods.length];
      pays.push({ amount: row.amount, date: row.dueDate, method, ref: method === "mpesa" ? mpesaRef() : method === "card" ? `CRD-${550000 + refN++}` : `KCB-${9940000 + refN++}` });
      paid += row.amount;
    }
    for (const e of plan.extra ?? []) {
      const amount = e.amount === "rest" ? q.totalPayable - paid : e.amount;
      pays.push({ amount, date: ago(e.daysAgo), method: e.method, ref: e.ref });
      paid += amount;
    }
    for (const p of pays) {
      const [pay] = await db
        .insert(paymentsTable)
        .values({ loanId: loan.id, customerId: plan.c.id, amount: p.amount, paymentMethod: p.method, referenceCode: p.ref, paidAt: at(p.date, 8), status: "completed", recordedById: officer.id, confirmedById: officer.id, createdAt: at(p.date, 8) })
        .returning();
      await db.insert(auditEventsTable).values({ actorId: officer.id, actorName: officer.fullName, action: "payment_posted", entityType: "payment", entityId: pay.id, summary: `Posted KES ${p.amount.toLocaleString("en-KE")} to ${plan.n} (${p.ref})`, amount: p.amount, details: { loanId: loan.id }, createdAt: at(p.date, 8) });
    }
    await refreshLoan(loan.id);
    if (plan.n === "LN-2026-0089") {
      await db.update(loansTable).set({ closedAt: at(ago(70), 10) }).where(eq(loansTable.id, loan.id));
    }
  }

  // A borrower-reported M-Pesa payment waiting for staff to confirm against the statement.
  const [davidLoan] = await db.select().from(loansTable).where(eq(loansTable.loanNumber, "LN-2026-0118"));
  await db.insert(paymentsTable).values({
    loanId: davidLoan.id, customerId: david.id, amount: davidLoan.monthlyInstallment, paymentMethod: "mpesa", referenceCode: "SLK4P9QW2E",
    paidAt: at(ago(1), 9), status: "pending", notes: "Reported by borrower in the portal",
  });

  // Borrower portal logins.
  await db.insert(usersTable).values([
    { email: brian.email, fullName: brian.fullName, role: "borrower", customerId: brian.id, passwordHash: await hashPassword(DEMO_PASSWORDS.borrower) },
    { email: wanjiku.email, fullName: wanjiku.fullName, role: "borrower", customerId: wanjiku.id, passwordHash: await hashPassword(DEMO_PASSWORDS.borrower) },
    { email: david.email, fullName: david.fullName, role: "borrower", customerId: david.id, passwordHash: await hashPassword(DEMO_PASSWORDS.borrower) },
  ]);
  await seedOnboarding({ today, ago, officer, manager, brian, faith, joseph });
  void owner;
  logger.info("Demo data ready");
}

/** A plain placeholder "scan" so demo documents have something to preview. */
function demoScanPng(rgb: [number, number, number], bars: number): Buffer {
  const w = 480, h = 300;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    raw[row] = 0;
    for (let x = 0; x < w; x++) {
      let c: [number, number, number] = [246, 247, 250];
      if (y < 56) c = rgb;
      else if (x > 24 && x < 140 && y > 80 && y < 230) c = [214, 219, 228];
      else {
        for (let b = 0; b < bars; b++) {
          const top = 88 + b * 34;
          if (y >= top && y < top + 12 && x > 168 && x < 168 + 260 - b * 28) c = [196, 202, 214];
        }
      }
      raw.set(c, row + 1 + x * 3);
    }
  }
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

type U = typeof usersTable.$inferSelect;
type C = typeof customersTable.$inferSelect;

/** Online sign-up queue, documents and a contact history, so the review screens have real work in them. */
async function seedOnboarding(x: { today: string; ago: (d: number) => string; officer: U; manager: U; brian: C; faith: C; joseph: C }) {
  const { ago, officer, manager, brian, faith, joseph } = x;
  const s = await getSettings();
  const at = (isoDate: string, hourUtc = 7) => new Date(`${isoDate}T${String(hourUtc).padStart(2, "0")}:00:00Z`);

  const [grace] = await db
    .insert(customersTable)
    .values({
      fullName: "Grace Wambui", email: "grace.wambui@greenleafsalon.co.ke", phone: "+254 724 118 360", nationalId: "36228410",
      location: "Kasarani, Nairobi", kycStatus: "pending", creditScore: 650, source: "self_signup",
      occupation: "Salon owner", monthlyIncome: 180_000, kraPin: "A014227839K", createdAt: at(ago(1), 6),
    })
    .returning();
  const [crv] = await db
    .insert(vehiclesTable)
    .values({
      customerId: grace.id, registrationNumber: "KDB 774Q", make: "Honda", model: "CR-V", year: 2018, color: "Lunar Silver",
      chassisNumber: "RW11804471KE", logbookNumber: "LB-KE-774360", valuationAmount: 2_400_000, valuationConfirmed: false,
      logbookCustodyStatus: "pending_verification", trackerStatus: "not_installed", createdAt: at(ago(1), 6),
    })
    .returning();
  const [graceUser] = await db
    .insert(usersTable)
    .values({ email: grace.email, fullName: grace.fullName, role: "borrower", customerId: grace.id, passwordHash: await hashPassword(DEMO_PASSWORDS.borrower), lastLoginAt: at(ago(1), 7) })
    .returning();
  const p = 900_000, t = 12, r = s.defaultInterestRateMonthly;
  const q = buildSchedule(p, r, t, addMonths(x.today, 1));
  const [loan] = await db
    .insert(loansTable)
    .values({
      loanNumber: "LN-2026-0174", customerId: grace.id, vehicleId: crv.id, principalAmount: p, interestRateMonthly: r, termMonths: t,
      monthlyInstallment: q.monthlyInstallment, totalPayable: q.totalPayable, remainingBalance: q.totalPayable, principalOutstanding: p,
      ltvRatio: ltvPercent(p, crv.valuationAmount), status: "pending_approval", purpose: "Second salon chair set and stock",
      createdById: graceUser.id, channel: "portal", createdAt: at(ago(1), 6),
    })
    .returning();
  const front = demoScanPng([37, 99, 235], 4);
  const back = demoScanPng([30, 64, 175], 3);
  const logbook = demoScanPng([15, 118, 110], 4);
  await db.insert(documentsTable).values([
    { customerId: grace.id, kind: "national_id_front", fileName: "id-front.png", mimeType: "image/png", sizeBytes: front.length, data: front, status: "pending", uploadedById: graceUser.id, createdAt: at(ago(1), 6) },
    { customerId: grace.id, kind: "national_id_back", fileName: "id-back.png", mimeType: "image/png", sizeBytes: back.length, data: back, status: "pending", uploadedById: graceUser.id, createdAt: at(ago(1), 6) },
    { customerId: grace.id, vehicleId: crv.id, kind: "logbook", fileName: "logbook.png", mimeType: "image/png", sizeBytes: logbook.length, data: logbook, status: "pending", uploadedById: graceUser.id, createdAt: at(ago(1), 6) },
    // Faith was onboarded at the branch; her ID is on file but the logbook copy is still outstanding.
    { customerId: faith.id, kind: "national_id_front", fileName: "faith-id-front.png", mimeType: "image/png", sizeBytes: front.length, data: front, status: "pending", uploadedById: officer.id, createdAt: at(ago(5), 8) },
    { customerId: joseph.id, kind: "national_id_front", fileName: "joseph-id-front.png", mimeType: "image/png", sizeBytes: front.length, data: front, status: "accepted", uploadedById: manager.id, reviewedById: manager.id, reviewedAt: at(ago(4), 8), createdAt: at(ago(4), 8) },
    { customerId: joseph.id, kind: "national_id_back", fileName: "joseph-id-back.png", mimeType: "image/png", sizeBytes: back.length, data: back, status: "accepted", uploadedById: manager.id, reviewedById: manager.id, reviewedAt: at(ago(4), 8), createdAt: at(ago(4), 8) },
  ]);
  await db.insert(contactsTable).values([
    { customerId: grace.id, kind: "message", direction: "inbound", body: "Hello, I have uploaded my ID and logbook. When can I bring the car for inspection?", visibleToBorrower: true, createdById: graceUser.id, createdAt: at(ago(1), 7) },
    { customerId: brian.id, kind: "call", direction: "outbound", body: "Called about the missed November installment. Says a client payment is delayed; will pay part this week.", outcome: "promised_to_pay", createdById: officer.id, createdAt: at(ago(12), 9) },
    { customerId: brian.id, kind: "message", direction: "outbound", body: "Hi Brian, your loan LN-2026-0129 is behind. Please pay via Paybill " + s.paybillNumber + " or call us so we can agree a plan.", visibleToBorrower: true, createdById: officer.id, readAt: at(ago(9), 10), createdAt: at(ago(10), 9) },
    { customerId: brian.id, kind: "visit", direction: "outbound", body: "Visited site office in Ruaka. Vehicle seen; tracker unit unplugged. Asked him to have it reconnected.", outcome: "visited", createdById: officer.id, createdAt: at(ago(6), 11) },
    { customerId: faith.id, kind: "note", direction: "internal", body: "NTSA search requested for KDK 556R. Waiting for the original logbook before vault check-in.", createdById: officer.id, createdAt: at(ago(5), 9) },
  ]);
  await db.insert(auditEventsTable).values([
    { actorId: graceUser.id, actorName: grace.fullName, action: "borrower_signed_up", entityType: "customer", entityId: grace.id, summary: `${grace.fullName} signed up online with KDB 774Q (2018 Honda CR-V, estimated KES 2,400,000)`, createdAt: at(ago(1), 6) },
    { actorId: graceUser.id, actorName: grace.fullName, action: "loan_applied", entityType: "loan", entityId: loan.id, summary: `Online application LN-2026-0174 for ${grace.fullName}: KES 900,000 over 12 months at ${r}%/mo`, amount: p, createdAt: at(ago(1), 6) },
  ]);
}
