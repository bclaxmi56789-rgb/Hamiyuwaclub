import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  validateReceipt,
  validateReference,
  validateDateInFiscalYear,
  calculateTheliBooking,
  buildRemainingTheliItem,
  type Person,
  type Receipt,
  type PlanItem,
  DEFAULT_PLANS,
  type ReceiptMonthItem,
  type TheliStockItem,
} from "./receipt-rules";

export const getReceiptData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ ward: z.string().regex(/^[1-9]\d?$/), year: z.number().int() }))
  .handler(async ({ data, context }) => {
    const { supabase } = context;

    const fetchPeople = async (): Promise<Person[]> => {
      const first = await supabase
        .from("customer_master")
        .select("*", { count: "exact" })
        .eq("ward", data.ward)
        .order("card")
        .range(0, 999);
      if (first.error) throw new Error("Could not load customer master.");
      const people: Person[] = [...first.data];
      const total = first.count ?? people.length;
      if (first.data.length === 1000 && total > 1000) {
        const offsets: number[] = [];
        for (let start = 1000; start < total; start += 1000) offsets.push(start);
        const rest = await Promise.all(
          offsets.map((start) =>
            supabase
              .from("customer_master")
              .select("*")
              .eq("ward", data.ward)
              .order("card")
              .range(start, start + 999),
          ),
        );
        for (const page of rest) {
          if (page.error) throw new Error("Could not load customer master.");
          people.push(...page.data);
        }
      }
      return people;
    };

    const [people, receipts, counter, paid, plansRes] = await Promise.all([
      fetchPeople(),
      supabase
        .from("ward_receipts")
        .select("id,payload")
        .eq("ward", data.ward)
        .eq("fiscal_year", data.year)
        .order("no", { ascending: false })
        .limit(15),
      supabase
        .from("receipt_counters")
        .select("last_number")
        .eq("ward", data.ward)
        .eq("fiscal_year", data.year)
        .maybeSingle(),
      supabase
        .from("receipt_month_payments")
        .select("card,month,fiscal_year", { count: "exact" })
        .eq("ward", data.ward)
        .order("card")
        .order("month")
        .range(0, 999),
      supabase
        .from("plan_master")
        .select("*")
        .eq("owner_id", context.userId)
        .eq("is_active", true)
        .order("chargeable_amount"),
    ]);
    if (receipts.error || counter.error || paid.error)
      throw new Error("Could not load receipt records.");
    const plans: PlanItem[] =
      plansRes.data && !plansRes.error && plansRes.data.length > 0
        ? (plansRes.data as PlanItem[])
        : [];
    // Paginate any remaining paid months in parallel; the recent receipt list intentionally shows only 15.
    const payments = paid.data.map((p) => ({ card: p.card, month: p.month, year: p.fiscal_year }));
    const totalPaid = paid.count ?? payments.length;
    if (paid.data.length === 1000 && totalPaid > 1000) {
      const offsets: number[] = [];
      for (let start = 1000; start < totalPaid; start += 1000) offsets.push(start);
      const rest = await Promise.all(
        offsets.map((start) =>
          supabase
            .from("receipt_month_payments")
            .select("card,month,fiscal_year")
            .eq("ward", data.ward)
            .order("card")
            .order("month")
            .range(start, start + 999),
        ),
      );
      for (const page of rest) {
        if (page.error) throw new Error("Could not load paid months.");
        payments.push(
          ...page.data.map((p) => ({ card: p.card, month: p.month, year: p.fiscal_year })),
        );
      }
    }
    return {
      people,
      receipts: receipts.data.map((r) => ({ ...(r.payload as unknown as Receipt), id: r.id })),
      nextNo: (counter.data?.last_number ?? 0) + 1,
      payments,
      plans,
    };
  });

/** Look up a customer by card number across all wards (scanner fallback). */
export const lookupCustomerByCard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ card: z.string().trim().min(1).max(30) }))
  .handler(async ({ data, context }) => {
    try {
      let res = await context.supabase
        .from("customer_master")
        .select("*")
        .eq("card", data.card.trim())
        .limit(1);
      if (!res.error && res.data?.[0]) return res.data[0];
      const norm = data.card.replace(/\D/g, "").replace(/^0+/, "");
      if (norm && norm !== data.card.trim()) {
        res = await context.supabase
          .from("customer_master")
          .select("*")
          .eq("card", norm)
          .limit(1);
        if (!res.error && res.data?.[0]) return res.data[0];
      }
      return null;
    } catch {
      return null;
    }
  });

export const saveReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      card: z.string().trim().max(20),
      year: z.string().regex(/^\d{4}$/),
      name: z.string().trim().min(1).max(100),
      ward: z.string().regex(/^[1-9]\d?$/),
      tole: z.string().trim().min(1).max(80),
      phone: z.string(),
      date: z.string(),
      mode: z.string(),
      months: z
        .array(
          z.object({
            m: z.number().int().min(0).max(11),
            amt: z.number().positive(),
            year: z.number().int().min(2079).max(2099).optional(),
          }),
        )
        .min(1),
      ref: z.string().trim().min(1).max(40),
      accountId: z.string().optional(),
      accountName: z.string().optional(),
      booked_by_name: z.string().optional(),
      booked_by_id: z.string().optional(),
      user_name: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const months = data.months as ReceiptMonthItem[];
    const error =
      validateReference(data.ref) ||
      validateDateInFiscalYear(data.date, Number(data.year), "रसिद मिति") ||
      validateReceipt(data, data.date, data.mode, months);
    if (error) throw new Error(error);
    // Payment must come from a cash/bank account registered in नगद तथा बैंक मास्टर
    if (data.accountId) {
      const ensureAccount = await context.supabase
        .from("rp_accounts")
        .select("id,name")
        .eq("id", data.accountId)
        .eq("owner_id", context.userId)
        .maybeSingle();
      if (ensureAccount.error) throw new Error(ensureAccount.error.message);
      if (!ensureAccount.data)
        throw new Error(
          "छानिएको खाता फेला परेन। नगद तथा बैंक मास्टर (Receipts & Payments) मा खाता थप्नुहोस्।",
        );
    } else if (data.accountName === undefined) {
      const exists = await context.supabase
        .from("rp_accounts")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", context.userId);
      if (!exists.error && (exists.count ?? 0) > 0) {
        throw new Error(
          "कुन नगद/बैंक खाताबाट भुक्तानी भयो छान्नुहोस्। (खाता: नगद तथा बैंक मास्टर)",
        );
      }
    }
    const bookedByName =
      data.booked_by_name ||
      data.user_name ||
      (context.userEmail ? context.userEmail.split("@")[0] : "Admin");
    const payloadData = {
      ...data,
      booked_by_name: bookedByName,
      user_name: bookedByName,
    };
    const result = await context.supabase.rpc("save_ward_receipt", { p: payloadData });
    if (result.error) {
      if (result.error.message.includes("Card number not found"))
        throw new Error("Card number not found. Leave it blank to create a new member.");
      if (result.error.code === "23505")
        throw new Error(
          result.error.message.includes("ref")
            ? "This reference number is already used. Enter a different one."
            : "A selected month is already paid. Refresh the records and try again.",
        );
      throw new Error(result.error.message || "Receipt could not be saved. Please try again.");
    }
    return result.data as unknown as Receipt;
  });

/** Convert a theli's full booked amount (काटिएको रकम) into a real ward receipt. */
export const convertTheliBalanceToReceipt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      item_id: z.string().trim().min(1),
      ward: z.string().trim().min(1),
      fiscal_year: z.string().trim().min(1),
      theli_no: z.number().int().optional().default(0),
      range_from: z.string().trim().default(""),
      range_to: z.string().trim().default(""),
      last_voucher_booked: z.string().trim().default(""),
      issued_to_name: z.string().trim().default(""),
      municipality: z.string().trim().default(""),
      amount: z.number().positive("रकम शून्य वा कम हुन सक्दैन"),
      date: z.string().trim().min(1, "मिति आवश्यक छ"),
      /** Split of the amount into cash/bank accounts */
      allocations: z
        .array(
          z.object({
            account_id: z.string().trim().min(1, "नगद वा बैंक खाता छान्नुहोस्"),
            account_name: z.string().trim().default(""),
            mode: z.string().trim().default("नगद (Cash)"),
            amount: z.number().positive("रकम शून्य वा कम हुन सक्दैन"),
          }),
        )
        .min(1, "कम्तिमा एउटा खाता छान्नुहोस्"),
    }),
  )
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const fy = Number(data.fiscal_year.split("/")[0]);
    if (!fy) throw new Error("आर्थिक वर्ष पढ्न सकिएन।");

    // The full booked amount (काटिएको रकम) becomes the receipt
    let balance = Math.round(data.amount * 100) / 100;
    let currentItem: TheliStockItem | null = null;
    let leftoverRange: { from: string; to: string; count: number } | null = null;
    try {
      const res = await supabase
        .from("theli_stock_items")
        .select("*")
        .eq("id", data.item_id)
        .eq("owner_id", context.userId)
        .maybeSingle();
      if (!res.error && res.data) {
        currentItem = res.data as unknown as TheliStockItem;
        if (currentItem.converted_to_receipt === true)
          throw new Error("यो थेली पहिले नै रूपान्तरित भइसकेको छ (रूपान्तरित)। दोब्बा रूपान्तरण गर्न सकिँदैन।");
        const dbBooked = Math.round(Number(currentItem.amount_booked) * 100) / 100;
        if (data.amount > 0) {
          balance = Math.round(data.amount * 100) / 100;
        } else if (dbBooked > 0) {
          balance = dbBooked;
        }
        // Unbooked voucher range that must stay with the collector after this
        // conversion so it can be reported / converted separately later.
        const booking = calculateTheliBooking(
          currentItem,
          data.last_voucher_booked || currentItem.last_voucher_booked,
        );
        leftoverRange =
          booking.remainingRange &&
          booking.remainingRange.count > 0 &&
          booking.remainingRange.count < currentItem.total_vouchers
            ? booking.remainingRange
            : null;
      }
    } catch (e) {
      if (e instanceof Error && (e.message.includes("काटिएको रकम") || e.message.includes("रूपान्तरित")))
        throw e;
    }

    if (balance <= 0) {
      throw new Error("भुक्तानी गर्नका लागि रकम शून्य भन्दा ठूलो हुनुपर्छ।");
    }

    // Allocation split must cover the whole booked amount
    const allocatedTotal =
      Math.round(data.allocations.reduce((s, a) => s + Number(a.amount || 0), 0) * 100) / 100;
    if (allocatedTotal !== balance) {
      throw new Error(
        `खाता बाँडफाँड (रु. ${allocatedTotal.toLocaleString("en-IN")}) र काटिएको रकम (रु. ${balance.toLocaleString("en-IN")}) बराबर हुनुपर्छ।`,
      );
    }

    // Allocate the next receipt number: read, insert receipt, then advance the counter
    const counterRes = await supabase
      .from("receipt_counters")
      .select("last_number")
      .eq("owner_id", context.userId)
      .eq("ward", data.ward)
      .eq("fiscal_year", fy)
      .maybeSingle();
    if (counterRes.error) throw new Error(counterRes.error.message);
    const no = (Number(counterRes.data?.last_number) || 0) + 1;

    let ref = `${data.last_voucher_booked || data.range_to || data.range_from}-आ${
      data.ward
    }-${data.fiscal_year}`;
    const card = `TH${String(data.theli_no || 0).padStart(4, "0")}`;
    const payerName = data.issued_to_name || "थेली संकलन (लेजर रूपान्तरण)";
    const payload = {
      card,
      name: payerName,
      ward: data.ward,
      tole: data.municipality,
      phone: "",
      date: data.date,
      year: String(fy),
      mode: data.allocations.length === 1 ? data.allocations[0]!.mode || "नगद (Cash)" : "",
      months: [{ m: 0, amt: balance }],
      ...(data.allocations.length === 1
        ? {
            accountId: data.allocations[0]!.account_id,
            accountName: data.allocations[0]!.account_name,
          }
        : {}),
      no,
      ref,
      total: balance,
    } satisfies Receipt;

    // Theli conversion cards are not People-Master customers, so bypass the
    // customer-card RPC and insert the owner-scoped ward receipt directly.
    // Nothing is written to receipt_month_payments — no member month is marked paid.
    let inserted = await supabase.from("ward_receipts").insert({
      owner_id: context.userId,
      ward: data.ward,
      fiscal_year: fy,
      no,
      card,
      receipt_date: data.date,
      ref,
      payload,
    });
    if (inserted.error && inserted.error.code === "23505") {
      // Disambiguate ref on collision
      ref = `${ref}-${Date.now().toString(36).slice(-4)}`;
      const retryPayload = { ...payload, ref };
      inserted = await supabase.from("ward_receipts").insert({
        owner_id: context.userId,
        ward: data.ward,
        fiscal_year: fy,
        no,
        card,
        receipt_date: data.date,
        ref,
        payload: retryPayload,
      });
    }
    if (inserted.error) {
      if (inserted.error.code === "23505" && inserted.error.message.includes("ref"))
        throw new Error("यो सिरियल पहिले नै रसिदमा प्रयोग भइसकेको छ।");
      throw new Error(inserted.error.message || "रसिद सुरक्षित भएन।");
    }
    // Confirm final counter state
    await supabase
      .from("receipt_counters")
      .upsert(
        { owner_id: context.userId, ward: data.ward, fiscal_year: fy, last_number: no },
        { onConflict: "owner_id,ward,fiscal_year" },
      );
    const receipt = {
      ...(inserted.data?.[0]?.id ? { id: inserted.data[0].id } : {}),
      ...payload,
    } as unknown as Receipt;

    // Post each allocation into its cash/bank account (Receipts & Payments)
    const postedRefs: string[] = [];
    for (const alloc of data.allocations) {
      try {
        const rpc = await context.supabase.rpc("save_rp_transaction", {
          p: {
            txn_type: "receipt",
            txn_date: data.date,
            account_id: alloc.account_id,
            to_account_id: "",
            party_type: "",
            party_id: "",
            party_name: payerName,
            amount: Math.round(Number(alloc.amount) * 100) / 100,
            remarks: `थेली रूपान्तरण — ${data.range_from || ""}–${data.range_to || ""}${
              data.fiscal_year ? ` (आ.व. ${data.fiscal_year})` : ""
            }`,
            manual_ref: "",
          },
        });
        if (
          !rpc.error &&
          rpc.data &&
          typeof (rpc.data as Record<string, unknown>)?.["ref_no"] === "string"
        ) {
          postedRefs.push(String((rpc.data as Record<string, unknown>)["ref_no"]));
        }
      } catch {
        // RP module may not be migrated — the receipt itself is still saved
      }
    }

    // Mark the full booked amount as converted: बुझाएको = काटिएको, बाँकी अन्तर = 0
    try {
      const current = await supabase
        .from("theli_stock_items")
        .select("amount_booked,amount_obtained,issued_to_id,issued_to_name,supervisor_name,ward,range_from,range_to,theli_no")
        .eq("id", data.item_id)
        .eq("owner_id", context.userId)
        .maybeSingle();
      if (!current.error && current.data) {
        const booked = Math.max(
          Math.round(Number(current.data.amount_booked) * 100) / 100,
          balance,
        );

        // Keep the unbooked range with the same collector as a fresh active theli
        // so it can be reported and converted separately later. Ensure it exists
        // BEFORE detaching it from the parent so a failed insert can't lose it.
        let childEnsured = !leftoverRange;
        if (leftoverRange && currentItem) {
          const child = buildRemainingTheliItem(
            currentItem,
            leftoverRange,
            `th-rem-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
          );
          try {
            const existing = await supabase
              .from("theli_stock_items")
              .select("id")
              .eq("owner_id", context.userId)
              .eq("ward", child.ward)
              .eq("fiscal_year", child.fiscal_year)
              .eq("range_from", child.range_from)
              .eq("range_to", child.range_to)
              .limit(1);
            if (existing.error) {
              childEnsured = false;
            } else if ((existing.data?.length ?? 0) > 0) {
              childEnsured = true;
            } else {
              const ins = await supabase
                .from("theli_stock_items")
                .insert({ ...child, owner_id: context.userId });
              if (!ins.error) {
                childEnsured = true;
              } else {
                const retry = await supabase
                  .from("theli_stock_items")
                  .insert({ ...child, batch_id: null, owner_id: context.userId });
                childEnsured = !retry.error;
              }
            }
          } catch {
            childEnsured = false;
          }
        }

        const updatePayload: Record<string, unknown> = {
          amount_booked: booked,
          amount_obtained: booked,
          balance: 0,
          converted_to_receipt: true,
          status: "completed",
          last_voucher_booked: data.last_voucher_booked || data.range_to,
          updated_at: new Date().toISOString(),
        };
        // Detach the leftover range only once its own active theli exists;
        // otherwise the fetch self-heal will retry later.
        if (childEnsured) {
          updatePayload["remaining_vouchers_count"] = 0;
          updatePayload["remaining_range_from"] = "";
          updatePayload["remaining_range_to"] = "";
          updatePayload["is_remaining_open"] = false;
        }
        await supabase
          .from("theli_stock_items")
          .update(updatePayload)
          .eq("id", data.item_id)
          .eq("owner_id", context.userId);

        // Also add entry to theli_logs for the daily ledger
        try {
          await supabase.from("theli_logs").insert({
            id: `th-conv-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
            owner_id: context.userId,
            log_date: data.date,
            ward: current.data.ward || data.ward,
            employee_id: current.data.issued_to_id || "",
            employee_name: current.data.issued_to_name || data.issued_to_name || "काउन्टर दाखिला",
            supervisor_name: current.data.supervisor_name || "",
            opening_balance: 0,
            out_entries: [
              {
                from: data.range_from || current.data.range_from || "",
                to: data.last_voucher_booked || data.range_to || current.data.range_to || "",
                count: Number(currentItem?.booked_vouchers_count) || 0,
              },
            ],
            closing_serial: data.last_voucher_booked || data.range_to || "",
            amount: booked,
            cleared_amount: booked,
            remarks: `थेली भुक्तानी दाखिला (रसिद नं. ${receipt.receipt_no}): ${data.range_from}–${data.last_voucher_booked || data.range_to}`,
            cancelled_count: 0,
            net_valid_count: 0,
            updated_at: new Date().toISOString(),
          });
        } catch {}
      }
    } catch {}

    return {
      success: true,
      receipt,
      amount: balance,
      rp_refs: postedRefs,
      allocations: data.allocations,
    };
  });
