import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  assertAdminRole,
  checkRateLimit,
  clearRateLimit,
  getClientIpHint,
  hashSecret,
  signRoleToken,
  verifySecret,
} from "./security.server";
import {
  DEFAULT_PLANS,
  fiscalYear,
  FISCAL_YEARS,
  RP_REF_PREFIX,
  rpReference,
  type Person,
  type Receipt,
  type PlanItem,
  type TripLogEntry,
  type ToleMasterItem,
  type Member,
  type BODMember,
  type Employee,
  type EmployeeOfferLetter,
  type PayrollRecord,
  nextOfferNo,
  offerFiscalYear,
  normalizeOfferDetails,
  type ClubEvent,
  type EventMinutes,
  type Vendor,
  type VendorLedgerEntry,
  type ExpenseRecord,
  type ItemMaster,
  type FixedAssetMaster,
  type PurchaseRequisition,
  type RPTxnType,
  type TheliLog,
  type TheliRangeEntry,
  type TheliStockBatch,
  type TheliStockItem,
  calculateTheliStockCounts,
  generateTheliRanges,
  calculateTheliBooking,
  buildRemainingTheliItem,
} from "./receipt-rules";

import { z } from "zod";
export const getWorkspaceData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const fetchPeople = async (): Promise<Person[]> => {
      const first = await context.supabase
        .from("customer_master")
        .select("*", { count: "exact" })
        .eq("owner_id", context.userId)
        .order("id")
        .range(0, 999);
      if (first.error) throw new Error("Customer records could not be loaded.");
      const people: Person[] = [...first.data];
      const total = first.count ?? people.length;
      if (first.data.length === 1000 && total > 1000) {
        const offsets: number[] = [];
        for (let offset = 1000; offset < total; offset += 1000) offsets.push(offset);
        const rest = await Promise.all(
          offsets.map((offset) =>
            context.supabase
              .from("customer_master")
              .select("*")
              .eq("owner_id", context.userId)
              .order("id")
              .range(offset, offset + 999),
          ),
        );
        for (const r of rest) {
          if (r.error) throw new Error("Customer records could not be loaded.");
          people.push(...r.data);
        }
      }
      return people;
    };

    const fetchReceipts = async (): Promise<Receipt[]> => {
      const first = await context.supabase
        .from("ward_receipts")
        .select("id,payload", { count: "exact" })
        .eq("owner_id", context.userId)
        .order("created_at", { ascending: false })
        .order("id")
        .range(0, 999);
      if (first.error) throw new Error("Receipt records could not be loaded.");
      const mapRow = (r: { id: string; payload: unknown }) => ({
        ...(r.payload as unknown as Receipt),
        id: r.id,
      });
      const receipts: Receipt[] = first.data.map(mapRow);
      const total = first.count ?? receipts.length;
      if (first.data.length === 1000 && total > 1000) {
        const offsets: number[] = [];
        for (let offset = 1000; offset < total; offset += 1000) offsets.push(offset);
        const rest = await Promise.all(
          offsets.map((offset) =>
            context.supabase
              .from("ward_receipts")
              .select("id,payload")
              .eq("owner_id", context.userId)
              .order("created_at", { ascending: false })
              .order("id")
              .range(offset, offset + 999),
          ),
        );
        for (const r of rest) {
          if (r.error) throw new Error("Receipt records could not be loaded.");
          receipts.push(...r.data.map(mapRow));
        }
      }
      return receipts;
    };

    const fetchPlans = async (): Promise<PlanItem[]> => {
      const plans: PlanItem[] = [];
      try {
        const planRes = await context.supabase
          .from("plan_master")
          .select("*")
          .eq("owner_id", context.userId)
          .order("created_at", { ascending: true });
        if (!planRes.error && planRes.data && planRes.data.length > 0) {
          plans.push(
            ...planRes.data.map((p) => ({
              id: p.id,
              name: p.name,
              uom: p.uom || "महिना (Month)",
              rate: Number(p.rate) || Number(p.amount) || 0,
              trips: Number(p.trips ?? p.no_of_trips ?? 1) || 1,
              no_of_trips: Number(p.no_of_trips ?? p.trips ?? 1) || 1,
              amount: Number(p.amount) || 0,
              incentive: Number(p.incentive) || 0,
              chargeable_amount: Number(p.chargeable_amount) || 0,
              description: p.description ?? "",
              is_active: p.is_active ?? true,
            })),
          );
        }
      } catch {}
      return plans;
    };

    const fetchTrips = async (): Promise<TripLogEntry[]> => {
      const trips: TripLogEntry[] = [];
      try {
        const first = await context.supabase
          .from("trip_log")
          .select("*", { count: "exact" })
          .eq("owner_id", context.userId)
          .order("logged_at", { ascending: false })
          .range(0, 999);
        if (first.error) return trips;
        trips.push(...(first.data as unknown as TripLogEntry[]));
        const total = first.count ?? trips.length;
        if (first.data.length === 1000 && total > 1000) {
          const offsets: number[] = [];
          for (let offset = 1000; offset < total; offset += 1000) offsets.push(offset);
          const rest = await Promise.all(
            offsets.map((offset) =>
              context.supabase
                .from("trip_log")
                .select("*")
                .eq("owner_id", context.userId)
                .order("logged_at", { ascending: false })
                .range(offset, offset + 999),
            ),
          );
          for (const tripRes of rest) {
            if (tripRes.error) break;
            trips.push(...(tripRes.data as unknown as TripLogEntry[]));
          }
        }
      } catch {}
      return trips;
    };

    const fetchToles = async (): Promise<ToleMasterItem[]> => {
      try {
        const res = await context.supabase
          .from("tole_master")
          .select("*")
          .eq("owner_id", context.userId)
          .order("ward", { ascending: true })
          .order("tole", { ascending: true })
          .limit(5000);
        if (res.error) return [];
        const rows = (res.data ?? []) as unknown as ToleMasterItem[];
        const synced = await runCleanUniqueWard10Sync(context.supabase, context.userId, rows, {
          onlyIfNeeded: true,
        });
        return synced.rows;
      } catch {
        return [];
      }
    };

    // Parallel fetch: run customer_master, ward_receipts, plan_master, trip_log, and tole_master concurrently
    const [people, receipts, plans, trips, toles] = await Promise.all([
      fetchPeople(),
      fetchReceipts(),
      fetchPlans(),
      fetchTrips(),
      fetchToles(),
    ]);

    return { people, receipts, plans, trips, toles, checkedAt: new Date().toISOString() };
  });

export const saveCustomer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      district: z.string().trim().max(80).optional().default(""),
      municipality: z.string().trim().max(80).optional().default(""),
      ward: z.string().regex(/^[1-9]\d?$/),
      card: z.string().trim().max(20).optional().default(""),
      name: z.string().trim().max(100).optional().default(""),
      tole: z.string().trim().max(120).optional().default(""),
      home_available: z.boolean().optional().default(true),
      phone: z.string().trim().optional().default(""),
      email: z.string().trim().max(100).optional().default(""),
      pan: z.string().trim().max(20).optional().default(""),
      full_address: z.string().trim().max(250).optional().default(""),
      plan: z.string().trim().max(250).optional().default(""),
      plan_id: z.string().trim().max(250).optional().default(""),
      plans: z
        .array(
          z.object({
            plan_id: z.string(),
            name: z.string(),
            amount: z.number().optional(),
            incentive: z.number().optional(),
            chargeable_amount: z.number(),
            uom: z.string().optional(),
            quantity: z.number().optional().default(1),
            trips: z.number().optional().default(1),
            no_of_trips: z.number().optional().default(1),
          }),
        )
        .optional(),
      joining_date: z.string().trim().max(20).optional().default(""),
      latitude: z.number().nullable().optional(),
      longitude: z.number().nullable().optional(),
      gps_accuracy: z.number().nullable().optional(),
      locality_photo: z.string().trim().max(600).optional().default(""),
      nature: z.string().trim().max(80).optional().default(""),
      place_detail: z.string().trim().max(200).optional().default(""),
      home_area_sqft: z.number().min(0).nullable().optional(),
      no_of_floors: z.number().int().min(0).nullable().optional(),
      no_of_rooms: z.number().int().min(0).nullable().optional(),
      no_of_rental_rooms: z.number().int().min(0).nullable().optional(),
      ghardhani_name: z.string().trim().max(100).optional().default(""),
      ghardhani_ref: z
        .string()
        .trim()
        .max(40)
        .regex(/^([1-9][0-9]*:[0-9]{1,20})?$/, "Invalid ghardhani reference")
        .optional()
        .default(""),
      opening_dues: z
        .array(
          z.object({
            fy: z.number(),
            month: z.number().min(0).max(11),
            amount: z.number().min(0),
          }),
        )
        .optional()
        .default([]),
    }),
  )
  .handler(async ({ data, context }) => {
    const isHomeAvailable = data.home_available !== false;
    const resolvedName =
      data.name.trim() || (isHomeAvailable ? "" : "घरमा नभेटिएको (Pending)");
    const resolvedTole = data.tole.trim() || (isHomeAvailable ? "" : "अज्ञात");
    if (isHomeAvailable && !resolvedName) {
      throw new Error("ग्राहकको नाम (Name) अनिवार्य छ।");
    }
    if (isHomeAvailable && !resolvedTole) {
      throw new Error("टोल (Tole) अनिवार्य छ।");
    }
    const {
      SURKHET_DISTRICT,
    } = await import("./locations");
    const {
      normalizeDistrictName,
      normalizeMunicipalityName,
    } = await import("./geo");
    const cleanDistrict = normalizeDistrictName(data.district) || data.district.trim() || SURKHET_DISTRICT;
    const cleanMuni =
      normalizeMunicipalityName(data.municipality) || data.municipality.trim() || "वीरेन्द्रनगर नगरपालिका";
    const cleanWard = data.ward.trim();

    if (isHomeAvailable && resolvedTole) {
      // Check Tole Master entries for this normalized municipality + ward.
      // Populated wards (e.g., Ward 10) require selecting from the official ward list;
      // unpopulated wards automatically register new toles into tole_master.
      const tmCheck = await context.supabase
        .from("tole_master")
        .select("id, municipality, ward, tole")
        .eq("owner_id", context.userId)
        .eq("is_active", true)
        .limit(5000);
      if (!tmCheck.error) {
        const tmRows = (tmCheck.data ?? []) as Array<{
          municipality?: string;
          ward?: string;
          tole?: string;
        }>;
        const wardRows = tmRows.filter(
          (t) =>
            (t.ward || "").trim() === cleanWard &&
            (!cleanMuni ||
              !t.municipality ||
              normalizeMunicipalityName(t.municipality) === cleanMuni),
        );
        if (wardRows.length > 0) {
          const matched = wardRows.some((t) => (t.tole || "").trim() === resolvedTole);
          if (!matched) {
            throw new Error(
              `वडा ${cleanWard} को सूचीमा टोल "${resolvedTole}" फेला परेन। कृपया सूचीबाट टोल छान्नुहोस्।`,
            );
          }
        } else {
          // Unpopulated ward: automatically register this tole into tole_master cleanly
          await context.supabase
            .from("tole_master")
            .upsert(
              {
                owner_id: context.userId,
                district: cleanDistrict,
                municipality: cleanMuni,
                ward: cleanWard,
                tole: resolvedTole,
                is_active: true,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "owner_id,district,municipality,ward,tole" },
            );
        }
      }
    }
    if (data.phone && !/^9\d{9}$/.test(data.phone)) {
      throw new Error("Contact number must be 10 digits starting with 9.");
    }
    if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) {
      throw new Error("इमेल ढाँचा मिलेन (Invalid email format).");
    }
    const effectivePlan = isHomeAvailable ? data.plan : "";
    const effectivePlanId = isHomeAvailable ? data.plan_id : "";
    const effectivePlans = isHomeAvailable ? data.plans : [];
    // Card numbers are auto-generated and immutable. Only accept a card field
    // when it identifies an existing customer in this ward (edit flow).
    const requestedCard = data.card.trim();
    let effectiveCard = "";
    if (requestedCard) {
      const existingCard = await context.supabase
        .from("customer_master")
        .select("card")
        .eq("owner_id", context.userId)
        .eq("ward", cleanWard)
        .eq("card", requestedCard)
        .limit(1);
      if (!existingCard.error && (existingCard.data ?? []).length > 0) {
        effectiveCard = requestedCard;
      }
    }
    const normalizedPayload = {
      ...data,
      card: effectiveCard,
      district: cleanDistrict,
      municipality: cleanMuni,
      ward: cleanWard,
      name: resolvedName,
      tole: resolvedTole,
      home_available: isHomeAvailable,
      plan: effectivePlan,
      plan_id: effectivePlanId,
      plans: effectivePlans,
    };
    const rpcRes = await context.supabase.rpc("save_customer_master", { p: normalizedPayload });
    if (!rpcRes.error) {
      const savedRow = rpcRes.data as unknown as Person | null;
      if (savedRow?.card) {
        await context.supabase
          .from("customer_master")
          .update({ home_available: isHomeAvailable })
          .eq("owner_id", context.userId)
          .eq("ward", savedRow.ward || data.ward)
          .eq("card", savedRow.card);
      }
      return { ...(savedRow as Person), home_available: isHomeAvailable };
    }
    let card = effectiveCard;
    if (!card) {
      const counter = await context.supabase
        .from("member_counters")
        .select("last_number")
        .eq("owner_id", context.userId)
        .maybeSingle();
      let nextNum: number;
      if (!counter.error && counter.data) {
        nextNum = Number(counter.data.last_number || 0) + 1;
      } else {
        const cardsRes = await context.supabase
          .from("customer_master")
          .select("card")
          .eq("owner_id", context.userId);
        const existingCards = (cardsRes.error ? [] : (cardsRes.data ?? [])) as { card: string }[];
        const maxUsed = existingCards.reduce((m, row) => {
          const n = /^0*[1-9]\d*$/.test(row.card) ? parseInt(row.card, 10) : 0;
          return Math.max(m, n);
        }, 0);
        nextNum = maxUsed + 1;
      }
      await context.supabase
        .from("member_counters")
        .upsert({ owner_id: context.userId, last_number: nextNum });
      card = String(nextNum).padStart(4, "0");
    }
    const upsertPayload: Record<string, unknown> = {
      owner_id: context.userId,
      ward: cleanWard,
      card,
      name: resolvedName,
      tole: resolvedTole,
      phone: data.phone,
      home_available: isHomeAvailable,
    };
    // Include new fields only when provided (safe if migration 0004/0005/0006 applied)
    if (cleanDistrict) upsertPayload.district = cleanDistrict;
    if (cleanMuni) upsertPayload.municipality = cleanMuni;
    if (data.email) upsertPayload.email = data.email;
    if (data.pan) upsertPayload.pan = data.pan;
    if (data.full_address) upsertPayload.full_address = data.full_address;
    if (!isHomeAvailable) {
      upsertPayload.plan = "";
      upsertPayload.plan_id = "";
      upsertPayload.plans = [];
    } else {
      if (effectivePlan) upsertPayload.plan = effectivePlan;
      if (effectivePlanId) upsertPayload.plan_id = effectivePlanId;
      if (effectivePlans) upsertPayload.plans = effectivePlans;
    }
    if (data.joining_date) upsertPayload.joining_date = data.joining_date;
    if (data.latitude != null) upsertPayload.latitude = data.latitude;
    if (data.longitude != null) upsertPayload.longitude = data.longitude;
    if (data.gps_accuracy != null) upsertPayload.gps_accuracy = data.gps_accuracy;
    if (data.locality_photo) upsertPayload.locality_photo = data.locality_photo;
    if (data.nature) upsertPayload.nature = data.nature;
    if (data.place_detail) upsertPayload.place_detail = data.place_detail;
    if (data.home_area_sqft != null) upsertPayload.home_area_sqft = data.home_area_sqft;
    if (data.no_of_floors != null) upsertPayload.no_of_floors = data.no_of_floors;
    if (data.no_of_rooms != null) upsertPayload.no_of_rooms = data.no_of_rooms;
    if (data.no_of_rental_rooms != null) upsertPayload.no_of_rental_rooms = data.no_of_rental_rooms;
    if (data.ghardhani_name) upsertPayload.ghardhani_name = data.ghardhani_name;
    if (data.ghardhani_ref) upsertPayload.ghardhani_ref = data.ghardhani_ref;
    if (data.opening_dues !== undefined) upsertPayload.opening_dues = data.opening_dues;

    let insertRes = await context.supabase
      .from("customer_master")
      .upsert(upsertPayload, { onConflict: "owner_id,ward,card" })
      .select("*")
      .single();

    // If new columns are missing in Supabase schema cache, gracefully fall back to base columns
    if (
      insertRes.error &&
      (insertRes.error.message?.includes("schema cache") ||
        insertRes.error.message?.includes("column"))
    ) {
      insertRes = await context.supabase
        .from("customer_master")
        .upsert(
          {
            owner_id: context.userId,
            ward: data.ward,
            card,
            name: resolvedName,
            tole: resolvedTole,
            phone: data.phone,
          },
          { onConflict: "owner_id,ward,card" },
        )
        .select("*")
        .single();

      if (!insertRes.error && insertRes.data) {
        return {
          ...insertRes.data,
          ...data,
          card,
        } as Person;
      }
    }

    if (insertRes.error) {
      throw new Error(insertRes.error.message || "Could not save customer.");
    }
    return insertRes.data as Person;
  });

export const bulkRenameTole = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      fromToles: z.array(z.string().trim().min(1).max(80)).min(1),
      toTole: z.string().trim().min(1).max(80),
    }),
  )
  .handler(async ({ data, context }) => {
    const cleanTarget = data.toTole.trim();
    const sources = Array.from(new Set(data.fromToles.map((t) => t.trim()).filter(Boolean)));
    if (!sources.length) {
      throw new Error("कम्तीमा एउटा टोल छान्नुहोस् (Select at least one source tole).");
    }

    let customersUpdatedCount = 0;
    let receiptsUpdatedCount = 0;
    const sb = context.supabase as any;

    const rpcRename = await sb.rpc("rename_tole_everywhere", {
      from_toles: sources,
      to_tole: cleanTarget,
      filter_ward: null,
    });

    if (!rpcRename.error && rpcRename.data && typeof rpcRename.data === "object") {
      const payload = rpcRename.data as Record<string, unknown>;
      customersUpdatedCount = Number(payload["customersUpdated"]) || 0;
      receiptsUpdatedCount = Number(payload["receiptsUpdated"]) || 0;
    } else {
      const { data: updatedCustomers, error: custErr } = await sb
        .from("customer_master")
        .update({ tole: cleanTarget })
        .eq("owner_id", context.userId)
        .in("tole", sources)
        .select("id");

      if (custErr) {
        throw new Error(custErr.message || "Could not update customer toles.");
      }
      customersUpdatedCount = updatedCustomers?.length ?? 0;

      // Also update matching receipts' JSON payload when permitted
      try {
        const rcptRows = await sb
          .from("ward_receipts")
          .select("id, payload")
          .eq("owner_id", context.userId)
          .limit(5000);
        if (!rcptRows.error && rcptRows.data) {
          const sourceSet = new Set(sources);
          for (const r of rcptRows.data as Array<{ id: string; payload: Record<string, unknown> }>) {
            const rawTole = r.payload?.["tole"];
            const curTole = typeof rawTole === "string" ? rawTole.trim() : "";
            if (!sourceSet.has(curTole) || curTole === cleanTarget) continue;
            const updR = await sb
              .from("ward_receipts")
              .update({ payload: { ...r.payload, tole: cleanTarget } })
              .eq("owner_id", context.userId)
              .eq("id", r.id);
            if (!updR.error) receiptsUpdatedCount += 1;
          }
        }
      } catch {
        // ward_receipts is immutable without SECURITY DEFINER RPC
      }
    }

    // Keep tole_master synced when renaming/merging
    try {
      const sourceRows = await context.supabase
        .from("tole_master")
        .select("id, district, municipality, ward, tole")
        .eq("owner_id", context.userId)
        .in("tole", sources);
      if (!sourceRows.error && sourceRows.data?.length) {
        const first = sourceRows.data[0] as {
          district?: string;
          municipality?: string;
          ward?: string;
        };
        await context.supabase.from("tole_master").upsert(
          {
            owner_id: context.userId,
            district: first.district || "सुर्खेत",
            municipality: first.municipality || "वीरेन्द्रनगर नगरपालिका",
            ward: first.ward || "1",
            tole: cleanTarget,
            is_active: true,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "owner_id,district,municipality,ward,tole", ignoreDuplicates: true },
        );
        const oldIds = sourceRows.data
          .filter((r: { tole?: string }) => (r.tole || "").trim() !== cleanTarget)
          .map((r: { id: string }) => r.id);
        if (oldIds.length > 0) {
          await context.supabase
            .from("tole_master")
            .delete()
            .eq("owner_id", context.userId)
            .in("id", oldIds);
        }
      }
    } catch {
      // ignore if tole_master migration not yet applied
    }

    return {
      customersUpdated: customersUpdatedCount,
      receiptsUpdated: receiptsUpdatedCount,
    };
  });

export const getToleMaster = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const res = await context.supabase
      .from("tole_master")
      .select("*")
      .eq("owner_id", context.userId)
      .order("ward", { ascending: true })
      .order("tole", { ascending: true })
      .limit(5000);
    if (res.error) {
      if (isMissingTable(res.error)) return [] as ToleMasterItem[];
      throw new Error(res.error.message || "Could not load Tole Master.");
    }
    const rows = (res.data ?? []) as unknown as ToleMasterItem[];
    try {
      const synced = await runCleanUniqueWard10Sync(context.supabase, context.userId, rows, {
        onlyIfNeeded: true,
      });
      return synced.rows;
    } catch {
      return rows;
    }
  });

export const saveToleMaster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().trim().optional(),
      district: z.string().trim().min(1, "जिल्ला अनिवार्य छ").max(80),
      municipality: z.string().trim().min(1, "नगरपालिका/गाउँपालिका अनिवार्य छ").max(80),
      ward: z.string().regex(/^[1-9]\d?$/, "वडा नं. मान्य छैन"),
      tole: z.string().trim().min(1, "टोलको नाम अनिवार्य छ").max(120),
      chairperson: z.string().trim().max(160).optional().default(""),
      phone: z.string().trim().max(80).optional().default(""),
      latitude: z.number().nullable().optional(),
      longitude: z.number().nullable().optional(),
      landmark: z.string().trim().max(160).optional().default(""),
      remarks: z.string().trim().max(250).optional().default(""),
      is_active: z.boolean().optional().default(true),
    }),
  )
  .handler(async ({ data, context }) => {
    const { normalizeDistrictName, normalizeMunicipalityName } = await import("./geo");
    const cleanDistrict = normalizeDistrictName(data.district) || data.district.trim();
    const cleanMunicipality =
      normalizeMunicipalityName(data.municipality) || data.municipality.trim();
    const cleanWard = data.ward.trim();
    const cleanTole = data.tole.trim();
    const nowIso = new Date().toISOString();
    const extraFields = {
      chairperson: data.chairperson || "",
      phone: data.phone || "",
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      landmark: data.landmark || "",
      remarks: data.remarks || "",
    };

    if (data.id) {
      const existingRes = await context.supabase
        .from("tole_master")
        .select("*")
        .eq("owner_id", context.userId)
        .eq("id", data.id)
        .maybeSingle();
      if (existingRes.error) {
        throw new Error(existingRes.error.message || "Tole record not found.");
      }
      const prev = existingRes.data as ToleMasterItem | null;

      const updRes = await context.supabase
        .from("tole_master")
        .update({
          district: cleanDistrict,
          municipality: cleanMunicipality,
          ward: cleanWard,
          tole: cleanTole,
          ...extraFields,
          is_active: data.is_active,
          updated_at: nowIso,
        })
        .eq("owner_id", context.userId)
        .eq("id", data.id)
        .select("*")
        .single();
      if (updRes.error) {
        throw new Error(updRes.error.message || "Could not update tole.");
      }

      // Cascade name/ward/district/municipality changes to customer_master and ward_receipts
      if (prev && prev.tole && prev.tole !== cleanTole) {
        const rpcRename = await context.supabase.rpc("rename_tole_everywhere", {
          from_toles: [prev.tole],
          to_tole: cleanTole,
          filter_ward: prev.ward,
        });
        if (rpcRename.error) {
          await context.supabase
            .from("customer_master")
            .update({
              district: cleanDistrict,
              municipality: cleanMunicipality,
              ward: cleanWard,
              tole: cleanTole,
            })
            .eq("owner_id", context.userId)
            .eq("ward", prev.ward)
            .eq("tole", prev.tole);
        }
      }
      return updRes.data as unknown as ToleMasterItem;
    }

    const insRes = await context.supabase
      .from("tole_master")
      .upsert(
        {
          owner_id: context.userId,
          district: cleanDistrict,
          municipality: cleanMunicipality,
          ward: cleanWard,
          tole: cleanTole,
          ...extraFields,
          is_active: data.is_active,
          updated_at: nowIso,
        },
        { onConflict: "owner_id,district,municipality,ward,tole" },
      )
      .select("*")
      .single();
    if (insRes.error) {
      throw new Error(insRes.error.message || "Could not save tole.");
    }
    return insRes.data as unknown as ToleMasterItem;
  });

export const bulkUploadToles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      district: z.string().trim().min(1, "जिल्ला अनिवार्य छ").max(80),
      municipality: z.string().trim().min(1, "नगरपालिका/गाउँपालिका अनिवार्य छ").max(80),
      ward: z.string().regex(/^[1-9]\d?$/, "वडा नं. मान्य छैन"),
      toles: z.array(z.string().trim().min(1).max(120)).min(1, "कम्तिमा एउटा टोल दिनुहोस्"),
    }),
  )
  .handler(async ({ data, context }) => {
    const { normalizeDistrictName, normalizeMunicipalityName } = await import("./geo");
    const cleanDistrict = normalizeDistrictName(data.district) || data.district.trim();
    const cleanMunicipality =
      normalizeMunicipalityName(data.municipality) || data.municipality.trim();
    const cleanWard = data.ward.trim();
    const uniqueToles = Array.from(
      new Set(
        data.toles
          .map((t) => t.trim())
          .filter((t) => t.length > 0 && t !== "अज्ञात"),
      ),
    );
    if (uniqueToles.length === 0) {
      throw new Error("कुनै मान्य टोल फेला परेन।");
    }

    const nowIso = new Date().toISOString();
    const rows = uniqueToles.map((tole) => ({
      owner_id: context.userId,
      district: cleanDistrict,
      municipality: cleanMunicipality,
      ward: cleanWard,
      tole,
      is_active: true,
      updated_at: nowIso,
    }));

    const res = await context.supabase
      .from("tole_master")
      .upsert(rows, {
        onConflict: "owner_id,district,municipality,ward,tole",
        ignoreDuplicates: true,
      })
      .select("*");

    if (res.error) {
      throw new Error(res.error.message || "टोल अपलोड गर्न सकिएन।");
    }

    return {
      submittedCount: uniqueToles.length,
      insertedCount: res.data?.length ?? 0,
      rows: (res.data ?? []) as unknown as ToleMasterItem[],
    };
  });

async function runCleanUniqueWard10Sync(
  supabase: any,
  userId: string,
  initialRows?: ToleMasterItem[],
  opts?: { onlyIfNeeded?: boolean },
): Promise<{ removedDuplicates: number; updatedCount: number; rows: ToleMasterItem[] }> {
  const {
    SURKHET_DISTRICT,
    BIRENDRANAGAR_WARD_10_TOLES,
    LEGACY_PLACEHOLDER_SEED_TOLES,
    resolveWard10ToleMapping,
  } = await import("./locations");
  const {
    normalizeDistrictName,
    normalizeMunicipalityName,
    normalizeToleMatchKey,
  } = await import("./geo");

  const nowIso = new Date().toISOString();
  const targetMuni = "वीरेन्द्रनगर नगरपालिका";
  const targetWard = "10";

  let existingRows = initialRows;
  if (!existingRows) {
    const existingRes = await supabase
      .from("tole_master")
      .select("*")
      .eq("owner_id", userId)
      .order("ward", { ascending: true })
      .order("tole", { ascending: true })
      .limit(5000);
    if (existingRes.error) {
      throw new Error(existingRes.error.message || "Could not load Tole Master.");
    }
    existingRows = (existingRes.data ?? []) as unknown as ToleMasterItem[];
  }

  const canonicalWard10Names = new Set(BIRENDRANAGAR_WARD_10_TOLES.map((t) => t.tole.trim()));
  const canonicalWard10Keys = new Set(
    BIRENDRANAGAR_WARD_10_TOLES.map((t) => normalizeToleMatchKey(t.tole)).filter(Boolean),
  );
  const legacyPlaceholderSet = new Set(LEGACY_PLACEHOLDER_SEED_TOLES.map((s) => s.trim()));

  const isUnenriched = (row: ToleMasterItem) =>
    !(row.chairperson || "").trim() &&
    !(row.phone || "").trim() &&
    row.latitude == null &&
    row.longitude == null &&
    !(row.landmark || "").trim() &&
    !(row.remarks || "").trim();

  const isCanonicalWard10 = (row: ToleMasterItem) =>
    (row.district || "").trim() === SURKHET_DISTRICT &&
    (row.municipality || "").trim() === targetMuni &&
    (row.ward || "").trim() === targetWard &&
    canonicalWard10Names.has((row.tole || "").trim());

  const idsToDelete: string[] = [];
  const seenNormalized = new Map<string, ToleMasterItem>();

  const scoreRow = (r: ToleMasterItem) =>
    (isCanonicalWard10(r) ? 1000 : 0) +
    ((r.chairperson || "").trim() ? 20 : 0) +
    ((r.phone || "").trim() ? 20 : 0) +
    (r.latitude != null ? 15 : 0) +
    ((r.landmark || "").trim() ? 10 : 0) +
    ((r.remarks || "").trim() ? 5 : 0) +
    ((r.municipality || "").trim() === targetMuni ? 5 : 0);

  const sortedRows = [...existingRows].sort((a, b) => scoreRow(b) - scoreRow(a));

  for (const row of sortedRows) {
    if (isCanonicalWard10(row)) {
      const key = `${SURKHET_DISTRICT}|${targetMuni}|${targetWard}|${normalizeToleMatchKey(row.tole)}`;
      seenNormalized.set(key, row);
      continue;
    }

    const rawTole = (row.tole || "").trim();
    const normKey = normalizeToleMatchKey(rawTole);
    const normDist = normalizeDistrictName(row.district) || SURKHET_DISTRICT;
    const normMuni = normalizeMunicipalityName(row.municipality);
    const unenriched = isUnenriched(row);

    if (
      (rawTole === "पशपतिनगर टोल बिकास संस्था" ||
        rawTole === "पशपतिनगर टोल बिकास सस्था" ||
        (resolveWard10ToleMapping(rawTole)?.needsToleRename &&
          normDist === SURKHET_DISTRICT &&
          normMuni === targetMuni &&
          (row.ward || "").trim() === targetWard)) ||
      (unenriched &&
        (legacyPlaceholderSet.has(rawTole) ||
          (normKey && canonicalWard10Keys.has(normKey)) ||
          (row.municipality || "").trim() !== normMuni))
    ) {
      idsToDelete.push(row.id);
      continue;
    }

    const dedupKey = `${normDist}|${normMuni}|${(row.ward || "").trim()}|${normKey || rawTole}`;
    if (seenNormalized.has(dedupKey)) {
      idsToDelete.push(row.id);
      continue;
    }
    seenNormalized.set(dedupKey, row);
  }

  const existingByTole = new Map<string, ToleMasterItem>();
  for (const row of existingRows) {
    if (isCanonicalWard10(row)) {
      existingByTole.set(row.tole.trim(), row);
    }
  }

  const needsUpsert = BIRENDRANAGAR_WARD_10_TOLES.some((item) => {
    const prev = existingByTole.get(item.tole.trim());
    if (!prev) return true;
    if (item.latitude != null && prev.latitude == null) return true;
    if (item.longitude != null && prev.longitude == null) return true;
    if (item.chairperson && !(prev.chairperson || "").trim()) return true;
    if (item.phone && !(prev.phone || "").trim()) return true;
    if (item.remarks && !(prev.remarks || "").trim()) return true;
    return false;
  });

  if (opts?.onlyIfNeeded && idsToDelete.length === 0 && !needsUpsert) {
    return { removedDuplicates: 0, updatedCount: 0, rows: existingRows };
  }

  if (idsToDelete.length > 0) {
    for (let i = 0; i < idsToDelete.length; i += 200) {
      const chunk = idsToDelete.slice(i, i + 200);
      const delRes = await supabase
        .from("tole_master")
        .delete()
        .eq("owner_id", userId)
        .in("id", chunk);
      if (delRes.error) {
        throw new Error(delRes.error.message || "Could not clean duplicate toles.");
      }
    }
  }

  let updatedCount = 0;
  if (needsUpsert || !opts?.onlyIfNeeded) {
    const upsertRows = BIRENDRANAGAR_WARD_10_TOLES.map((item) => {
      const prev = existingByTole.get(item.tole.trim());
      return {
        owner_id: userId,
        district: SURKHET_DISTRICT,
        municipality: targetMuni,
        ward: targetWard,
        tole: item.tole.trim(),
        chairperson: (prev?.chairperson || "").trim() || item.chairperson,
        phone: (prev?.phone || "").trim() || item.phone,
        latitude: prev?.latitude ?? item.latitude,
        longitude: prev?.longitude ?? item.longitude,
        landmark: (prev?.landmark || "").trim(),
        remarks: (prev?.remarks || "").trim() || item.remarks,
        is_active: true,
        updated_at: nowIso,
      };
    });

    const res = await supabase
      .from("tole_master")
      .upsert(upsertRows, {
        onConflict: "owner_id,district,municipality,ward,tole",
      })
      .select("id");
    if (res.error) {
      // Graceful fallback if optional extra columns weren't migrated yet
      if (res.error.message?.includes("column") || res.error.message?.includes("schema cache")) {
        const baseRows = upsertRows.map(({ chairperson: _c, phone: _p, latitude: _la, longitude: _lo, landmark: _lm, remarks: _r, ...rest }) => rest);
        const retry = await supabase
          .from("tole_master")
          .upsert(baseRows, { onConflict: "owner_id,district,municipality,ward,tole" })
          .select("id");
        if (!retry.error) updatedCount = retry.data?.length ?? baseRows.length;
      } else {
        throw new Error(res.error.message || "Could not update unique Ward 10 toles.");
      }
    } else {
      updatedCount = res.data?.length ?? upsertRows.length;
    }
  }

  const finalRes = await supabase
    .from("tole_master")
    .select("*")
    .eq("owner_id", userId)
    .order("ward", { ascending: true })
    .order("tole", { ascending: true })
    .limit(5000);
  const finalRows = finalRes.error
    ? existingRows
    : ((finalRes.data ?? []) as unknown as ToleMasterItem[]);

  return {
    removedDuplicates: idsToDelete.length,
    updatedCount,
    rows: finalRows,
  };
}

export const syncUniqueWard10Toles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const res = await runCleanUniqueWard10Sync(context.supabase, context.userId);
    return {
      removedDuplicates: res.removedDuplicates,
      updatedCount: res.updatedCount,
    };
  });

export type LegacyToleConversionResult = {
  viaRpc: boolean;
  migrationMissing: boolean;
  customersUpdated: number;
  movedToWard10: number;
  keptCardCollisions: number;
  keptHasReceipts: number;
  receiptsUpdated: number;
  toleMasterCleaned: number;
  attendanceUpdated: number;
  totalPendingChanges: number;
  blockedByRlsCount?: number | undefined;
  warning?: string | undefined;
  breakdown: Array<{
    fromTole: string;
    toTole: string;
    customerCount: number;
    moveToWard10Count?: number | undefined;
    keptCollisionCount?: number | undefined;
    keptHasReceiptsCount?: number | undefined;
    receiptCount?: number | undefined;
    toleMasterCount?: number | undefined;
    attendanceCount?: number | undefined;
  }>;
};

function parseConversionRpcData(d: Record<string, unknown>): LegacyToleConversionResult {
  const breakdownRaw = d["breakdown"];
  return {
    viaRpc: true,
    migrationMissing: false,
    customersUpdated: Number(d["customersUpdated"]) || 0,
    movedToWard10: Number(d["movedToWard10"]) || 0,
    keptCardCollisions: Number(d["keptCardCollisions"]) || 0,
    keptHasReceipts: Number(d["keptHasReceipts"]) || 0,
    receiptsUpdated: Number(d["receiptsUpdated"]) || 0,
    toleMasterCleaned: Number(d["toleMasterCleaned"]) || 0,
    attendanceUpdated: Number(d["attendanceUpdated"]) || 0,
    totalPendingChanges: Number(d["totalPendingChanges"]) || 0,
    breakdown: Array.isArray(breakdownRaw)
      ? (breakdownRaw as LegacyToleConversionResult["breakdown"])
      : [],
  };
}

async function computeFallbackLegacyPlan(supabase: any, userId: string) {
  const { buildLegacyWard10ConversionPlan } = await import("./geo");
  const people: Array<{
    id?: string;
    ward: string;
    card: string;
    tole: string;
    municipality?: string;
    district?: string;
    name?: string;
    phone?: string;
  }> = [];
  for (let offset = 0; ; offset += 1000) {
    const res = await supabase
      .from("customer_master")
      .select("id, ward, card, tole, municipality, district, name, phone")
      .eq("owner_id", userId)
      .order("id")
      .range(offset, offset + 999);
    if (res.error) throw new Error(res.error.message || "Customer records could not be loaded.");
    people.push(...(res.data ?? []));
    if ((res.data?.length ?? 0) < 1000) break;
  }

  const receipts: Array<{
    id: string;
    ward: string;
    card: string;
    tole: string;
    payload: Record<string, unknown>;
  }> = [];
  for (let offset = 0; ; offset += 1000) {
    const res = await supabase
      .from("ward_receipts")
      .select("id, ward, card, payload")
      .eq("owner_id", userId)
      .order("id")
      .range(offset, offset + 999);
    if (res.error) break;
    for (const r of res.data ?? []) {
      const p = (r.payload ?? {}) as Record<string, unknown>;
      const rawTole = p["tole"];
      receipts.push({
        id: r.id,
        ward: r.ward,
        card: r.card,
        tole: typeof rawTole === "string" ? rawTole : "",
        payload: p,
      });
    }
    if ((res.data?.length ?? 0) < 1000) break;
  }

  const tolesRes = await supabase
    .from("tole_master")
    .select("*")
    .eq("owner_id", userId)
    .limit(5000);
  const toles = (tolesRes.error ? [] : tolesRes.data ?? []) as unknown as ToleMasterItem[];

  const attRes = await supabase
    .from("attendance_logs")
    .select("id, tole_visited")
    .eq("owner_id", userId)
    .neq("tole_visited", "")
    .limit(5000);
  const attendanceLogs = (attRes.error ? [] : attRes.data ?? []) as Array<{
    id: string;
    tole_visited?: string;
  }>;

  const plan = buildLegacyWard10ConversionPlan({
    people,
    receipts,
    toles,
    attendanceLogs,
  });

  return { plan, receipts };
}

export const previewLegacyWard10Toles = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<LegacyToleConversionResult> => {
    const sb = context.supabase as any;
    const rpcRes = await sb.rpc("preview_legacy_tole_conversion");
    if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object") {
      return parseConversionRpcData(rpcRes.data as Record<string, unknown>);
    }

    const { plan } = await computeFallbackLegacyPlan(sb, context.userId);
    return {
      viaRpc: false,
      migrationMissing: true,
      customersUpdated: plan.customerUpdates.length,
      movedToWard10: plan.movedCardRefs.length,
      keptCardCollisions: plan.customerUpdates.filter((u) => u.wardAction === "keep_card_collision").length,
      keptHasReceipts: plan.customerUpdates.filter((u) => u.wardAction === "keep_has_receipts").length,
      receiptsUpdated: plan.receiptUpdates.length,
      toleMasterCleaned: plan.toleMasterCleanupIds.length,
      attendanceUpdated: plan.attendanceUpdates.length,
      totalPendingChanges: plan.totalPendingChanges,
      breakdown: plan.summaryRows,
    };
  });

export const convertLegacyWard10Toles = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<LegacyToleConversionResult> => {
    const sb = context.supabase as any;
    const rpcRes = await sb.rpc("convert_legacy_toles_to_ward10");
    if (!rpcRes.error && rpcRes.data && typeof rpcRes.data === "object") {
      return parseConversionRpcData(rpcRes.data as Record<string, unknown>);
    }

    // Fallback when migration 0055 RPC is not yet executed in Supabase SQL Editor
    const { plan, receipts } = await computeFallbackLegacyPlan(sb, context.userId);

    let customersUpdated = 0;
    let movedToWard10 = 0;
    let blockedByRlsCount = 0;
    const movedRefsApplied: Array<{ fromWard: string; toWard: string; card: string }> = [];

    // Group updates that do not change ward by (toTole, toWard) for fast batch updates
    const sameWardGroups = new Map<string, { toTole: string; ids: string[] }>();
    const moveWardItems: typeof plan.customerUpdates = [];
    for (const u of plan.customerUpdates) {
      if (!u.id) continue;
      if (u.wardAction === "move_to_ward10" && u.fromWard !== u.toWard) {
        moveWardItems.push(u);
      } else {
        const key = `${u.toWard}|${u.toTole}`;
        const g = sameWardGroups.get(key) ?? { toTole: u.toTole, ids: [] };
        g.ids.push(u.id);
        sameWardGroups.set(key, g);
      }
    }

    for (const group of sameWardGroups.values()) {
      for (let i = 0; i < group.ids.length; i += 100) {
        const chunk = group.ids.slice(i, i + 100);
        const upd = await sb
          .from("customer_master")
          .update({
            tole: group.toTole,
            municipality: "वीरेन्द्रनगर नगरपालिका",
            district: "सुर्खेत",
          })
          .eq("owner_id", context.userId)
          .in("id", chunk);
        if (!upd.error) {
          customersUpdated += chunk.length;
        } else {
          blockedByRlsCount += chunk.length;
        }
      }
    }

    for (let i = 0; i < moveWardItems.length; i += 20) {
      const chunk = moveWardItems.slice(i, i + 20);
      await Promise.all(
        chunk.map(async (u) => {
          const upd = await sb
            .from("customer_master")
            .update({
              tole: u.toTole,
              ward: u.toWard,
              municipality: u.toMunicipality,
              district: u.toDistrict,
            })
            .eq("owner_id", context.userId)
            .eq("id", u.id!);

          if (!upd.error) {
            customersUpdated += 1;
            movedToWard10 += 1;
            if (u.card) {
              movedRefsApplied.push({ fromWard: u.fromWard, toWard: u.toWard, card: u.card });
            }
          } else {
            blockedByRlsCount += 1;
          }
        }),
      );
    }

    for (const ref of movedRefsApplied) {
      await sb
        .from("trip_log")
        .update({ ward: ref.toWard })
        .eq("owner_id", context.userId)
        .eq("ward", ref.fromWard)
        .eq("card", ref.card);
      await sb
        .from("customer_master")
        .update({ ghardhani_ref: `${ref.toWard}:${ref.card}` })
        .eq("owner_id", context.userId)
        .eq("ghardhani_ref", `${ref.fromWard}:${ref.card}`);
    }

    let receiptsUpdated = 0;
    let blockedReceipts = 0;
    const receiptMap = new Map(receipts.map((r) => [r.id, r.payload]));
    for (const r of plan.receiptUpdates) {
      const prevPayload = receiptMap.get(r.id);
      if (!prevPayload) continue;
      const updR = await sb
        .from("ward_receipts")
        .update({ payload: { ...prevPayload, tole: r.toTole } })
        .eq("owner_id", context.userId)
        .eq("id", r.id);
      if (!updR.error) {
        receiptsUpdated += 1;
      } else {
        blockedReceipts += 1;
      }
    }

    let attendanceUpdated = 0;
    for (const a of plan.attendanceUpdates) {
      const updA = await sb
        .from("attendance_logs")
        .update({ tole_visited: a.toTole })
        .eq("owner_id", context.userId)
        .eq("id", a.id);
      if (!updA.error) attendanceUpdated += 1;
    }

    let toleMasterCleaned = 0;
    if (plan.toleMasterCleanupIds.length > 0) {
      for (let i = 0; i < plan.toleMasterCleanupIds.length; i += 200) {
        const chunk = plan.toleMasterCleanupIds.slice(i, i + 200);
        const delRes = await sb
          .from("tole_master")
          .delete()
          .eq("owner_id", context.userId)
          .in("id", chunk);
        if (!delRes.error) toleMasterCleaned += chunk.length;
      }
    }

    try {
      await runCleanUniqueWard10Sync(sb, context.userId);
    } catch {
      // ignore if tole_master table missing
    }

    const totalBlocked = blockedByRlsCount + blockedReceipts;
    return {
      viaRpc: false,
      migrationMissing: true,
      customersUpdated,
      movedToWard10,
      keptCardCollisions: plan.customerUpdates.filter((u) => u.wardAction === "keep_card_collision").length,
      keptHasReceipts: plan.customerUpdates.filter((u) => u.wardAction === "keep_has_receipts").length,
      receiptsUpdated,
      toleMasterCleaned,
      attendanceUpdated,
      totalPendingChanges: plan.totalPendingChanges,
      blockedByRlsCount: totalBlocked,
      warning:
        totalBlocked > 0
          ? `नोट: ${totalBlocked} रेकर्डहरू (जस्तै रसिद/ग्राहक वडा परिवर्तन) RLS सुरक्षा कारणले सीधै अपडेट हुन सकेनन् — कृपया Supabase SQL Editor मा migration 0055_convert_legacy_toles_to_ward10.sql चलाउनुहोस्।`
          : undefined,
      breakdown: plan.summaryRows,
    };
  });

export const deleteToleMaster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().trim().min(1) }))
  .handler(async ({ data, context }) => {
    const existing = await context.supabase
      .from("tole_master")
      .select("ward, tole")
      .eq("owner_id", context.userId)
      .eq("id", data.id)
      .maybeSingle();
    if (existing.error) {
      throw new Error(existing.error.message || "Could not find tole.");
    }
    const row = existing.data as { ward?: string; tole?: string } | null;
    if (row?.ward && row?.tole) {
      const inUse = await context.supabase
        .from("customer_master")
        .select("id")
        .eq("owner_id", context.userId)
        .eq("ward", row.ward)
        .eq("tole", row.tole)
        .limit(1);
      if (!inUse.error && (inUse.data?.length ?? 0) > 0) {
        throw new Error(
          `टोल "${row.tole}" (वडा ${row.ward}) मा ग्राहक दर्ता छन्। हटाउनुअघि People Master मा टोल Merge/Rename गर्नुहोस्।`,
        );
      }
    }

    const res = await context.supabase
      .from("tole_master")
      .delete()
      .eq("owner_id", context.userId)
      .eq("id", data.id);
    if (res.error) {
      throw new Error(res.error.message || "Could not delete tole.");
    }
    return { ok: true };
  });

export const savePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      name: z.string().trim().min(1, "Plan name is required").max(100),
      uom: z.string().trim().max(50).optional().default("महिना (Month)"),
      rate: z.number().min(0).optional(),
      trips: z.number().min(1).optional().default(1),
      no_of_trips: z.number().min(1).optional().default(1),
      amount: z.number().min(0),
      incentive: z.number().min(0).default(0),
      chargeable_amount: z.number().min(0),
      description: z.string().trim().max(250).optional().default(""),
      is_active: z.boolean().optional().default(true),
    }),
  )
  .handler(async ({ data, context }) => {
    const id = data.id || `plan-${Date.now().toString(36)}`;
    const tripsVal = Number(data.trips ?? data.no_of_trips ?? 1) || 1;
    const payload: Record<string, unknown> = {
      id,
      owner_id: context.userId,
      name: data.name,
      uom: data.uom || "महिना (Month)",
      rate: data.rate != null ? data.rate : data.amount,
      trips: tripsVal,
      no_of_trips: tripsVal,
      amount: data.amount,
      incentive: data.incentive,
      chargeable_amount: data.chargeable_amount,
      description: data.description,
      is_active: data.is_active,
      updated_at: new Date().toISOString(),
    };
    let res = await context.supabase
      .from("plan_master")
      .upsert(payload, { onConflict: "id" })
      .select("*")
      .single();
    if (
      res.error &&
      (res.error.message?.includes("uom") ||
        res.error.message?.includes("rate") ||
        res.error.message?.includes("trips") ||
        res.error.message?.includes("schema cache"))
    ) {
      delete payload.uom;
      delete payload.rate;
      delete payload.trips;
      delete payload.no_of_trips;
      res = await context.supabase
        .from("plan_master")
        .upsert(payload, { onConflict: "id" })
        .select("*")
        .single();
    }
    if (res.error) {
      throw new Error(
        res.error.message ||
          "Could not save plan. Please ensure migration 0005/0006/0008 has been executed in Supabase.",
      );
    }
    return {
      id: res.data.id,
      name: res.data.name,
      uom: res.data.uom || data.uom || "महिना (Month)",
      rate: Number(res.data.rate ?? data.rate ?? res.data.amount) || 0,
      trips: Number(res.data.trips ?? res.data.no_of_trips ?? tripsVal) || 1,
      no_of_trips: Number(res.data.no_of_trips ?? res.data.trips ?? tripsVal) || 1,
      amount: Number(res.data.amount) || 0,
      incentive: Number(res.data.incentive) || 0,
      chargeable_amount: Number(res.data.chargeable_amount) || 0,
      description: res.data.description ?? "",
      is_active: res.data.is_active ?? true,
    } as PlanItem;
  });

export const deletePlan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase.from("plan_master").delete().eq("id", data.id);
    if (res.error) {
      throw new Error(res.error.message || "Could not delete plan.");
    }
    return true;
  });

export const deleteCustomer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      ward: z.string(),
      card: z.string(),
    }),
  )
  .handler(async () => {
    throw new Error(
      "ग्राहक मेट्न मिल्दैन — कार्ड नं. स्थायी हुन्छ (Customer cards cannot be deleted).",
    );
  });

// ─── Driver trip sessions (start / share GPS / end; type: collection | dumping) ──

export interface TripSession {
  id: string;
  employee_id: string;
  employee_name: string;
  ward: string;
  fiscal_year: number | null;
  trip_type: "collection" | "dumping";
  status: "active" | "ended";
  started_at: string;
  ended_at: string | null;
  end_note: string;
}

export interface TripPoint {
  lat: number;
  lng: number;
  accuracy: number | null;
  recorded_at: string;
}

export const startTripSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      trip_type: z.enum(["collection", "dumping"]),
      ward: z.string().default(""),
      fiscal_year: z.number().min(2079).max(2099).nullable().optional(),
      employee_id: z.string().default(""),
      employee_name: z.string().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    // Close any careless leftovers, then open the new session atomically.
    await context.supabase
      .from("trip_sessions")
      .update({ status: "ended", ended_at: new Date().toISOString(), end_note: "auto-closed" })
      .eq("owner_id", context.userId)
      .eq("status", "active");

    const res = await context.supabase
      .from("trip_sessions")
      .insert({
        owner_id: context.userId,
        employee_id: data.employee_id,
        employee_name: data.employee_name,
        ward: data.ward,
        fiscal_year: data.fiscal_year ?? null,
        trip_type: data.trip_type,
        status: "active",
      })
      .select("*")
      .single();
    if (res.error) {
      throw new Error(
        res.error.message ||
          "Could not start trip. Please ensure migration 0039_trip_sessions.sql has been executed in Supabase.",
      );
    }
    return res.data as TripSession;
  });

export const endTripSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      session_id: z.string(),
      end_note: z.string().trim().max(300).default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("trip_sessions")
      .update({ status: "ended", ended_at: new Date().toISOString(), end_note: data.end_note })
      .eq("id", data.session_id)
      .eq("owner_id", context.userId)
      .eq("status", "active")
      .select("*")
      .single();
    if (res.error) throw new Error(res.error.message || "Could not end trip session.");
    return res.data as TripSession;
  });

export const addTripPoints = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      session_id: z.string(),
      points: z
        .array(
          z.object({
            lat: z.number().min(-90).max(90),
            lng: z.number().min(-180).max(180),
            accuracy: z.number().min(0).max(100000).nullable().optional(),
            recorded_at: z.string().default(""),
          }),
        )
        .min(1)
        .max(200),
    }),
  )
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("trip_points")
      .insert(
        data.points.map((p) => ({
          session_id: data.session_id,
          owner_id: context.userId,
          lat: p.lat,
          lng: p.lng,
          accuracy: p.accuracy ?? null,
          recorded_at: p.recorded_at ? p.recorded_at : new Date().toISOString(),
        })),
      )
      .select("seq");
    if (res.error) throw new Error(res.error.message || "Could not save trip location points.");
    return { saved: res.data.length };
  });

export const getActiveTripSession = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z
      .object({
        employee_id: z.string().trim().max(100).optional().default(""),
      })
      .optional(),
  )
  .handler(async ({ data, context }) => {
    const empId = data?.employee_id?.trim() || "";
    const res = await context.supabase
      .from("trip_sessions")
      .select("*")
      .eq("owner_id", context.userId)
      .eq("status", "active")
      .eq("employee_id", empId)
      .order("started_at", { ascending: false })
      .limit(1);
    if (res.error) return null;
    return (res.data?.[0] as TripSession | undefined) ?? null;
  });

export const getTripSessions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ session_id: z.string().optional() }))
  .handler(async ({ data, context }) => {
    if (data.session_id) {
      const res = await context.supabase
        .from("trip_sessions")
        .select("*")
        .eq("owner_id", context.userId)
        .eq("id", data.session_id)
        .maybeSingle();
      return { session: (res.data as TripSession | null) ?? null, sessions: [] };
    }
    const res = await context.supabase
      .from("trip_sessions")
      .select("*")
      .eq("owner_id", context.userId)
      .order("started_at", { ascending: false })
      .limit(100);
    if (res.error) return { session: null, sessions: [] };
    return { session: null, sessions: res.data as TripSession[] };
  });

export const getLatestTravelledTripPoints = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    // All currently active (unfinished) trip sessions for this club
    const actives = await context.supabase
      .from("trip_sessions")
      .select("id")
      .eq("owner_id", context.userId)
      .eq("status", "active")
      .limit(50);
    if (actives.error || !actives.data?.length) return {} as Record<string, TripPoint | null>;

    const result: Record<string, TripPoint | null> = {};
    await Promise.all(
      actives.data.map(async (s: { id: string }) => {
        const res = await context.supabase
          .from("trip_points")
          .select("lat,lng,accuracy,recorded_at")
          .eq("owner_id", context.userId)
          .eq("session_id", s.id)
          .order("seq", { ascending: false })
          .limit(1);
        result[s.id] =
          res.error || !res.data?.length ? null : (res.data[0] as unknown as TripPoint);
      }),
    );
    return result;
  });

export const getTripSessionPoints = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ session_id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("trip_points")
      .select("lat,lng,accuracy,recorded_at")
      .eq("owner_id", context.userId)
      .eq("session_id", data.session_id)
      .order("seq", { ascending: true })
      .limit(3000);
    if (res.error) throw new Error(res.error.message || "Could not load trip points.");
    return res.data as unknown as TripPoint[];
  });

export const logTrip = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      ward: z.string(),
      card: z.string(),
      fiscal_year: z.number().min(2079).max(2099),
      month: z.number().min(0).max(11),
      note: z.string().trim().max(200).optional().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("trip_log")
      .insert({
        owner_id: context.userId,
        ward: data.ward,
        card: data.card,
        fiscal_year: data.fiscal_year,
        month: data.month,
        note: data.note,
      })
      .select("*")
      .single();
    if (res.error) {
      throw new Error(
        res.error.message ||
          "Could not log trip. Please ensure migration 0009_trip_log.sql has been executed in Supabase.",
      );
    }
    return res.data as TripLogEntry;
  });

export const deleteTrip = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("trip_log")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) {
      throw new Error(res.error.message || "Could not undo trip.");
    }
    return true;
  });

export const getMembersData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const members: Member[] = [];
    const employees: Employee[] = [];
    const payrollRecords: PayrollRecord[] = [];
    let accounts: Array<{ id: string; name: string; account_type: "cash" | "bank" }> = [];

    try {
      // Check 'members' or 'club_members' or 'bod_members' scoped to this tenant
      let memRes = await context.supabase
        .from("members")
        .select("*")
        .eq("owner_id", context.userId)
        .order("created_at", { ascending: true });
      if (memRes.error || !memRes.data || memRes.data.length === 0) {
        memRes = await context.supabase
          .from("club_members")
          .select("*")
          .eq("owner_id", context.userId)
          .order("created_at", { ascending: true });
      }
      if (memRes.error || !memRes.data || memRes.data.length === 0) {
        memRes = await context.supabase
          .from("bod_members")
          .select("*")
          .eq("owner_id", context.userId)
          .order("created_at", { ascending: true });
      }
      if (!memRes.error && memRes.data) {
        members.push(...(memRes.data as unknown as Member[]));
      }
    } catch {
      // Table may not be migrated yet
    }

    try {
      const empRes = await context.supabase
        .from("employee_master")
        .select("*")
        .eq("owner_id", context.userId)
        .order("created_at", { ascending: true });
      if (!empRes.error && empRes.data) {
        employees.push(...(empRes.data as unknown as Employee[]));
      }
    } catch {
      // Table may not be migrated yet
    }

    try {
      const payRes = await context.supabase
        .from("payroll_records")
        .select("*")
        .eq("owner_id", context.userId)
        .order("year", { ascending: false })
        .order("month", { ascending: false });
      if (!payRes.error && payRes.data) {
        payrollRecords.push(...(payRes.data as unknown as PayrollRecord[]));
      }
    } catch {
      // Table may not be migrated yet
    }

    const employeeOffers: EmployeeOfferLetter[] = [];
    try {
      const offerRes = await context.supabase
        .from("employee_offer_letters")
        .select("*")
        .eq("owner_id", context.userId)
        .order("created_at", { ascending: false });
      if (!offerRes.error && offerRes.data) {
        employeeOffers.push(
          ...(offerRes.data as unknown as EmployeeOfferLetter[]).map((o) => ({
            ...o,
            terms: Array.isArray(o.terms) ? o.terms : [],
            details: normalizeOfferDetails(o.details),
          })),
        );
      }
    } catch {
      // Table may not be migrated yet
    }

    try {
      const accRes = await context.supabase
        .from("rp_accounts")
        .select("id, name, account_type")
        .eq("owner_id", context.userId)
        .order("name", { ascending: true });
      if (!accRes.error && accRes.data) {
        accounts = accRes.data as Array<{
          id: string;
          name: string;
          account_type: "cash" | "bank";
        }>;
      }
    } catch {
      // Table may not be migrated yet
    }

    let employeeTransactions: Array<{
      id: string;
      ref_no: string;
      txn_date: string;
      txn_type: string;
      account_id: string;
      party_id: string;
      party_name: string;
      amount: number;
      remarks: string;
    }> = [];
    try {
      const txRes = await context.supabase
        .from("rp_transactions")
        .select("id, ref_no, txn_date, txn_type, account_id, party_id, party_name, amount, remarks")
        .eq("owner_id", context.userId)
        .eq("party_type", "employee")
        .order("created_at", { ascending: false });
      if (!txRes.error && txRes.data) {
        employeeTransactions = txRes.data.map((t) => ({
          ...t,
          amount: Number(t.amount) || 0,
        }));
      }
    } catch {
      // Table may not be migrated yet
    }

    // Employee-reimbursement bills: payable on the employee's ledger
    let employeeReimbursements: ExpenseRecord[] = [];
    try {
      const reimbRes = await context.supabase
        .from("expense_records")
        .select(
          "id,expense_type,date_bs,bill_number,vendor_id,vendor_name,linked_employee_id,line_items,final_amount,employee_reimbursed,remarks,status",
        )
        .eq("owner_id", context.userId)
        .neq("linked_employee_id", "")
        .eq("employee_reimbursed", true);
      if (!reimbRes.error && reimbRes.data) {
        employeeReimbursements = reimbRes.data as unknown as ExpenseRecord[];
      }
    } catch {
      // Column may not be migrated yet
    }

    return {
      members,
      bodMembers: members,
      employees,
      payrollRecords,
      employeeOffers,
      accounts,
      employeeTransactions,
      employeeReimbursements,
    };
  });

export const saveMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      name: z.string().trim().min(1, "Name is required"),
      designation: z.string().trim().min(1, "Designation is required"),
      occupation: z.string().trim().optional().default(""),
      dob: z.string().trim().optional().default(""),
      membership_fee: z.number().optional().default(0),
      phone: z.string().trim().optional().default(""),
      address: z.string().trim().optional().default(""),
      status: z.enum(["active", "inactive"]).optional().default("active"),
      category: z.enum(["main", "other"]).optional().default("main"),
    }),
  )
  .handler(async ({ data, context }) => {
    const payload = {
      name: data.name,
      designation: data.designation,
      occupation: data.occupation,
      dob: data.dob,
      membership_fee: data.membership_fee,
      phone: data.phone,
      address: data.address,
      status: data.status,
      category: data.category || "main",
      updated_at: new Date().toISOString(),
    };

    const trySave = async (dataPayload: Record<string, any>) => {
      if (data.id && !data.id.startsWith("local-")) {
        let res = await context.supabase
          .from("members")
          .update(dataPayload)
          .eq("id", data.id)
          .eq("owner_id", context.userId)
          .select("*")
          .single();
        if (res.error) {
          res = await context.supabase
            .from("club_members")
            .update(dataPayload)
            .eq("id", data.id)
            .eq("owner_id", context.userId)
            .select("*")
            .single();
        }
        if (res.error) {
          res = await context.supabase
            .from("bod_members")
            .update(dataPayload)
            .eq("id", data.id)
            .eq("owner_id", context.userId)
            .select("*")
            .single();
        }
        return res;
      } else {
        const newId = `mem-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
        let res = await context.supabase
          .from("members")
          .insert({
            id: newId,
            owner_id: context.userId,
            ...dataPayload,
          })
          .select("*")
          .single();
        if (res.error) {
          res = await context.supabase
            .from("club_members")
            .insert({
              id: newId,
              owner_id: context.userId,
              ...dataPayload,
            })
            .select("*")
            .single();
        }
        if (res.error) {
          res = await context.supabase
            .from("bod_members")
            .insert({
              id: newId,
              owner_id: context.userId,
              ...dataPayload,
            })
            .select("*")
            .single();
        }
        return res;
      }
    };

    let res = await trySave(payload);
    // If table does not yet have 'category' column, fallback without category
    if (res.error && res.error.message?.toLowerCase().includes("category")) {
      const { category: _omit, ...legacyPayload } = payload;
      res = await trySave(legacyPayload);
    }

    if (res.error) throw new Error(res.error.message);
    return { ...(res.data as Member), category: data.category || "main" };
  });

export const deleteMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    assertAdminRole(context.userId);
    let res = await context.supabase
      .from("members")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) {
      res = await context.supabase
        .from("club_members")
        .delete()
        .eq("id", data.id)
        .eq("owner_id", context.userId);
    }
    if (res.error) {
      res = await context.supabase
        .from("bod_members")
        .delete()
        .eq("id", data.id)
        .eq("owner_id", context.userId);
    }
    if (res.error) throw new Error(res.error.message);
    return true;
  });

export const saveBODMember = saveMember;
export const deleteBODMember = deleteMember;

export const saveEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      name: z.string().trim().min(1, "Name is required"),
      age: z.number().optional().default(0),
      dob: z.string().trim().optional().default(""),
      designation: z.string().trim().min(1, "Designation is required"),
      qualification: z.string().trim().optional().default(""),
      basic_salary: z.number().min(0, "Basic salary must be positive"),
      allowance_type: z.enum(["day", "trip", "fixed", "none"]).optional().default("day"),
      allowance_rate: z.number().optional().default(0),
      other_allowance: z.number().optional().default(0),
      phone: z.string().trim().optional().default(""),
      pan: z.string().trim().optional().default(""),
      status: z.enum(["active", "inactive", "on_leave"]).optional().default("active"),
      joining_date: z.string().trim().optional().default(""),
      opening_balance: z.number().optional().default(0),
      balance_type: z.enum(["dr", "cr"]).optional().default("cr"),
    }),
  )
  .handler(async ({ data, context }) => {
    const payload = {
      name: data.name,
      age: data.age,
      dob: data.dob,
      designation: data.designation,
      qualification: data.qualification,
      basic_salary: data.basic_salary,
      allowance_type: data.allowance_type,
      allowance_rate: data.allowance_rate,
      other_allowance: data.other_allowance ?? 0,
      phone: data.phone,
      pan: data.pan,
      status: data.status,
      joining_date: data.joining_date,
      opening_balance: data.opening_balance ?? 0,
      balance_type: data.balance_type ?? "cr",
      updated_at: new Date().toISOString(),
    };

    if (data.id && !data.id.startsWith("local-")) {
      let res = await context.supabase
        .from("employee_master")
        .update(payload)
        .eq("id", data.id)
        .eq("owner_id", context.userId)
        .select("*")
        .single();
      if (res.error && res.error.message.includes("other_allowance")) {
        const { other_allowance, ...fallback } = payload;
        res = await context.supabase
          .from("employee_master")
          .update(fallback)
          .eq("id", data.id)
          .eq("owner_id", context.userId)
          .select("*")
          .single();
      }
      if (res.error) throw new Error(res.error.message);
      return res.data as Employee;
    } else {
      const newId = `emp-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
      let res = await context.supabase
        .from("employee_master")
        .insert({
          id: newId,
          owner_id: context.userId,
          ...payload,
        })
        .select("*")
        .single();
      if (res.error && res.error.message.includes("other_allowance")) {
        const { other_allowance, ...fallback } = payload;
        res = await context.supabase
          .from("employee_master")
          .insert({
            id: newId,
            owner_id: context.userId,
            ...fallback,
          })
          .select("*")
          .single();
      }
      if (res.error) throw new Error(res.error.message);
      return res.data as Employee;
    }
  });

export const deleteEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    assertAdminRole(context.userId);
    const res = await context.supabase
      .from("employee_master")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return true;
  });

const offerTermsSchema = z
  .array(
    z.object({
      np: z.string().trim().max(500).default(""),
      en: z.string().trim().max(500).default(""),
    }),
  )
  .optional()
  .default([]);

const offerDetailsSchema = z
  .object({
    employee_address: z.string().trim().max(300).optional().default(""),
    employee_contact: z.string().trim().max(60).optional().default(""),
    challan_no: z.string().trim().max(60).optional().default(""),
    department: z.string().trim().max(120).optional().default(""),
    work_location: z.string().trim().max(200).optional().default(""),
    reporting_officer: z.string().trim().max(120).optional().default(""),
    work_nature: z.string().trim().max(60).optional().default("पूर्णकालीन"),
    basic_salary: z.number().min(0).optional().default(0),
    allowance: z.number().min(0).optional().default(0),
    allowance_type: z.enum(["day", "trip", "fixed", "none"]).optional().default("none"),
    allowance_rate: z.number().min(0).optional().default(0),
    khaja_allowance: z.string().trim().max(500).optional().default(""),
    payment_method: z.string().trim().max(80).optional().default(""),
    payment_day: z.string().trim().max(80).optional().default(""),
    probation_months: z.number().min(0).max(60).optional().default(3),
    responsibilities: z.array(z.string().trim().max(500)).optional().default([]),
    insurance_clause: z.string().trim().max(1000).optional().default(""),
    offer_accept_by: z.string().trim().max(20).optional().default(""),
    authorized_name: z.string().trim().max(120).optional().default(""),
    authorized_position: z.string().trim().max(120).optional().default(""),
  })
  .optional()
  .default({});

export const saveEmployeeOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      employee_id: z.string().trim().min(1, "Employee is required"),
      offer_no: z.string().trim().max(40).optional().default(""),
      letter_date: z.string().trim().max(20).optional().default(""),
      designation: z.string().trim().max(120).optional().default(""),
      offered_salary: z.number().min(0).optional().default(0),
      joining_date: z.string().trim().max(20).optional().default(""),
      status: z.enum(["draft", "issued"]).optional().default("draft"),
      terms: offerTermsSchema,
      details: offerDetailsSchema,
    }),
  )
  .handler(async ({ data, context }) => {
    const details = normalizeOfferDetails(data.details);
    // कुल मासिक पारिश्रमिक is always basic + allowance so the letter never disagrees.
    const offeredSalary =
      data.offered_salary > 0 ? data.offered_salary : details.basic_salary + details.allowance;
    const fy = offerFiscalYear(data.letter_date);
    let offerNo = data.offer_no.trim();

    if (!offerNo) {
      // Allocate OFF/<FY>/<seq> from the owner's existing refs so numbers never collide.
      const existingRes = await context.supabase
        .from("employee_offer_letters")
        .select("offer_no")
        .eq("owner_id", context.userId);
      const existing = (existingRes.error ? [] : (existingRes.data ?? [])).map(
        (r) => (r as { offer_no: string }).offer_no,
      );
      offerNo = nextOfferNo(existing, fy);
    }

    const payload = {
      employee_id: data.employee_id,
      offer_no: offerNo,
      letter_date: data.letter_date,
      designation: data.designation,
      offered_salary: offeredSalary,
      joining_date: data.joining_date,
      status: data.status,
      terms: data.terms,
      details,
      updated_at: new Date().toISOString(),
    };

    if (data.id && !data.id.startsWith("local-")) {
      const res = await context.supabase
        .from("employee_offer_letters")
        .update(payload)
        .eq("id", data.id)
        .eq("owner_id", context.userId)
        .select("*")
        .single();
      if (res.error) throw new Error(res.error.message || "Could not save offer letter.");
      return res.data as EmployeeOfferLetter;
    }

    const newId = `offer-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    let res = await context.supabase
      .from("employee_offer_letters")
      .insert({ id: newId, owner_id: context.userId, ...payload })
      .select("*")
      .single();
    if (res.error && res.error.code === "23505") {
      // Unique (owner_id, offer_no) race — allocate the next free number once.
      const existingRes = await context.supabase
        .from("employee_offer_letters")
        .select("offer_no")
        .eq("owner_id", context.userId);
      const existing = (existingRes.error ? [] : (existingRes.data ?? [])).map(
        (r) => (r as { offer_no: string }).offer_no,
      );
      res = await context.supabase
        .from("employee_offer_letters")
        .insert({
          id: newId,
          owner_id: context.userId,
          ...payload,
          offer_no: nextOfferNo(existing, fy),
        })
        .select("*")
        .single();
    }
    if (res.error) throw new Error(res.error.message || "Could not save offer letter.");
    return res.data as EmployeeOfferLetter;
  });

export const deleteEmployeeOffer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("employee_offer_letters")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message || "Could not delete offer letter.");
    return true;
  });

export const savePayrollRecords = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      year: z.number(),
      month: z.number(),
      records: z.array(
        z.object({
          id: z.string().optional(),
          employee_id: z.string(),
          employee_name: z.string(),
          designation: z.string(),
          basic_salary: z.number(),
          days_worked: z.number(),
          total_days: z.number(),
          trips: z.number(),
          allowance: z.number(),
          other_allowance: z.number().optional().default(0),
          gross_salary: z.number(),
          tax: z.number(),
          advance_adjusted: z.number(),
          other_deductions: z.number(),
          net_salary: z.number(),
          payment_status: z.enum(["paid", "pending", "booked"]),
          payment_date: z.string().optional().default(""),
          payment_mode: z.enum(["cash", "bank", "esewa", "cheque"]).optional().default("cash"),
          voucher_ref: z.string().optional().default(""),
          remarks: z.string().optional().default(""),
        }),
      ),
    }),
  )
  .handler(async ({ data, context }) => {
    const saved: PayrollRecord[] = [];
    for (const item of data.records) {
      // Check if already exists for this year, month, employee
      const existing = await context.supabase
        .from("payroll_records")
        .select("id, payment_status")
        .eq("owner_id", context.userId)
        .eq("year", data.year)
        .eq("month", data.month)
        .eq("employee_id", item.employee_id)
        .maybeSingle();

      // LOCK: If already paid OR booked, do NOT allow draft overwrite
      if (existing.data?.payment_status === "paid" || existing.data?.payment_status === "booked") {
        if (existing.data) saved.push(existing.data as unknown as PayrollRecord);
        continue;
      }

      const recordPayload = {
        owner_id: context.userId,
        year: data.year,
        month: data.month,
        employee_id: item.employee_id,
        employee_name: item.employee_name,
        designation: item.designation,
        basic_salary: item.basic_salary,
        days_worked: item.days_worked,
        total_days: item.total_days,
        trips: item.trips,
        allowance: item.allowance,
        other_allowance: item.other_allowance ?? 0,
        gross_salary: item.gross_salary,
        tax: item.tax,
        advance_adjusted: item.advance_adjusted,
        other_deductions: item.other_deductions,
        net_salary: item.net_salary,
        payment_status: item.payment_status,
        payment_date: item.payment_date,
        payment_mode: item.payment_mode,
        voucher_ref: item.voucher_ref ?? "",
        remarks: item.remarks,
        updated_at: new Date().toISOString(),
      };

      if (existing.data?.id) {
        let updateRes = await context.supabase
          .from("payroll_records")
          .update(recordPayload)
          .eq("id", existing.data.id)
          .select("*")
          .maybeSingle();
        if (
          updateRes.error &&
          (updateRes.error.message.includes("other_allowance") ||
            updateRes.error.message.includes("voucher_ref"))
        ) {
          const { other_allowance, voucher_ref, ...fallback } = recordPayload;
          updateRes = await context.supabase
            .from("payroll_records")
            .update(fallback)
            .eq("id", existing.data.id)
            .select("*")
            .maybeSingle();
        }
        if (updateRes.data) {
          saved.push(updateRes.data as PayrollRecord);
        } else {
          saved.push({ id: existing.data.id, ...recordPayload } as PayrollRecord);
        }
      } else {
        const newId = `pr-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
        let insertRes = await context.supabase
          .from("payroll_records")
          .insert({
            id: newId,
            ...recordPayload,
          })
          .select("*")
          .maybeSingle();
        if (
          insertRes.error &&
          (insertRes.error.message.includes("other_allowance") ||
            insertRes.error.message.includes("voucher_ref"))
        ) {
          const { other_allowance, voucher_ref, ...fallback } = recordPayload;
          insertRes = await context.supabase
            .from("payroll_records")
            .insert({
              id: newId,
              ...fallback,
            })
            .select("*")
            .maybeSingle();
        }
        if (insertRes.data) {
          saved.push(insertRes.data as PayrollRecord);
        } else {
          saved.push({ id: newId, ...recordPayload } as PayrollRecord);
        }
      }
    }
    return saved;
  });

export const payPayrollRecords = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      account_id: z.string().min(1, "भुक्तानी खाता छान्नुहोस्"),
      payment_date: z.string().regex(/^\d{4}\/\d{2}\/\d{2}$/, "अमान्य मिति ढाँचा (YYYY/MM/DD)"),
      payment_mode: z.enum(["cash", "bank", "esewa", "cheque"]).optional().default("cash"),
      records: z.array(
        z.object({
          id: z.string().optional(),
          year: z.number(),
          month: z.number(),
          employee_id: z.string(),
          employee_name: z.string(),
          designation: z.string(),
          basic_salary: z.number(),
          days_worked: z.number(),
          total_days: z.number(),
          trips: z.number(),
          allowance: z.number(),
          other_allowance: z.number().optional().default(0),
          gross_salary: z.number(),
          tax: z.number(),
          advance_adjusted: z.number(),
          other_deductions: z.number(),
          net_salary: z.number(),
          remarks: z.string().optional().default(""),
        }),
      ),
    }),
  )
  .handler(async ({ data, context }) => {
    const results: PayrollRecord[] = [];
    const MONTH_NAMES = [
      "बैशाख",
      "जेठ",
      "असार",
      "श्रावण",
      "भदौ",
      "असोज",
      "कार्तिक",
      "मंसिर",
      "पौष",
      "माघ",
      "फाल्गुन",
      "चैत्र",
    ];

    for (const item of data.records) {
      if (item.net_salary <= 0) continue;

      // Check existing record
      const existing = await context.supabase
        .from("payroll_records")
        .select("id, payment_status, voucher_ref")
        .eq("owner_id", context.userId)
        .eq("year", item.year)
        .eq("month", item.month)
        .eq("employee_id", item.employee_id)
        .maybeSingle();

      // LOCK: Already paid = no duplicate payment ever
      if (existing.data?.payment_status === "paid") {
        continue;
      }

      // REQUIRE BOOKING: Must be booked before paying
      if (
        existing.data &&
        existing.data.payment_status !== "booked" &&
        !(existing.data as any).is_booked
      ) {
        throw new Error(
          `पेरोल पहिले बुक गर्नुहोस् (${item.employee_name}) — बुकिङ नगरी भुक्तानी हुँदैन।`,
        );
      }

      const monthName = MONTH_NAMES[item.month] ?? `महिना ${item.month + 1}`;
      const remarks = item.remarks?.trim()
        ? item.remarks.trim()
        : `मासिक तलब भुक्तानी - ${monthName} ${item.year} (${item.employee_name})`;

      // 1. Update payroll_records FIRST — a failed write must abort before the
      // payment voucher is created, otherwise the voucher shows in payment
      // history while the ledger never gets its Dr (salary paid) row.
      const recordPayload = {
        owner_id: context.userId,
        year: item.year,
        month: item.month,
        employee_id: item.employee_id,
        employee_name: item.employee_name,
        designation: item.designation,
        basic_salary: item.basic_salary,
        days_worked: item.days_worked,
        total_days: item.total_days,
        trips: item.trips,
        allowance: item.allowance,
        other_allowance: item.other_allowance ?? 0,
        gross_salary: item.gross_salary,
        tax: item.tax,
        advance_adjusted: item.advance_adjusted,
        other_deductions: item.other_deductions,
        net_salary: item.net_salary,
        payment_status: "paid" as const,
        payment_date: data.payment_date,
        payment_mode: data.payment_mode,
        voucher_ref: "",
        remarks: remarks,
        updated_at: new Date().toISOString(),
      };

      let savedRow: PayrollRecord | null = null;
      if (existing.data?.id) {
        let updateRes = await context.supabase
          .from("payroll_records")
          .update(recordPayload)
          .eq("id", existing.data.id)
          .select("*")
          .maybeSingle();

        if (updateRes.error) {
          // Retry with base columns only (handles stale schema cache / missing new columns)
          const { other_allowance, voucher_ref, ...fallback } = recordPayload;
          updateRes = await context.supabase
            .from("payroll_records")
            .update(fallback)
            .eq("id", existing.data.id)
            .select("*")
            .maybeSingle();
        }

        if (updateRes.error) {
          throw new Error(
            `भुक्तानी सेभ गर्न सकिएन (${item.employee_name}): ${updateRes.error.message}`,
          );
        }
        savedRow = (updateRes.data as PayrollRecord) ?? null;
        if (!savedRow) {
          savedRow = { id: existing.data.id, ...recordPayload, is_booked: true } as PayrollRecord;
        }
      } else {
        const newId = `pr-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
        let insertRes = await context.supabase
          .from("payroll_records")
          .insert({
            id: newId,
            ...recordPayload,
          })
          .select("*")
          .maybeSingle();

        if (insertRes.error) {
          // Row may already exist (unique owner+year+month+employee) even though
          // the earlier lookup returned nothing — retry as an update by key.
          const { other_allowance, voucher_ref, ...fallback } = recordPayload;
          if (/duplicate key|payroll_emp_month_unique/i.test(insertRes.error.message ?? "")) {
            insertRes = await context.supabase
              .from("payroll_records")
              .update(fallback)
              .eq("owner_id", context.userId)
              .eq("year", item.year)
              .eq("month", item.month)
              .eq("employee_id", item.employee_id)
              .select("*")
              .maybeSingle();
            if (!insertRes.error) {
              savedRow = (insertRes.data as PayrollRecord) ?? null;
              if (!savedRow) {
                savedRow = {
                  id: existing.data?.id ?? newId,
                  ...recordPayload,
                  is_booked: true,
                } as PayrollRecord;
              }
            }
          } else {
            insertRes = await context.supabase
              .from("payroll_records")
              .insert({
                id: newId,
                ...fallback,
              })
              .select("*")
              .maybeSingle();
          }
        }

        if (insertRes.error) {
          throw new Error(
            `भुक्तानी सेभ गर्न सकिएन (${item.employee_name}): ${insertRes.error.message}`,
          );
        }
        if (!savedRow) {
          savedRow = (insertRes.data as PayrollRecord) ?? null;
        }
        if (!savedRow) {
          savedRow = { id: newId, ...recordPayload, is_booked: true } as PayrollRecord;
        }
      }

      // 2. Create Payment Voucher in rp_transactions (only after the payroll
      // record is confirmed saved, so no orphan voucher can appear in payment
      // history for an unpaid payroll).
      let voucherRef = "";
      // Reuse an existing voucher for the same payroll payment (e.g. an orphan
      // voucher from a previous failed payment attempt) instead of duplicating.
      const existingVoucher = await context.supabase
        .from("rp_transactions")
        .select("ref_no")
        .eq("owner_id", context.userId)
        .eq("party_type", "employee")
        .eq("party_id", item.employee_id)
        .eq("amount", item.net_salary)
        .eq("remarks", remarks)
        .neq("ref_no", "")
        .limit(1)
        .maybeSingle();
      if (!existingVoucher.error && existingVoucher.data?.ref_no) {
        voucherRef = String(existingVoucher.data.ref_no);
      }
      if (!voucherRef) {
        try {
          const rpRes = await context.supabase.rpc("save_rp_transaction", {
            p: {
              txn_type: "payment",
              txn_date: data.payment_date,
              account_id: data.account_id,
              to_account_id: "",
              party_type: "employee",
              party_id: item.employee_id,
              party_name: item.employee_name,
              amount: item.net_salary,
              remarks: remarks,
              manual_ref: "",
            },
          });
          if (!rpRes.error && rpRes.data) {
            const rpData = rpRes.data as Record<string, unknown>;
            voucherRef = String(rpData["ref_no"] ?? "");
          } else if (rpRes.error) {
            console.warn("Failed to auto-create rp voucher for payroll:", rpRes.error.message);
          }
        } catch (err) {
          console.warn("Failed to auto-create rp voucher for payroll:", err);
        }
      }

      // 3. Backfill voucher_ref (best-effort; Dr entry posts regardless)
      if (voucherRef && savedRow.id) {
        const refRes = await context.supabase
          .from("payroll_records")
          .update({ voucher_ref: voucherRef })
          .eq("id", savedRow.id);
        if (!refRes.error) savedRow = { ...savedRow, voucher_ref: voucherRef };
      }

      results.push(savedRow);
    }

    return results;
  });

/** Book (lock) payroll records for a month — must happen before payment */
export const bookPayrollRecords = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      year: z.number(),
      month: z.number(),
      records: z.array(
        z.object({
          id: z.string().optional(),
          employee_id: z.string(),
          employee_name: z.string(),
          designation: z.string(),
          basic_salary: z.number(),
          days_worked: z.number(),
          total_days: z.number(),
          trips: z.number(),
          allowance: z.number(),
          other_allowance: z.number().optional().default(0),
          gross_salary: z.number(),
          tax: z.number(),
          advance_adjusted: z.number(),
          other_deductions: z.number(),
          net_salary: z.number(),
          remarks: z.string().optional().default(""),
        }),
      ),
    }),
  )
  .handler(async ({ data, context }) => {
    const saved: PayrollRecord[] = [];
    const now = new Date().toISOString();

    for (const item of data.records) {
      // Check existing record
      const existing = await context.supabase
        .from("payroll_records")
        .select("id, payment_status")
        .eq("owner_id", context.userId)
        .eq("year", data.year)
        .eq("month", data.month)
        .eq("employee_id", item.employee_id)
        .maybeSingle();

      // If already paid, skip silently
      if (existing.data?.payment_status === "paid") {
        if (existing.data) saved.push(existing.data as unknown as PayrollRecord);
        continue;
      }

      const basePayload = {
        owner_id: context.userId,
        year: data.year,
        month: data.month,
        employee_id: item.employee_id,
        employee_name: item.employee_name,
        designation: item.designation,
        basic_salary: item.basic_salary,
        days_worked: item.days_worked,
        total_days: item.total_days,
        trips: item.trips,
        allowance: item.allowance,
        other_allowance: item.other_allowance ?? 0,
        gross_salary: item.gross_salary,
        tax: item.tax,
        advance_adjusted: item.advance_adjusted,
        other_deductions: item.other_deductions,
        net_salary: item.net_salary,
        payment_status: "booked" as const,
        remarks: item.remarks ?? "",
        updated_at: now,
      };

      if (existing.data?.id) {
        // Try update
        let res = await context.supabase
          .from("payroll_records")
          .update(basePayload)
          .eq("id", existing.data.id)
          .select("*")
          .maybeSingle();

        if (res.error && res.error.message.includes("other_allowance")) {
          const { other_allowance, ...fallback } = basePayload;
          res = await context.supabase
            .from("payroll_records")
            .update(fallback)
            .eq("id", existing.data.id)
            .select("*")
            .maybeSingle();
        }

        if (res.data) {
          saved.push({ ...(res.data as PayrollRecord), payment_status: "booked", is_booked: true });
        } else {
          saved.push({
            id: existing.data.id,
            ...basePayload,
            payment_status: "booked",
            is_booked: true,
          } as PayrollRecord);
        }
      } else {
        const newId = `pr-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
        let res = await context.supabase
          .from("payroll_records")
          .insert({
            id: newId,
            ...basePayload,
          })
          .select("*")
          .maybeSingle();

        if (res.error && res.error.message.includes("other_allowance")) {
          const { other_allowance, ...fallback } = basePayload;
          res = await context.supabase
            .from("payroll_records")
            .insert({
              id: newId,
              ...fallback,
            })
            .select("*")
            .maybeSingle();
        }

        if (res.data) {
          saved.push({ ...(res.data as PayrollRecord), payment_status: "booked", is_booked: true });
        } else {
          saved.push({
            id: newId,
            ...basePayload,
            payment_status: "booked",
            is_booked: true,
          } as PayrollRecord);
        }
      }
    }

    return saved;
  });

/** Unbook (unlock) payroll records for a month back to draft (only if not paid) */
export const unbookPayrollRecords = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      year: z.number(),
      month: z.number(),
    }),
  )
  .handler(async ({ data, context }) => {
    // Only unbook records that are NOT paid
    const res = await context.supabase
      .from("payroll_records")
      .update({ payment_status: "pending", updated_at: new Date().toISOString() })
      .eq("owner_id", context.userId)
      .eq("year", data.year)
      .eq("month", data.month)
      .neq("payment_status", "paid")
      .select("*");

    return res.data ?? [];
  });

export const deletePayrollRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("payroll_records")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return true;
  });

export const getEventsData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const events: ClubEvent[] = [];

    try {
      const res = await context.supabase
        .from("club_events")
        .select("*")
        .eq("owner_id", context.userId)
        .order("commencing_date", { ascending: false })
        .order("created_at", { ascending: false });
      if (!res.error && res.data) {
        events.push(...(res.data as unknown as ClubEvent[]));
      }
    } catch {
      // Table may not be migrated yet
    }

    return { events };
  });

export const saveEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      title: z.string().trim().min(1, "Programme name is required"),
      locality: z.string().trim().min(1, "Locality is required"),
      budget_required: z.number().min(0, "Budget must be positive"),
      budget_allocated: z.number().optional().default(0),
      budget_breakdown: z
        .array(
          z.object({
            id: z.string(),
            category: z.string(),
            description: z.string().optional().default(""),
            estimated_amount: z.number().default(0),
            allocated_amount: z.number().optional().default(0),
          }),
        )
        .optional()
        .default([]),
      commencing_date: z.string().trim().min(1, "Commencing date is required"),
      end_date: z.string().trim().optional().default(""),
      status: z.enum(["planned", "ongoing", "completed", "postponed"]).default("planned"),
      authorized_persons: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string(),
            designation: z.string().optional(),
            role: z.string().optional(),
            phone: z.string().optional(),
            type: z.enum(["employee", "member", "other"]).default("employee"),
          }),
        )
        .default([]),
      remarks: z.string().optional().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    const payload = {
      title: data.title,
      locality: data.locality,
      budget_required: data.budget_required,
      budget_allocated: data.budget_allocated,
      budget_breakdown: data.budget_breakdown,
      commencing_date: data.commencing_date,
      end_date: data.end_date,
      status: data.status,
      authorized_persons: data.authorized_persons,
      remarks: data.remarks,
      updated_at: new Date().toISOString(),
    };

    if (data.id && !data.id.startsWith("local-")) {
      let res = await context.supabase
        .from("club_events")
        .update(payload)
        .eq("id", data.id)
        .eq("owner_id", context.userId)
        .select("*")
        .single();
      if (res.error && res.error.message.includes("budget_breakdown")) {
        const { budget_breakdown: _b, ...fallbackPayload } = payload;
        res = await context.supabase
          .from("club_events")
          .update(fallbackPayload)
          .eq("id", data.id)
          .eq("owner_id", context.userId)
          .select("*")
          .single();
      }
      if (res.error) throw new Error(res.error.message);
      return res.data as ClubEvent;
    } else {
      const newId = `evt-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
      let res = await context.supabase
        .from("club_events")
        .insert({
          id: newId,
          owner_id: context.userId,
          ...payload,
        })
        .select("*")
        .single();
      if (res.error && res.error.message.includes("budget_breakdown")) {
        const { budget_breakdown: _b, ...fallbackPayload } = payload;
        res = await context.supabase
          .from("club_events")
          .insert({
            id: newId,
            owner_id: context.userId,
            ...fallbackPayload,
          })
          .select("*")
          .single();
      }
      if (res.error) throw new Error(res.error.message);
      return res.data as ClubEvent;
    }
  });

export const deleteEvent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("club_events")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return true;
  });

// ────────────────────────────────────────────────────────────
// EVENT MEETING MINUTES (कार्यविवरण / मिनेट)
// ────────────────────────────────────────────────────────────

export const getMinutesData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const minutes: EventMinutes[] = [];
    try {
      const res = await context.supabase
        .from("event_minutes")
        .select("*")
        .eq("owner_id", context.userId)
        .order("meeting_date", { ascending: false })
        .order("created_at", { ascending: false });
      if (!res.error && res.data) {
        minutes.push(...(res.data as unknown as EventMinutes[]));
      }
    } catch {
      // event_minutes migration 0017 not applied yet — treated as empty
    }
    return { minutes };
  });

export const saveMinutes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      event_id: z.string().trim().optional().default(""),
      meeting_date: z.string().trim().min(1),
      attendees: z
        .array(
          z.object({
            name: z.string().trim().min(1),
            designation: z.string().trim().optional(),
            category: z.enum(["member", "advisor", "representative"]),
          }),
        )
        .default([]),
      agenda: z
        .array(
          z.object({
            id: z.string().trim().min(1),
            text: z.string().trim().min(1),
            decision: z.string().trim().optional(),
            done: z.boolean().default(false),
          }),
        )
        .default([]),
      draft: z.string().max(20000).optional().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    const payload = {
      event_id: data.event_id,
      meeting_date: data.meeting_date,
      attendees: data.attendees,
      agenda: data.agenda,
      draft: data.draft,
      updated_at: new Date().toISOString(),
    };
    if (data.id && !data.id.startsWith("local-min-")) {
      const res = await context.supabase
        .from("event_minutes")
        .update(payload)
        .eq("id", data.id)
        .eq("owner_id", context.userId)
        .select("*")
        .single();
      if (res.error)
        throw new Error(
          "Could not save minutes. Please apply migration 0017_event_minutes.sql in Supabase.",
        );
      return res.data as unknown as EventMinutes;
    } else {
      const newId = `min-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
      const res = await context.supabase
        .from("event_minutes")
        .insert({ id: newId, owner_id: context.userId, ...payload })
        .select("*")
        .single();
      if (res.error)
        throw new Error(
          "Could not save minutes. Please apply migration 0017_event_minutes.sql in Supabase.",
        );
      return res.data as unknown as EventMinutes;
    }
  });

export const deleteMinutes = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("event_minutes")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return true;
  });

export const uploadLocalityPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      ward: z.string().regex(/^[1-9]\d?$/),
      card: z.string().trim().max(20),
      dataUrl: z
        .string()
        .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/)
        .max(4_500_000),
    }),
  )
  .handler(async ({ data, context }) => {
    const mime = data.dataUrl.slice(5, data.dataUrl.indexOf(";"));
    const base64 = data.dataUrl.slice(data.dataUrl.indexOf(",") + 1);
    const name = data.card ? data.card : `new-${Date.now().toString(36)}`;
    // Upsert into the owner-scoped locality_photos table (Storage-free)
    const up = await context.supabase
      .from("locality_photos")
      .upsert(
        { ward: data.ward, card: name, mime, data: base64 },
        { onConflict: "owner_id,ward,card" },
      )
      .select("ward,card")
      .single();
    if (up.error) throw new Error(up.error.message);
    return { ref: `locality:${data.ward}:${name}`, updated: true };
  });

export const getLocalityPhoto = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({ ward: z.string().regex(/^[1-9]\d?$/), card: z.string().trim().max(20) }),
  )
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("locality_photos")
      .select("mime,data")
      .eq("owner_id", context.userId)
      .eq("ward", data.ward)
      .eq("card", data.card)
      .maybeSingle();
    if (res.error) throw new Error(res.error.message);
    if (!res.data) return "";
    return `data:${res.data.mime || "image/jpeg"};base64,${res.data.data}`;
  });

export const deleteLocalityPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      ref: z.string().trim(),
      ward: z.string().optional(),
      card: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    // New style ref: locality:{ward}:{card} — delete the DB row
    if (data.ref.startsWith("locality:")) {
      const [, ward, card] = data.ref.split(":");
      if (!ward || !card) return false;
      const res = await context.supabase
        .from("locality_photos")
        .delete()
        .eq("owner_id", context.userId)
        .eq("ward", ward)
        .eq("card", card);
      if (res.error && res.error.code !== "PGRST116") throw new Error(res.error.message);
      return true;
    }
    // Legacy Storage URL cleanup
    const marker = "/object/public/locality-photos/";
    const idx = data.ref.indexOf(marker);
    if (idx === -1) return false;
    const path = decodeURIComponent(data.ref.slice(idx + marker.length).split("?")[0] || "");
    const top = path.split("/")[0];
    if (top !== context.userId) return false;
    const res = await context.supabase.storage.from("locality-photos").remove([path]);
    if (res.error) throw new Error(res.error.message);
    return true;
  });

// ═══════════════════════════════════════════════════════════
// VENDOR MASTER
// ═══════════════════════════════════════════════════════════

export const getVendorsData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const res = await context.supabase
        .from("vendor_master")
        .select("*")
        .eq("owner_id", context.userId)
        .order("name");
      if (res.error) throw new Error(res.error.message);
      return res.data as Vendor[];
    } catch {
      return [] as Vendor[];
    }
  });

export const saveVendor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      name: z.string(),
      address: z.string().optional(),
      pan_vat: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().optional(),
      due_days: z.number().optional(),
      opening_balance: z.number().optional(),
      balance_type: z.enum(["dr", "cr"]).optional(),
      is_active: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const payload = {
      name: data.name,
      address: data.address ?? "",
      pan_vat: data.pan_vat ?? "",
      phone: data.phone ?? "",
      email: data.email ?? "",
      due_days: data.due_days ?? 30,
      opening_balance: data.opening_balance ?? 0,
      balance_type: data.balance_type ?? "cr",
      is_active: data.is_active !== false,
      updated_at: new Date().toISOString(),
    };
    if (data.id && !data.id.startsWith("local-")) {
      const res = await context.supabase
        .from("vendor_master")
        .update(payload)
        .eq("id", data.id)
        .eq("owner_id", context.userId)
        .select("*")
        .single();
      if (res.error) throw new Error(res.error.message);
      return res.data as Vendor;
    } else {
      const newId = `ven-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
      const res = await context.supabase
        .from("vendor_master")
        .insert({ id: newId, owner_id: context.userId, ...payload })
        .select("*")
        .single();
      if (res.error) throw new Error(res.error.message);
      return res.data as Vendor;
    }
  });

export const deleteVendor = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("vendor_master")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return true;
  });

export const getVendorLedger = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ vendor_id: z.string() }))
  .handler(async ({ data, context }) => {
    try {
      const res = await context.supabase
        .from("vendor_ledger")
        .select("*")
        .eq("vendor_id", data.vendor_id)
        .eq("owner_id", context.userId)
        .order("created_at");
      if (res.error) throw new Error(res.error.message);
      return res.data as VendorLedgerEntry[];
    } catch {
      return [] as VendorLedgerEntry[];
    }
  });

// ═══════════════════════════════════════════════════════════
// ITEM MASTER & FIXED ASSET MASTER
// ═══════════════════════════════════════════════════════════

export const getItemMaster = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ category: z.string().optional() }).optional())
  .handler(async ({ data, context }) => {
    try {
      let query = context.supabase
        .from("item_master")
        .select("*")
        .eq("owner_id", context.userId)
        .order("item_code");
      if (data?.category) query = query.eq("category", data.category);
      const res = await query;
      if (res.error) throw new Error(res.error.message);
      return (res.data || []) as ItemMaster[];
    } catch {
      return [] as ItemMaster[];
    }
  });

export const saveItemMaster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      item_code: z.string(),
      name: z.string(),
      parent: z.string().optional(),
      sub_parent: z.string().optional(),
      uom: z.string().optional(),
      units: z.number().optional(),
      amount: z.number().optional(),
      category: z.enum(["asset", "item"]).optional(),
      last_rate: z.number().optional(),
      is_active: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const payload = {
      item_code: data.item_code,
      name: data.name,
      parent: data.parent ?? "",
      sub_parent: data.sub_parent ?? "",
      uom: data.uom ?? "nos",
      units: data.units ?? 1,
      amount: data.amount ?? 0,
      category: data.category ?? "item",
      last_rate: data.last_rate ?? data.amount ?? 0,
      is_active: data.is_active !== false,
      updated_at: new Date().toISOString(),
    };
    if (data.id && !data.id.startsWith("local-")) {
      const res = await context.supabase
        .from("item_master")
        .update(payload)
        .eq("id", data.id)
        .eq("owner_id", context.userId)
        .select("*")
        .single();
      if (res.error) throw new Error(res.error.message);
      return res.data as ItemMaster;
    } else {
      const newId = `itm-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
      const res = await context.supabase
        .from("item_master")
        .insert({ id: newId, owner_id: context.userId, ...payload })
        .select("*")
        .single();
      if (res.error) throw new Error(res.error.message);
      return res.data as ItemMaster;
    }
  });

export const deleteItemMaster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("item_master")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return { success: true };
  });

export const getFixedAssetMaster = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const res = await context.supabase
        .from("fixed_asset_master")
        .select("*")
        .eq("owner_id", context.userId)
        .order("code");
      if (res.error) throw new Error(res.error.message);
      return (res.data || []) as FixedAssetMaster[];
    } catch {
      return [] as FixedAssetMaster[];
    }
  });

export const saveFixedAssetMaster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      code: z.string(),
      name: z.string(),
      parent: z.string().optional(),
      sub_parent: z.string().optional(),
      uom: z.string().optional(),
      units: z.number().optional(),
      amount: z.number().optional(),
      is_active: z.boolean().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const payload = {
      code: data.code,
      name: data.name,
      parent: data.parent ?? "",
      sub_parent: data.sub_parent ?? "",
      uom: data.uom ?? "nos",
      units: data.units ?? 1,
      amount: data.amount ?? 0,
      is_active: data.is_active !== false,
      updated_at: new Date().toISOString(),
    };
    if (data.id && !data.id.startsWith("local-")) {
      const res = await context.supabase
        .from("fixed_asset_master")
        .update(payload)
        .eq("id", data.id)
        .eq("owner_id", context.userId)
        .select("*")
        .single();
      if (res.error) throw new Error(res.error.message);
      return res.data as FixedAssetMaster;
    } else {
      const newId = `ast-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
      const res = await context.supabase
        .from("fixed_asset_master")
        .insert({ id: newId, owner_id: context.userId, ...payload })
        .select("*")
        .single();
      if (res.error) throw new Error(res.error.message);
      return res.data as FixedAssetMaster;
    }
  });

export const deleteFixedAssetMaster = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("fixed_asset_master")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return { success: true };
  });

// ═══════════════════════════════════════════════════════════
// EXPENSE RECORDS (Fixed Assets / Items / OpEx)
// ═══════════════════════════════════════════════════════════

export const getExpensesData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ expense_type: z.string().optional() }).optional())
  .handler(async ({ data, context }) => {
    try {
      let query = context.supabase
        .from("expense_records")
        .select("*")
        .eq("owner_id", context.userId)
        .order("created_at", { ascending: false });
      if (data?.expense_type) query = query.eq("expense_type", data.expense_type);
      const res = await query;
      if (res.error) throw new Error(res.error.message);
      return res.data as ExpenseRecord[];
    } catch {
      return [] as ExpenseRecord[];
    }
  });

export const saveExpenseRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      expense_type: z.enum(["fixed_asset", "item", "expense"]),
      date_bs: z.string(),
      bill_number: z.string().optional(),
      vendor_id: z.string().optional(),
      vendor_name: z.string().optional(),
      linked_member_id: z.string().optional(),
      linked_employee_id: z.string().optional(),
      employee_reimbursed: z.boolean().optional(),
      linked_event_id: z.string().optional(),
      line_items: z.array(z.any()),
      other_charges: z.number().optional(),
      other_charges_desc: z.string().optional(),
      discount: z.number().optional(),
      discount_desc: z.string().optional(),
      subtotal: z.number().optional(),
      final_amount: z.number(),
      bill_scanned_amount: z.number().optional(),
      bill_match_status: z.enum(["match", "mismatch", "pending"]).optional(),
      remarks: z.string().optional(),
      status: z.enum(["draft", "approved"]).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const billNo = (data.bill_number ?? "").trim();
    const vendorId = data.vendor_id ?? "";
    const vendorName = (data.vendor_name ?? "").trim().toLowerCase();
    if (billNo && (vendorId || vendorName)) {
      // Same vendor (id or typed name) + same bill number must not be saved twice.
      let dup = context.supabase
        .from("expense_records")
        .select("id,vendor_name,bill_number")
        .eq("owner_id", context.userId)
        .eq("bill_number", billNo)
        .limit(1);
      if (vendorId) dup = dup.eq("vendor_id", vendorId);
      else dup = dup.ilike("vendor_name", vendorName);
      if (data.id && !data.id.startsWith("local-")) dup = dup.neq("id", data.id);
      const dupRes = await dup;
      if (!dupRes.error && (dupRes.data?.length ?? 0) > 0) {
        throw new Error(
          `${
            vendorName.charAt(0).toUpperCase() + vendorName.slice(1) || "यो"
          } जना/विक्रेताको बिल नं. ${billNo} पहिले नै दर्ता भइसकेको छ।`,
        );
      }
    }
    const payload = {
      expense_type: data.expense_type,
      date_bs: data.date_bs,
      bill_number: data.bill_number ?? "",
      vendor_id: data.vendor_id ?? "",
      vendor_name: data.vendor_name ?? "",
      linked_member_id: data.linked_member_id ?? "",
      linked_employee_id: data.linked_employee_id ?? "",
      employee_reimbursed: data.employee_reimbursed === true,
      linked_event_id: data.linked_event_id ?? "",
      line_items: data.line_items,
      other_charges: data.other_charges ?? 0,
      other_charges_desc: data.other_charges_desc ?? "",
      discount: data.discount ?? 0,
      discount_desc: data.discount_desc ?? "",
      subtotal: data.subtotal ?? 0,
      final_amount: data.final_amount,
      bill_scanned_amount: data.bill_scanned_amount ?? 0,
      bill_match_status: data.bill_match_status ?? "pending",
      remarks: data.remarks ?? "",
      status: data.status ?? "draft",
      updated_at: new Date().toISOString(),
    };
    if (data.id && !data.id.startsWith("local-")) {
      let res = await context.supabase
        .from("expense_records")
        .update(payload)
        .eq("id", data.id)
        .eq("owner_id", context.userId)
        .select("*")
        .single();
      // Older DBs may not have the employee_reimbursed column yet — retry without it
      if (res.error && `${res.error.message}`.includes("employee_reimbursed")) {
        const { employee_reimbursed: _skip, ...rest } = payload as Record<string, unknown>;
        res = await context.supabase
          .from("expense_records")
          .update(rest)
          .eq("id", data.id)
          .eq("owner_id", context.userId)
          .select("*")
          .single();
      }
      if (res.error) throw new Error(res.error.message);
      return res.data as ExpenseRecord;
    } else {
      const newId = `exp-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
      let res = await context.supabase
        .from("expense_records")
        .insert({ id: newId, owner_id: context.userId, ...payload })
        .select("*")
        .single();
      if (res.error && `${res.error.message}`.includes("employee_reimbursed")) {
        const { employee_reimbursed: _skip, ...rest } = payload as Record<string, unknown>;
        res = await context.supabase
          .from("expense_records")
          .insert({ id: newId, owner_id: context.userId, ...rest })
          .select("*")
          .single();
      }
      if (res.error) throw new Error(res.error.message);
      return res.data as ExpenseRecord;
    }
  });

export const deleteExpenseRecord = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("expense_records")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return true;
  });

// ═══════════════════════════════════════════════════════════
// PURCHASE REQUISITIONS (खरिद माग)
// ═══════════════════════════════════════════════════════════

export const getPurchaseRequisitions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const res = await context.supabase
        .from("purchase_requisitions")
        .select("*")
        .eq("owner_id", context.userId)
        .order("created_at", { ascending: false });
      if (res.error) throw new Error(res.error.message);
      return res.data as PurchaseRequisition[];
    } catch {
      // Table not migrated yet — treated as empty.
      return [] as PurchaseRequisition[];
    }
  });

export const savePurchaseRequisition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      requester_employee_id: z.string().optional().default(""),
      requester_name: z.string().optional().default(""),
      date_bs: z.string().trim().min(1, "मिति आवश्यक छ।"),
      title: z.string().trim().min(1, "खरिद मागको नाम आवश्यक छ।"),
      quantity: z.number().min(0, "परिमाण ऋणात्मक हुन सक्दैन।"),
      uom: z.string().trim().min(1, "इकाई (UOM) आवश्यक छ।"),
      reason: z.string().trim().min(1, "मागको कारण आवश्यक छ।"),
      place: z.string().trim().min(1, "मागको स्थान आवश्यक छ।"),
      remarks: z.string().optional().default(""),
      approving_authority: z.string().trim().min(1, "स्वीकृत गर्ने अधिकारी आवश्यक छ।"),
    }),
  )
  .handler(async ({ data, context }) => {
    const payload = {
      requester_employee_id: data.requester_employee_id ?? "",
      requester_name: data.requester_name ?? "",
      date_bs: data.date_bs,
      title: data.title,
      quantity: data.quantity,
      uom: data.uom,
      reason: data.reason,
      place: data.place,
      remarks: data.remarks ?? "",
      approving_authority: data.approving_authority,
      // A fresh submission always re-enters the review queue.
      status: "pending" as const,
      admin_remarks: "",
      reviewed_by: "",
      reviewed_at: null,
      updated_at: new Date().toISOString(),
    };
    if (data.id && !data.id.startsWith("local-")) {
      const res = await context.supabase
        .from("purchase_requisitions")
        .update(payload)
        .eq("id", data.id)
        .eq("owner_id", context.userId)
        .select("*")
        .single();
      if (res.error) throw new Error(res.error.message);
      return res.data as PurchaseRequisition;
    }
    const newId = `preq-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const res = await context.supabase
      .from("purchase_requisitions")
      .insert({ id: newId, owner_id: context.userId, ...payload })
      .select("*")
      .single();
    if (res.error) throw new Error(res.error.message);
    return res.data as PurchaseRequisition;
  });

export const reviewPurchaseRequisition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string(),
      status: z.enum(["pending", "approved", "rejected", "on_hold"]),
      admin_remarks: z.string().optional().default(""),
      reviewed_by: z.string().optional().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("purchase_requisitions")
      .update({
        status: data.status,
        admin_remarks: data.admin_remarks ?? "",
        reviewed_by: data.reviewed_by ?? "",
        reviewed_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      })
      .eq("id", data.id)
      .eq("owner_id", context.userId)
      .select("*")
      .single();
    if (res.error) throw new Error(res.error.message);
    return res.data as PurchaseRequisition;
  });

export const deletePurchaseRequisition = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("purchase_requisitions")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return true;
  });

// Convenience: fetch only employees (subset of getMembersData)
export const getEmployeesData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const res = await context.supabase
        .from("employee_master")
        .select("*")
        .eq("owner_id", context.userId)
        .order("name");
      if (res.error) throw new Error(res.error.message);
      return res.data as Employee[];
    } catch {
      return [] as Employee[];
    }
  });

// ═══════════════════════════════════════════════════════════
// APP CONFIGURATION (Entity & AI)
// ═══════════════════════════════════════════════════════════

export const getAppConfiguration = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const res = await context.supabase
        .from("app_configuration")
        .select("*")
        .eq("owner_id", context.userId)
        .order("updated_at", { ascending: false })
        .limit(1);
      if (res.error) throw new Error(res.error.message);
      return (res.data?.[0] as Record<string, unknown> | undefined) ?? null;
    } catch {
      return null;
    }
  });

export const saveAppConfiguration = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      entity_name: z.string().optional(),
      entity_sub_name: z.string().optional(),
      tagline: z.string().optional(),
      address: z.string().optional(),
      pan_vat: z.string().optional(),
      phone: z.string().optional(),
      email: z.string().optional(),
      logo_url: z.string().optional(),
      fiscal_year_start: z.string().trim().max(10).optional().default(""),
      fiscal_year_end: z.string().trim().max(10).optional().default(""),
      ai_provider: z.enum(["gemini", "openrouter", "openai", "custom"]).optional(),
      gemini_api_key: z.string().optional(),
      gemini_model: z.string().optional(),
      openrouter_api_key: z.string().optional(),
      openrouter_model: z.string().optional(),
      openai_api_key: z.string().optional(),
      openai_model: z.string().optional(),
      custom_ai_endpoint: z.string().optional(),
      custom_ai_key: z.string().optional(),
      custom_ai_model: z.string().optional(),
      admin_pin: z.string().trim().max(10).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdminRole(context.userId);
    const KEY_COLS = ["gemini_api_key", "openrouter_api_key", "openai_api_key", "custom_ai_key"];
    // Some databases may still have the pre-key table shape — probe which key columns exist
    const probe = await context.supabase
      .from("app_configuration")
      .select(`id,${KEY_COLS.join(",")}`)
      .limit(1);
    const hasKeys = !probe.error;
    const missingCol = (msg: string) => {
      const m = /Could not find the '([^']+)' column|column "([^"]+)" of relation/i.exec(msg || "");
      return m?.[1] || m?.[2];
    };
    const existingPre = await context.supabase
      .from("app_configuration")
      .select("id")
      .eq("owner_id", context.userId)
      .order("updated_at", { ascending: false })
      .limit(1);
    const existingPreId = existingPre.data?.[0]?.id as string | undefined;

    const payload: Record<string, unknown> = {
      ...data,
      id: existingPreId || context.userId,
      owner_id: context.userId,
      updated_at: new Date().toISOString(),
    };
    if (typeof data.admin_pin === "string" && data.admin_pin.trim()) {
      payload["admin_pin"] = hashSecret(data.admin_pin.trim());
    } else {
      delete payload["admin_pin"];
    }
    if (!hasKeys) for (const k of KEY_COLS) delete payload[k];
    const send = (pl: Record<string, unknown>) =>
      context.supabase
        .from("app_configuration")
        .upsert(pl, { onConflict: "owner_id" })
        .select("*")
        .single();
    let res = await send(payload);
    for (let i = 0; res.error && i < 20; i++) {
      const col = missingCol(res.error.message);
      if (!col || !(col in payload)) break;
      delete payload[col];
      res = await send(payload);
    }
    if (!res.error) return res.data;
    // Fallback for databases where the owner-unique constraint is absent:
    // update the owner's row if present, otherwise insert a fresh one.
    let msg = res.error.message || "Configuration could not be saved.";
    const existing = await context.supabase
      .from("app_configuration")
      .select("id")
      .eq("owner_id", context.userId)
      .order("updated_at", { ascending: false })
      .limit(1);
    const existingId = existing.data?.[0]?.id as string | undefined;
    if (existingId) {
      const upd = await context.supabase
        .from("app_configuration")
        .update(payload)
        .eq("id", existingId)
        .select("*")
        .single();
      if (!upd.error) return upd.data;
      const col = missingCol(upd.error.message);
      if (col && col in payload) {
        delete payload[col];
        const retry = await context.supabase
          .from("app_configuration")
          .update(payload)
          .eq("id", existingId)
          .select("*")
          .single();
        if (!retry.error) return retry.data;
        msg = retry.error.message || msg;
      } else {
        msg = upd.error.message || msg;
      }
    } else if (!existing.error) {
      const ins = await context.supabase
        .from("app_configuration")
        .insert(payload)
        .select("*")
        .single();
      if (!ins.error) return ins.data;
      const col = missingCol(ins.error.message);
      if (col && col in payload) {
        delete payload[col];
        const retry = await context.supabase
          .from("app_configuration")
          .insert(payload)
          .select("*")
          .single();
        if (!retry.error) return retry.data;
        msg = retry.error.message || msg;
      } else {
        msg = ins.error.message || msg;
      }
    } else {
      msg = existing.error.message || msg;
    }
    if (/Could not find the/.test(msg)) {
      msg =
        "app_configuration मा केही columns छैनन्। Supabase SQL Editor मा migration 0016_app_configuration.sql फेरि Run गर्नुहोस् (त्यसपछि API keys यी अधूरा columns मा सुरक्षित हुनेछन्)। " +
        msg;
    }
    throw new Error(msg);
  });

/* ── Receipts & Payments module ───────────────────────────────── */

/**
 * Next cash-book reference per transaction type for the fiscal year of txn_date.
 * Reads the same rp_counters row the atomic save allocates from, so the preview
 * matches the number that will actually be assigned.
 */
export const getRpRefPreview = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ txn_date: z.string().regex(/^\d{4}\/\d{2}\/\d{2}$/) }))
  .handler(async ({ data, context }) => {
    const fy = fiscalYear(data.txn_date);
    if (!fy || !FISCAL_YEARS.includes(fy)) return null;
    const res = await context.supabase
      .from("rp_counters")
      .select("txn_type,last_number")
      .eq("owner_id", context.userId)
      .eq("fiscal_year", fy);
    if (res.error) throw new Error(res.error.message);
    const last: Partial<Record<RPTxnType, number>> = {};
    for (const row of (res.data ?? []) as { txn_type: string; last_number: number }[]) {
      const t = row.txn_type as RPTxnType;
      if (t in RP_REF_PREFIX && typeof row.last_number === "number") {
        last[t] = Math.max(last[t] || 0, row.last_number);
      }
    }
    return {
      fiscal_year: fy,
      receipt: rpReference("receipt", (last.receipt || 0) + 1),
      payment: rpReference("payment", (last.payment || 0) + 1),
      transfer: rpReference("transfer", (last.transfer || 0) + 1),
    };
  });

export const getRpData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const [accRes, custRes, vendRes, empRes, txRes, evtRes] = await Promise.all([
        context.supabase
          .from("rp_accounts")
          .select("*")
          .eq("owner_id", context.userId)
          .order("created_at"),
        context.supabase
          .from("customer_master")
          .select("id,name")
          .eq("owner_id", context.userId)
          .order("name"),
        context.supabase
          .from("vendor_master")
          .select("id,name")
          .eq("owner_id", context.userId)
          .order("name"),
        context.supabase
          .from("employee_master")
          .select("id,name")
          .eq("owner_id", context.userId)
          .order("name"),
        context.supabase
          .from("rp_transactions")
          .select("*")
          .eq("owner_id", context.userId)
          .order("created_at", { ascending: false }),
        context.supabase
          .from("club_events")
          .select("id, title, locality, status")
          .eq("owner_id", context.userId)
          .order("created_at", { ascending: false }),
      ]);
      const errors = [accRes, custRes, vendRes, empRes, txRes].filter((r) => r.error);
      if (errors.length) throw new Error(errors[0].error?.message || "Load failed");

      // Club members (same table fallback as getMembersData) for member receipts
      type MemberOpt = {
        id?: string;
        name?: string;
        designation?: string;
        membership_fee?: number;
        status?: string;
      };
      let members: Array<{
        id: string;
        name: string;
        designation?: string;
        membership_fee?: number;
        status?: string;
      }> = [];
      try {
        let memRes = await context.supabase
          .from("members")
          .select("*")
          .eq("owner_id", context.userId)
          .order("name");
        if (memRes.error || !memRes.data || memRes.data.length === 0) {
          memRes = await context.supabase
            .from("club_members")
            .select("*")
            .eq("owner_id", context.userId)
            .order("name");
        }
        if (memRes.error || !memRes.data || memRes.data.length === 0) {
          memRes = await context.supabase
            .from("bod_members")
            .select("*")
            .eq("owner_id", context.userId)
            .order("name");
        }
        if (!memRes.error && memRes.data) {
          members = (memRes.data as unknown as MemberOpt[]).map((m) => ({
            id: String(m.id ?? ""),
            name: String(m.name ?? ""),
            designation: String(m.designation ?? ""),
            membership_fee: Number(m.membership_fee) || 0,
            status: String(m.status ?? "active"),
          }));
        }
      } catch {
        // Table may not be migrated yet
      }

      const accounts = (accRes.data ?? []).map((a) => ({
        ...a,
        opening_balance: Number(a.opening_balance) || 0,
      }));
      const accountsById = new Map(accounts.map((a) => [a.id as string, a]));

      // Events / Programmes list for donation linking
      const events: Array<{ id: string; title: string; locality?: string; status?: string }> =
        evtRes.data ?? [];
      const eventsById = new Map(events.map((e) => [e.id, e]));

      const transactions = (txRes.data ?? []).map((t: Record<string, unknown>) => {
        const pType = String(t.party_type || "");
        const rawRemarks = String(t.remarks || "");
        const progFromRemarks = rawRemarks.match(/\[कार्यक्रम:\s*([^\]]+)\]/)?.[1] || "";
        const evTitle =
          String(t.linked_event_title || "") ||
          (pType === "donation" && t.party_id && eventsById.get(String(t.party_id))?.title) ||
          progFromRemarks;
        return {
          ...t,
          account_name: (accountsById.get(String(t.account_id ?? ""))?.name ?? null) as
            string | null,
          linked_event_title: evTitle || undefined,
          company_name:
            String(t.company_name || "") ||
            (pType === "donation" ? String(t.party_name || "") : undefined),
        };
      });

      // TDS/SST accumulation from payroll records
      let tds_sst_accrued = 0;
      try {
        const prRes = await context.supabase
          .from("payroll_records")
          .select("tax, payment_status")
          .eq("owner_id", context.userId);
        if (prRes.data) {
          tds_sst_accrued = prRes.data.reduce(
            (sum, r: { tax?: number; payment_status?: string }) => sum + (Number(r.tax) || 0),
            0,
          );
        }
      } catch {}

      // TDS/SST payments made in rp_transactions
      const tds_sst_paid = (txRes.data ?? []).reduce((sum, t: Record<string, unknown>) => {
        if (t.txn_type === "payment") {
          const pType = String(t.party_type || "").toLowerCase();
          const pName = String(t.party_name || "").toUpperCase();
          const remarks = String(t.remarks || "").toUpperCase();
          if (
            pType === "tax" ||
            pName.includes("TDS") ||
            pName.includes("SST") ||
            remarks.includes("TDS") ||
            remarks.includes("SST")
          ) {
            return sum + (Number(t.amount) || 0);
          }
        }
        return sum;
      }, 0);

      const tds_sst = {
        accrued: tds_sst_accrued,
        paid: tds_sst_paid,
        balance: Math.max(0, tds_sst_accrued - tds_sst_paid),
      };

      return {
        accounts,
        transactions,
        customers: custRes.data ?? [],
        vendors: vendRes.data ?? [],
        employees: empRes.data ?? [],
        members,
        events,
        tds_sst,
      };
    } catch {
      return {
        accounts: [] as unknown[],
        transactions: [] as unknown[],
        customers: [] as unknown[],
        vendors: [] as unknown[],
        employees: [] as unknown[],
        members: [] as unknown[],
        events: [] as unknown[],
        tds_sst: { accrued: 0, paid: 0, balance: 0 },
      };
    }
  });

export const saveRpAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      account_type: z.enum(["cash", "bank"]),
      name: z.string().min(1),
      account_number: z.string().optional(),
      opening_balance: z.number().default(0),
      address: z.string().optional(),
      remarks: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const payload = {
      account_type: data.account_type,
      name: data.name,
      account_number: data.account_number ?? "",
      opening_balance: data.opening_balance ?? 0,
      address: data.address ?? "",
      remarks: data.remarks ?? "",
      owner_id: context.userId,
    };
    if (data.id && !data.id.startsWith("local-")) {
      const res = await context.supabase
        .from("rp_accounts")
        .update(payload)
        .eq("id", data.id)
        .eq("owner_id", context.userId)
        .select("*")
        .single();
      if (res.error) throw new Error(res.error.message);
      return res.data;
    }
    const newId = `rpa-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const res = await context.supabase
      .from("rp_accounts")
      .insert({ id: newId, ...payload })
      .select("*")
      .single();
    if (res.error) throw new Error(res.error.message);
    return res.data;
  });

export const deleteRpAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("rp_accounts")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return { ok: true };
  });

export const saveRpTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      txn_type: z.enum(["receipt", "payment", "transfer"]),
      txn_date: z.string().regex(/^\d{4}\/\d{2}\/\d{2}$/),
      account_id: z.string(),
      to_account_id: z.string().optional(),
      party_type: z.string().optional(),
      party_id: z.string().optional(),
      party_name: z.string().optional(),
      amount: z.number().positive(),
      remarks: z.string().optional(),
      manual_ref: z.string().max(40).optional(),
      company_name: z.string().optional(),
      linked_event_id: z.string().optional(),
      linked_event_title: z.string().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const isDonation = data.party_type === "donation";
    const partyName =
      isDonation && data.company_name?.trim()
        ? data.company_name.trim()
        : (data.party_name ?? "").trim();

    // Include linked programme in remarks if not already present
    let finalRemarks = (data.remarks ?? "").trim();
    if (isDonation && data.linked_event_title?.trim()) {
      const progTag = `[कार्यक्रम: ${data.linked_event_title.trim()}]`;
      if (!finalRemarks.includes(progTag)) {
        finalRemarks = finalRemarks ? `${progTag} ${finalRemarks}` : progTag;
      }
    }

    const res = await context.supabase.rpc("save_rp_transaction", {
      p: {
        txn_type: data.txn_type,
        txn_date: data.txn_date,
        account_id: data.account_id,
        to_account_id: data.to_account_id ?? "",
        party_type: data.party_type ?? "",
        party_id: isDonation && data.linked_event_id ? data.linked_event_id : (data.party_id ?? ""),
        party_name: partyName,
        amount: data.amount,
        remarks: finalRemarks,
        manual_ref: data.manual_ref ?? "",
      },
    });
    if (res.error) throw new Error(res.error.message);
    const row = res.data as Record<string, unknown> | null;
    if (!row || typeof row["ref_no"] !== "string") {
      throw new Error("रसिद नम्बर तालयो गर्न सकिएन (RPC result खाली छ)।");
    }

    const rid = String(row["id"] || "");
    if (rid && (data.company_name || data.linked_event_id || data.linked_event_title)) {
      try {
        await context.supabase
          .from("rp_transactions")
          .update({
            company_name: data.company_name || "",
            linked_event_id: data.linked_event_id || "",
            linked_event_title: data.linked_event_title || "",
          })
          .eq("id", rid);
      } catch {
        // Optional columns
      }
    }

    return {
      ...(row as unknown as RPTransactionRow),
      company_name: data.company_name || undefined,
      linked_event_id: data.linked_event_id || undefined,
      linked_event_title: data.linked_event_title || undefined,
    };
  });

export const deleteRpTransaction = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("rp_transactions")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return { ok: true };
  });

export interface RPTransactionRow {
  id: string;
  txn_type: "receipt" | "payment" | "transfer";
  ref_no: string;
  account_id: string;
  to_account_id?: string | null;
  party_name?: string | null;
  account_name?: string | null;
  amount: number;
  [k: string]: unknown;
}

export const getRpAccounts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const res = await context.supabase
        .from("rp_accounts")
        .select("id,name,account_type,account_number,opening_balance")
        .eq("owner_id", context.userId)
        .order("account_type")
        .order("name");
      if (res.error) throw new Error(res.error.message);
      return (res.data || []) as unknown as Array<{
        id: string;
        name: string;
        account_type: "cash" | "bank";
        account_number: string | null;
        opening_balance: number;
      }>;
    } catch {
      return [];
    }
  });

/* ── Theli daily log ─────────────────────────────────────────── */

const theliEntrySchema = z
  .object({
    from: z.string().trim().optional().default(""),
    to: z.string().trim().optional().default(""),
    count: z.number().optional().default(0),
  })
  .transform((e) => ({ from: e.from, to: e.to, count: Math.max(0, Math.round(e.count)) }));

const cleanTheliEntries = (entries: { from: string; to: string; count: number }[]) =>
  entries.filter((e) => e.from || e.to || e.count > 0);

export const getTheliData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const logs: TheliLog[] = [];
    const employees: Employee[] = [];
    const members: Member[] = [];
    try {
      const res = await context.supabase
        .from("theli_logs")
        .select("*")
        .eq("owner_id", context.userId)
        .order("log_date", { ascending: false })
        .order("created_at", { ascending: false });
      if (!res.error && res.data) logs.push(...(res.data as unknown as TheliLog[]));
    } catch {
      // table may not be migrated yet
    }
    try {
      const empRes = await context.supabase
        .from("employee_master")
        .select("*")
        .eq("owner_id", context.userId)
        .order("created_at", { ascending: true });
      if (!empRes.error && empRes.data) employees.push(...(empRes.data as unknown as Employee[]));
    } catch {
      // table may not be migrated yet
    }
    try {
      let memRes = await context.supabase
        .from("members")
        .select("*")
        .eq("owner_id", context.userId)
        .order("created_at", { ascending: true });
      if (memRes.error || !memRes.data || memRes.data.length === 0) {
        memRes = await context.supabase
          .from("club_members")
          .select("*")
          .eq("owner_id", context.userId)
          .order("created_at", { ascending: true });
      }
      if (memRes.error || !memRes.data || memRes.data.length === 0) {
        memRes = await context.supabase
          .from("bod_members")
          .select("*")
          .eq("owner_id", context.userId)
          .order("created_at", { ascending: true });
      }
      if (!memRes.error && memRes.data) members.push(...(memRes.data as unknown as Member[]));
    } catch {
      // table may not be migrated yet
    }
    return { logs, employees, members };
  });

export const saveTheliLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      log_date: z.string().trim().min(1, "Log date is required"),
      ward: z.string().trim().optional().default(""),
      employee_id: z.string().trim(),
      employee_name: z.string().trim(),
      supervisor_type: z.enum(["member", "employee"]).optional().default("member"),
      supervisor_id: z.string().trim().optional().default(""),
      supervisor_name: z.string().trim().optional().default(""),
      opening_balance: z.number().optional().default(0),
      out_entries: z.array(theliEntrySchema).optional().default([]),
      in_entries: z.array(theliEntrySchema).optional().default([]),
      closing_serial: z.string().trim().optional().default(""),
      cancelled_count: z.number().min(0).optional().default(0),
      settled: z.boolean().optional().default(false),
      amount: z.number().min(0).optional().default(0),
      cleared_amount: z.number().min(0).optional().default(0),
      remarks: z.string().trim().optional().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    const outEntries = cleanTheliEntries(data.out_entries);
    const inEntries = cleanTheliEntries(data.in_entries);
    if (!data.employee_name) throw new Error("कर्मचारी छान्नुहोस्।");
    if (outEntries.length === 0)
      throw new Error("बिहान निकालिएको थेलीको दायरा (देखि–सम्म सिरियल) भर्नुहोस्।");
    const payload = {
      log_date: data.log_date,
      ward: data.ward,
      employee_id: data.employee_id,
      employee_name: data.employee_name,
      supervisor_type: data.supervisor_type,
      supervisor_id: data.supervisor_id,
      supervisor_name: data.supervisor_name,
      opening_balance: data.opening_balance ?? 0,
      out_entries: outEntries,
      in_entries: inEntries,
      closing_serial: data.closing_serial ?? "",
      cancelled_count: data.cancelled_count ?? 0,
      settled: data.settled ?? false,
      amount: data.amount ?? 0,
      cleared_amount: data.cleared_amount ?? 0,
      remarks: data.remarks,
      updated_at: new Date().toISOString(),
    };
    if (data.id && !data.id.startsWith("local-")) {
      const res = await context.supabase
        .from("theli_logs")
        .update(payload)
        .eq("id", data.id)
        .eq("owner_id", context.userId)
        .select("*")
        .single();
      if (res.error) throw new Error(res.error.message);
      return res.data as TheliLog;
    }
    const newId = `th-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
    const res = await context.supabase
      .from("theli_logs")
      .insert({ id: newId, owner_id: context.userId, ...payload })
      .select("*")
      .single();
    if (res.error) throw new Error(res.error.message);
    return res.data as TheliLog;
  });

export const deleteTheliLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("theli_logs")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) throw new Error(res.error.message);
    return true;
  });

/* ══════════════════════════════════════════════════════════════════
   THELI STOCK & ISSUANCE SERVER FUNCTIONS
   ══════════════════════════════════════════════════════════════════ */

export const getTheliStockData = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const batches: TheliStockBatch[] = [];
    const items: TheliStockItem[] = [];
    const logs: TheliLog[] = [];
    const employees: Employee[] = [];
    const members: Member[] = [];

    try {
      const res = await context.supabase
        .from("theli_stock_batches")
        .select("*")
        .eq("owner_id", context.userId)
        .order("created_at", { ascending: false });
      if (!res.error && res.data) batches.push(...(res.data as unknown as TheliStockBatch[]));
    } catch {
      // Table may not be migrated yet
    }

    try {
      const res = await context.supabase
        .from("theli_stock_items")
        .select("*")
        .eq("owner_id", context.userId)
        .order("theli_no", { ascending: true });
      if (!res.error && res.data) items.push(...(res.data as unknown as TheliStockItem[]));
    } catch {
      // Table may not be migrated yet
    }

    // Self-heal legacy rows where a partial conversion marked the whole theli
    // finished but left unbooked vouchers stranded with no active range to
    // report / convert. Split that leftover range into its own active theli,
    // still assigned to the same collector.
    try {
      const existingKeys = new Set(
        items.map((it) => `${it.ward}|${it.fiscal_year}|${it.range_from}|${it.range_to}`),
      );
      const legacyParents = items.filter(
        (it) =>
          it.converted_to_receipt === true &&
          it.status === "completed" &&
          Number(it.remaining_vouchers_count) > 0,
      );
      for (const parent of legacyParents) {
        let remaining: { from: string; to: string; count: number } | null = null;
        if (parent.remaining_range_from && parent.remaining_range_to) {
          remaining = {
            from: parent.remaining_range_from,
            to: parent.remaining_range_to,
            count: Number(parent.remaining_vouchers_count),
          };
        } else if (parent.last_voucher_booked) {
          const calc = calculateTheliBooking(parent, parent.last_voucher_booked);
          remaining =
            calc.remainingRange &&
            calc.remainingRange.count < Number(parent.total_vouchers)
              ? calc.remainingRange
              : null;
        }
        if (!remaining || remaining.count <= 0) continue;

        const key = `${parent.ward}|${parent.fiscal_year}|${remaining.from}|${remaining.to}`;
        const ownKey = `${parent.ward}|${parent.fiscal_year}|${parent.range_from}|${parent.range_to}`;
        let childEnsured = key !== ownKey && existingKeys.has(key);
        if (!childEnsured) {
          const child = buildRemainingTheliItem(
            parent,
            remaining,
            `th-rem-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
          );
          let ins = await context.supabase
            .from("theli_stock_items")
            .insert({ ...child, owner_id: context.userId });
          if (ins.error) {
            ins = await context.supabase
              .from("theli_stock_items")
              .insert({ ...child, batch_id: null, owner_id: context.userId });
          }
          if (!ins.error) {
            items.push(child);
            existingKeys.add(key);
            childEnsured = true;
          }
        }
        // Only detach the remainder once its own active theli exists, so a
        // failed split can never lose vouchers. Otherwise leave it for retry.
        if (!childEnsured) continue;

        const upd = await context.supabase
          .from("theli_stock_items")
          .update({
            remaining_vouchers_count: 0,
            remaining_range_from: "",
            remaining_range_to: "",
            is_remaining_open: false,
            updated_at: new Date().toISOString(),
          })
          .eq("id", parent.id)
          .eq("owner_id", context.userId);
        if (!upd.error) {
          parent.remaining_vouchers_count = 0;
          parent.remaining_range_from = "";
          parent.remaining_range_to = "";
          parent.is_remaining_open = false;
        }
      }
    } catch {
      // Self-heal is best-effort; never block loading the theli data.
    }

    try {
      const res = await context.supabase
        .from("theli_logs")
        .select("*")
        .eq("owner_id", context.userId)
        .order("log_date", { ascending: false })
        .order("created_at", { ascending: false });
      if (!res.error && res.data) logs.push(...(res.data as unknown as TheliLog[]));
    } catch {
      // Table may not be migrated yet
    }

    try {
      const empRes = await context.supabase
        .from("employee_master")
        .select("*")
        .eq("owner_id", context.userId)
        .order("created_at", { ascending: true });
      if (!empRes.error && empRes.data) employees.push(...(empRes.data as unknown as Employee[]));
    } catch {
      // Table may not be migrated yet
    }

    try {
      let memRes = await context.supabase
        .from("members")
        .select("*")
        .eq("owner_id", context.userId)
        .order("created_at", { ascending: true });
      if (memRes.error || !memRes.data || memRes.data.length === 0) {
        memRes = await context.supabase
          .from("club_members")
          .select("*")
          .eq("owner_id", context.userId)
          .order("created_at", { ascending: true });
      }
      if (!memRes.error && memRes.data) members.push(...(memRes.data as unknown as Member[]));
    } catch {
      // Table may not be migrated yet
    }

    return { batches, items, logs, employees, members };
  });

export const saveTheliStockBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      id: z.string().optional(),
      municipality: z.string().trim().optional().default(""),
      ward: z.string().trim().optional().default(""),
      fiscal_year: z.string().trim().optional().default(""),
      start_from: z.string().trim().min(1, "Start serial is required"),
      end_to: z.string().trim().min(1, "End serial is required"),
      vouchers_per_theli: z.number().min(1).optional().default(50),
      remarks: z.string().trim().optional().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    const counts = calculateTheliStockCounts(data.start_from, data.end_to, data.vouchers_per_theli);
    if (counts.totalVouchers <= 0) {
      throw new Error("अमान्य सिरियल दायरा — अन्तिम नम्बर सुरुको भन्दा ठूलो हुनुपर्छ।");
    }

    const batchId =
      data.id && !data.id.startsWith("local-")
        ? data.id
        : `tsb-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;

    const batchPayload = {
      id: batchId,
      owner_id: context.userId,
      municipality: data.municipality,
      ward: data.ward,
      fiscal_year: data.fiscal_year,
      start_from: data.start_from,
      end_to: data.end_to,
      vouchers_per_theli: data.vouchers_per_theli,
      total_vouchers: counts.totalVouchers,
      total_theli: counts.totalTheli,
      remarks: data.remarks ?? "",
      updated_at: new Date().toISOString(),
    };

    let savedBatch: TheliStockBatch = {
      ...batchPayload,
      created_at: new Date().toISOString(),
    };

    try {
      const res = await context.supabase
        .from("theli_stock_batches")
        .upsert(batchPayload)
        .select("*")
        .single();
      if (!res.error && res.data) {
        savedBatch = res.data as TheliStockBatch;
      } else if (res.error) {
        console.warn("theli_stock_batches upsert notice:", res.error.message);
      }
    } catch (e: any) {
      console.warn("theli_stock_batches exception:", e);
    }

    // Generate individual theli items
    const generatedItems = generateTheliRanges({
      id: batchId,
      municipality: data.municipality,
      ward: data.ward,
      fiscal_year: data.fiscal_year,
      start_from: data.start_from,
      end_to: data.end_to,
      vouchers_per_theli: data.vouchers_per_theli,
    });

    const itemsToSave = generatedItems.map((item) => ({
      ...item,
      owner_id: context.userId,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }));

    try {
      const itemRes = await context.supabase.from("theli_stock_items").upsert(itemsToSave);
      if (itemRes.error) {
        console.warn("theli_stock_items upsert notice:", itemRes.error.message);
        // Retry without batch_id in case foreign key failed
        const itemsWithoutBatchFk = itemsToSave.map((it) => ({ ...it, batch_id: null }));
        const retryRes = await context.supabase.from("theli_stock_items").upsert(itemsWithoutBatchFk);
        if (retryRes.error) {
          console.warn("theli_stock_items retry without batch_id also failed:", retryRes.error.message);
        }
      }
    } catch (e: any) {
      console.warn("theli_stock_items exception:", e);
    }

    return { batch: savedBatch, items: generatedItems };
  });

export const deleteTheliStockItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    try {
      await context.supabase
        .from("theli_stock_items")
        .delete()
        .eq("id", data.id)
        .eq("owner_id", context.userId);
    } catch {}
    return true;
  });

export const issueTheliStockItem = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      item_id: z.string().trim().min(1),
      employee_id: z.string().trim().min(1, "कर्मचारी छान्नुहोस्"),
      employee_name: z.string().trim().min(1),
      supervisor_name: z.string().trim().optional().default(""),
      issued_date: z.string().trim().min(1, "जारी मिति आवश्यक छ"),
    }),
  )
  .handler(async ({ data, context }) => {
    const updatePayload = {
      status: "issued" as const,
      is_remaining_open: false,
      issued_to_id: data.employee_id,
      issued_to_name: data.employee_name,
      supervisor_name: data.supervisor_name ?? "",
      issued_date: data.issued_date,
      updated_at: new Date().toISOString(),
    };

    try {
      await context.supabase
        .from("theli_stock_items")
        .update(updatePayload)
        .eq("id", data.item_id)
        .eq("owner_id", context.userId);
    } catch {
      // Table may not be migrated yet
    }

    return { success: true, item_id: data.item_id, ...updatePayload };
  });

// Issue MULTIPLE theli ranges to one employee in a single action
export const issueMultipleTheliStockItems = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      item_ids: z.array(z.string().trim().min(1)).min(1, "कम्तिमा एक थेली दायरा छान्नुहोस्"),
      employee_id: z.string().trim().min(1, "कर्मचारी छान्नुहोस्"),
      employee_name: z.string().trim().min(1),
      supervisor_name: z.string().trim().optional().default(""),
      issued_date: z.string().trim().min(1, "जारी मिति आवश्यक छ"),
    }),
  )
  .handler(async ({ data, context }) => {
    const updatePayload = {
      status: "issued" as const,
      is_remaining_open: false,
      issued_to_id: data.employee_id,
      issued_to_name: data.employee_name,
      supervisor_name: data.supervisor_name ?? "",
      issued_date: data.issued_date,
      updated_at: new Date().toISOString(),
    };

    try {
      await context.supabase
        .from("theli_stock_items")
        .update(updatePayload)
        .in("id", data.item_ids)
        .eq("owner_id", context.userId);
    } catch {
      // Table may not be migrated yet — each item falls back gracefully
    }

    return { success: true, item_ids: data.item_ids, ...updatePayload };
  });

export const reportTheliStockClosing = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      item_id: z.string().trim().min(1),
      last_voucher_booked: z.string().trim().min(1, "अन्तिम काटिएको रसिद नं. भर्नुहोस्"),
      amount_booked: z.number().min(0).default(0),
      amount_obtained: z.number().min(0).default(0),
      carried_balance: z.number().default(0),
      cancelled_count: z.number().min(0).default(0),
      action_on_remaining: z.enum(["return", "keep_issued"]).default("return"),
      log_date: z.string().trim().min(1),
      remarks: z.string().trim().optional().default(""),
      fallback_item: z.any().optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    // 1. Fetch current item
    let currentItem: TheliStockItem | null = null;
    try {
      const res = await context.supabase
        .from("theli_stock_items")
        .select("*")
        .eq("id", data.item_id)
        .eq("owner_id", context.userId)
        .maybeSingle();
      if (!res.error && res.data) currentItem = res.data as TheliStockItem;
    } catch {}

    if (!currentItem && data.fallback_item) {
      currentItem = data.fallback_item as TheliStockItem;
    }

    if (!currentItem) {
      throw new Error(`Theli stock item ${data.item_id} not found.`);
    }

    const calc = calculateTheliBooking(
      currentItem,
      data.last_voucher_booked,
      data.amount_booked,
      data.amount_obtained,
      data.carried_balance,
      data.cancelled_count,
    );

    const now = new Date().toISOString();

    if (calc.isFullyExhausted || !calc.remainingRange) {
      // All vouchers booked
      const updatePayload = {
        status: "completed" as const,
        is_remaining_open: false,
        last_voucher_booked: data.last_voucher_booked,
        booked_vouchers_count: calc.bookedCount,
        cancelled_count: calc.cancelledCount ?? 0,
        remaining_vouchers_count: 0,
        remaining_range_from: "",
        remaining_range_to: "",
        amount_booked: calc.amountBooked,
        amount_obtained: calc.amountObtained,
        balance: calc.newBalance,
        updated_at: now,
      };

      try {
        const updRes = await context.supabase
          .from("theli_stock_items")
          .update(updatePayload)
          .eq("id", data.item_id)
          .eq("owner_id", context.userId);
        if (updRes.error) {
          await context.supabase.from("theli_stock_items").upsert({
            ...currentItem,
            ...updatePayload,
            id: data.item_id,
            owner_id: context.userId,
            batch_id: null,
          });
        }
      } catch {}
    } else {
      // Partial range remains
      if (data.action_on_remaining === "return") {
        // Return remaining part to stock:
        // Update current item to completed for the booked portion
        const completedUpdate = {
          status: "completed" as const,
          is_remaining_open: false,
          last_voucher_booked: data.last_voucher_booked,
          booked_vouchers_count: calc.bookedCount,
          cancelled_count: calc.cancelledCount ?? 0,
          remaining_vouchers_count: 0,
          amount_booked: calc.amountBooked,
          amount_obtained: calc.amountObtained,
          balance: calc.newBalance,
          updated_at: now,
        };

        try {
          const updRes = await context.supabase
            .from("theli_stock_items")
            .update(completedUpdate)
            .eq("id", data.item_id)
            .eq("owner_id", context.userId);
          if (updRes.error) {
            await context.supabase.from("theli_stock_items").upsert({
              ...currentItem,
              ...completedUpdate,
              id: data.item_id,
              owner_id: context.userId,
              batch_id: null,
            });
          }
        } catch {}

        // Create new remaining theli stock item ready to be issued FIRST
        const remainingId = `th-rem-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`;
        const remainingItemPayload = {
          id: remainingId,
          owner_id: context.userId,
          batch_id: currentItem.batch_id,
          municipality: currentItem.municipality,
          ward: currentItem.ward,
          fiscal_year: currentItem.fiscal_year,
          theli_no: currentItem.theli_no,
          range_from: calc.remainingRange.from,
          range_to: calc.remainingRange.to,
          total_vouchers: calc.remainingRange.count,
          status: "returned_remaining" as const,
          is_remaining_open: true, // Will rank at the very top of available list!
          booked_vouchers_count: 0,
          remaining_vouchers_count: calc.remainingRange.count,
          amount_booked: 0,
          amount_obtained: 0,
          balance: 0,
          created_at: now,
          updated_at: now,
        };

        try {
          const remRes = await context.supabase.from("theli_stock_items").insert(remainingItemPayload);
          if (remRes.error) {
            console.warn("theli_stock_items insert notice, retrying with batch_id null:", remRes.error.message);
            await context.supabase.from("theli_stock_items").insert({
              ...remainingItemPayload,
              batch_id: null,
            });
          }
        } catch (e: any) {
          console.warn("theli_stock_items exception:", e?.message);
        }
      } else {
        // Keep issued to employee
        const keepUpdate = {
          status: "partially_booked" as const,
          is_remaining_open: false,
          last_voucher_booked: data.last_voucher_booked,
          booked_vouchers_count: calc.bookedCount,
          cancelled_count: calc.cancelledCount ?? 0,
          remaining_vouchers_count: calc.remainingCount,
          remaining_range_from: calc.remainingRange.from,
          remaining_range_to: calc.remainingRange.to,
          amount_booked: (Number(currentItem.amount_booked) || 0) + calc.amountBooked,
          amount_obtained: (Number(currentItem.amount_obtained) || 0) + calc.amountObtained,
          balance: calc.newBalance,
          updated_at: now,
        };

        try {
          const updRes = await context.supabase
            .from("theli_stock_items")
            .update(keepUpdate)
            .eq("id", data.item_id)
            .eq("owner_id", context.userId);
          if (updRes.error) {
            await context.supabase.from("theli_stock_items").upsert({
              ...currentItem,
              ...keepUpdate,
              id: data.item_id,
              owner_id: context.userId,
              batch_id: null,
            });
          }
        } catch {}
      }
    }

    // Also record in theli_logs for the daily collection record
    try {
      const logPayload = {
        id: `th-${Date.now().toString(36)}-${Math.random().toString(36).substring(2, 6)}`,
        owner_id: context.userId,
        fiscal_year: currentItem.fiscal_year || "",
        log_date: data.log_date,
        ward: currentItem.ward,
        employee_id: currentItem.issued_to_id || "",
        employee_name: currentItem.issued_to_name || "",
        supervisor_type: "employee" as const,
        supervisor_id: "",
        supervisor_name: currentItem.supervisor_name || "",
        opening_balance: data.carried_balance,
        out_entries: [
          {
            from: currentItem.range_from,
            to: currentItem.range_to,
            count: currentItem.total_vouchers,
          },
        ],
        in_entries: [] as { from: string; to: string; count: number }[],
        closing_serial: data.last_voucher_booked,
        settled: false,
        amount: calc.amountBooked,
        cleared_amount: calc.amountObtained,
        remarks: data.remarks || `थेली रिपोर्ट: ${data.last_voucher_booked} सम्म काटियो`,
        cancelled_count: calc.cancelledCount ?? 0,
        net_valid_count: calc.netValidCount ?? calc.bookedCount,
        updated_at: now,
      };
      const logRes = await context.supabase.from("theli_logs").insert(logPayload);
      if (logRes.error) {
        console.warn("theli_logs auto-insert error:", logRes.error.message);
      }
    } catch (e: any) {
      console.warn("theli_logs auto-insert exception:", e?.message);
    }

    return {
      success: true,
      calc,
    };
  });

export const deleteTheliStockBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string() }))
  .handler(async ({ data, context }) => {
    try {
      await context.supabase
        .from("theli_stock_items")
        .delete()
        .eq("batch_id", data.id)
        .eq("owner_id", context.userId);

      await context.supabase
        .from("theli_stock_batches")
        .delete()
        .eq("id", data.id)
        .eq("owner_id", context.userId);
    } catch {}
    return true;
  });

// Clear all theli data (theli stock batches, stock items, and daily theli ledger logs)
export const clearAllTheliData = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    assertAdminRole(context.userId);
    try {
      await context.supabase.from("theli_stock_items").delete().eq("owner_id", context.userId);

      await context.supabase.from("theli_stock_batches").delete().eq("owner_id", context.userId);

      await context.supabase.from("theli_logs").delete().eq("owner_id", context.userId);

      return { success: true };
    } catch (e: any) {
      return { success: false, error: e?.message };
    }
  });

// ═══════════════════════════════════════════════════════════
// EMPLOYEE PAGE PERMISSIONS (Access Control)
// ═══════════════════════════════════════════════════════════

export const getEmployeePermissions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    try {
      const res = await context.supabase
        .from("employee_permissions")
        .select("*")
        .eq("owner_id", context.userId);
      if (res.error) throw new Error(res.error.message);
      return res.data ?? [];
    } catch {
      return [];
    }
  });

export const saveEmployeePermissionBatch = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      employee_id: z.string().trim().min(1, "कर्मचारी छान्नुहोस्"),
      employee_name: z.string().trim().optional().default(""),
      permissions: z.array(
        z.object({
          page_path: z.string().trim().min(1),
          access_level: z.enum(["no_access", "read_only", "full_access"]),
        }),
      ),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdminRole(context.userId);
    const rows = data.permissions.map((p) => ({
      id: `perm-${data.employee_id}-${p.page_path.replace(/[^a-zA-Z0-9]/g, "_")}`,
      owner_id: context.userId,
      employee_id: data.employee_id,
      employee_name: data.employee_name || "",
      page_path: p.page_path,
      access_level: p.access_level,
      updated_at: new Date().toISOString(),
    }));

    try {
      const res = await context.supabase
        .from("employee_permissions")
        .upsert(rows, { onConflict: "owner_id,employee_id,page_path" })
        .select("*");
      if (res.error) {
        return { success: false, saved: rows, error: res.error.message };
      }
      return { success: true, saved: res.data };
    } catch (e: any) {
      return { success: false, saved: rows, error: e?.message };
    }
  });

// ═══════════════════════════════════════════════════════════
// EMPLOYEE CREDENTIALS VAULT (ID & Password Storage)
// ═══════════════════════════════════════════════════════════

export const getEmployeeCredentialsList = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    assertAdminRole(context.userId);
    // Errors propagate to the caller so the Settings UI can show exactly why
    // the vault is unavailable (e.g. table not migrated yet). Never silently
    // pretend an empty list means "no credentials saved".
    const res = await context.supabase
      .from("employee_credentials")
      .select(
        "id, employee_id, owner_id, employee_name, login_id, login_password, login_pin, is_active, notes, created_at, updated_at",
      )
      .eq("owner_id", context.userId);
    if (res.error) {
      throw new Error(
        `Credentials vault रिड्डमा छैन (table missing?) — SQL migration चलाउनुहोस्: ${res.error.message}`,
      );
    }
    // Never return raw passwords or PINs to the browser.
    return (res.data ?? []).map((row) => ({
      ...row,
      login_password: "",
      login_pin: "",
      has_password: Boolean(row.login_password),
      has_pin: Boolean(row.login_pin),
    }));
  });

export const saveEmployeeCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      employee_id: z.string().trim().min(1, "कर्मचारी छान्नुहोस्"),
      employee_name: z.string().trim().optional().default(""),
      login_id: z.string().trim().min(1, "लगइन आईडी आवश्यक छ"),
      login_password: z.string().trim().optional().default(""),
      login_pin: z
        .string()
        .trim()
        .refine((v) => v === "" || /^\d{4}$/.test(v), "PIN चार अंकको हुनुपर्छ (4 digits)")
        .optional()
        .default(""),
      is_active: z.boolean().optional().default(true),
      notes: z.string().optional().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdminRole(context.userId);
    try {
      const existingRes = await context.supabase
        .from("employee_credentials")
        .select("login_password, login_pin")
        .eq("owner_id", context.userId)
        .eq("employee_id", data.employee_id)
        .maybeSingle();
      const existing = existingRes.data as {
        login_password?: string | null;
        login_pin?: string | null;
      } | null;

      const nextPasswordPlain = data.login_password.trim();
      const nextPinPlain = data.login_pin.trim();

      const storedPassword = nextPasswordPlain
        ? hashSecret(nextPasswordPlain)
        : existing?.login_password || "";
      const storedPin = nextPinPlain
        ? hashSecret(nextPinPlain)
        : existing?.login_pin || "";

      if (!storedPassword) {
        return { success: false, error: "पासवर्ड आवश्यक छ।" };
      }
      if (!storedPin) {
        return { success: false, error: "PIN चार अंकको हुनुपर्छ (4 digits)।" };
      }

      const payload = {
        employee_id: data.employee_id,
        owner_id: context.userId,
        employee_name: data.employee_name || "",
        login_id: data.login_id,
        login_password: storedPassword,
        login_pin: storedPin,
        is_active: data.is_active,
        notes: data.notes || "",
        updated_at: new Date().toISOString(),
      };

      const res = await context.supabase
        .from("employee_credentials")
        .upsert(payload, { onConflict: "employee_id" })
        .select("id, employee_id, owner_id, employee_name, login_id, is_active, notes, created_at, updated_at")
        .single();
      if (res.error) {
        return { success: false, error: res.error.message };
      }
      return {
        success: true,
        credential: {
          ...res.data,
          login_password: "",
          login_pin: "",
          has_password: true,
          has_pin: true,
        },
      };
    } catch (e: any) {
      return { success: false, error: e?.message };
    }
  });

export const deleteEmployeeCredentials = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      employee_id: z.string().trim().min(1),
    }),
  )
  .handler(async ({ data, context }) => {
    assertAdminRole(context.userId);
    try {
      const res = await context.supabase
        .from("employee_credentials")
        .delete()
        .eq("employee_id", data.employee_id)
        .eq("owner_id", context.userId);
      if (res.error) return { success: false, error: res.error.message };
      return { success: true };
    } catch (e: any) {
      return { success: false, error: e?.message };
    }
  });

// PIN unlock: verify an employee's login PIN server-side so the client never
// receives PINs to compare. Returns only identity info + signed roleToken on success.
export const verifyEmployeePin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      employee_id: z.string().trim().min(1, "कर्मचारी छान्नुहोस्"),
      pin: z.string().trim().regex(/^\d+$/, "PIN अंक मात्र हुनुपर्छ"),
    }),
  )
  .handler(async ({ data, context }) => {
    const rateKey = `emp_pin:${context.userId}:${data.employee_id}`;
    const limit = checkRateLimit(rateKey, 5, 5 * 60 * 1000);
    if (!limit.allowed) {
      return {
        ok: false,
        code: "rate_limited" as const,
        error: `धेरै पटक गलत PIN प्रविष्ट गरियो। कृपया ${limit.retryAfterSec} सेकेन्ड पछि पुनः प्रयास गर्नुहोस्।`,
      };
    }
    try {
      const res = await context.supabase
        .from("employee_credentials")
        .select("employee_id, employee_name, login_pin, is_active")
        .eq("owner_id", context.userId)
        .eq("employee_id", data.employee_id)
        .maybeSingle();
      if (res.error) throw new Error(res.error.message);
      const cred = res.data as {
        employee_id: string;
        employee_name: string;
        login_pin: string;
        is_active: boolean;
      } | null;
      if (!cred || !cred.is_active) {
        return { ok: false, code: "not_found" as const };
      }
      if (!cred.login_pin || (!cred.login_pin.startsWith("scrypt$") && !/^\d{4}$/.test(cred.login_pin))) {
        return { ok: false, code: "pin_not_set" as const };
      }
      const verified = verifySecret(data.pin, cred.login_pin);
      if (!verified.matched) {
        return { ok: false, code: "wrong_pin" as const };
      }
      clearRateLimit(rateKey);
      if (verified.needsUpgrade) {
        await context.supabase
          .from("employee_credentials")
          .update({ login_pin: hashSecret(data.pin), updated_at: new Date().toISOString() })
          .eq("owner_id", context.userId)
          .eq("employee_id", cred.employee_id);
      }
      return {
        ok: true,
        code: "ok" as const,
        employee_id: cred.employee_id,
        employee_name: cred.employee_name,
        roleToken: signRoleToken(context.userId, "employee", cred.employee_id),
      };
    } catch (e: any) {
      return { ok: false, code: "error" as const, error: e?.message };
    }
  });

// Admin PIN unlock: verify owner's Admin PIN server-side against app_configuration.
export const verifyAdminPin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      pin: z
        .string()
        .trim()
        .regex(/^\d{4}$/, "Admin PIN चार अंकको हुनुपर्छ"),
    }),
  )
  .handler(async ({ data, context }) => {
    const rateKey = `admin_pin:${context.userId}`;
    const limit = checkRateLimit(rateKey, 5, 5 * 60 * 1000);
    if (!limit.allowed) {
      return {
        ok: false,
        code: "rate_limited" as const,
        error: `धेरै पटक गलत Admin PIN प्रविष्ट गरियो। कृपया ${limit.retryAfterSec} सेकेन्ड पछि पुनः प्रयास गर्नुहोस्।`,
      };
    }
    try {
      const res = await context.supabase
        .from("app_configuration")
        .select("admin_pin")
        .eq("owner_id", context.userId)
        .maybeSingle();
      if (res.error) throw new Error(res.error.message);
      const conf = res.data as { admin_pin?: string | null } | null;
      const configuredPin = (conf?.admin_pin || "").trim();

      if (!configuredPin) {
        // No admin PIN in DB yet: fall back to the PIN captured during signup
        // (stored in the user's auth metadata), and persist its hash on first match.
        const metaPin = String((context.claims as any)?.user_metadata?.admin_pin || "").trim();
        if (metaPin) {
          const metaVerified = verifySecret(data.pin, metaPin);
          if (metaVerified.matched) {
            clearRateLimit(rateKey);
            await context.supabase.from("app_configuration").upsert(
              {
                owner_id: context.userId,
                admin_pin: hashSecret(data.pin),
                updated_at: new Date().toISOString(),
              },
              { onConflict: "owner_id" },
            );
            return {
              ok: true,
              code: "ok" as const,
              roleToken: signRoleToken(context.userId, "admin", null),
            };
          }
          return { ok: false, code: "wrong_pin" as const };
        }
        return { ok: false, code: "pin_not_set" as const };
      }

      const verified = verifySecret(data.pin, configuredPin);
      if (!verified.matched) {
        return { ok: false, code: "wrong_pin" as const };
      }

      clearRateLimit(rateKey);
      if (verified.needsUpgrade) {
        await context.supabase
          .from("app_configuration")
          .update({ admin_pin: hashSecret(data.pin), updated_at: new Date().toISOString() })
          .eq("owner_id", context.userId);
      }

      return {
        ok: true,
        code: "ok" as const,
        roleToken: signRoleToken(context.userId, "admin", null),
      };
    } catch (e: any) {
      return { ok: false, code: "error" as const, error: e?.message };
    }
  });

// Save Admin PIN upon initial signup or update from Settings
export const saveAdminPin = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      admin_pin: z
        .string()
        .trim()
        .regex(/^\d{4}$/, "Admin PIN चार अंकको हुनुपर्छ"),
    }),
  )
  .handler(async ({ data, context }) => {
    try {
      const existingConf = await context.supabase
        .from("app_configuration")
        .select("admin_pin")
        .eq("owner_id", context.userId)
        .maybeSingle();
      const alreadyHasPin = Boolean((existingConf.data as { admin_pin?: string | null } | null)?.admin_pin);
      if (alreadyHasPin) {
        assertAdminRole(context.userId);
      }
      const hashedPin = hashSecret(data.admin_pin);
      const payload = {
        owner_id: context.userId,
        admin_pin: hashedPin,
        updated_at: new Date().toISOString(),
      };
      // Upsert into app_configuration for this user
      const res = await context.supabase
        .from("app_configuration")
        .upsert(payload, { onConflict: "owner_id" })
        .select("admin_pin")
        .maybeSingle();
      if (res.error) {
        // Fallback: try update if upsert failed due to missing constraint
        const upd = await context.supabase
          .from("app_configuration")
          .update({ admin_pin: hashedPin, updated_at: new Date().toISOString() })
          .eq("owner_id", context.userId)
          .select("admin_pin");
        if (upd.error) {
          // Last resort: insert a fresh configuration row for this owner
          const ins = await context.supabase
            .from("app_configuration")
            .insert(payload)
            .select("admin_pin");
          if (ins.error) return { ok: false, error: ins.error.message };
          return { ok: true };
        }
      }
      return { ok: true };
    } catch (e: any) {
      return { ok: false, error: e?.message };
    }
  });

export interface AttendanceLog {
  id: string;
  owner_id?: string;
  date_bs: string;
  person_type: "employee" | "member";
  person_id: string;
  person_name: string;
  designation: string;
  action: "in" | "out";
  place: string;
  remarks: string;
  scanned_at: string;
  recorded_by?: string;
  out_type?: "field" | "real_out" | "";
  field_visit_done?: boolean;
  field_done_at?: string | null;
  field_role?: "driver" | "collector" | "";
  vehicle_number?: string;
  distance_km?: number | null;
  tole_visited?: string;
  last_theli_no?: string;
  scan_source?: string;
}

export interface VisitorLog {
  id: string;
  owner_id?: string;
  date_bs: string;
  visitor_name: string;
  purpose: string;
  num_people: number;
  has_vehicle: boolean;
  vehicle_type: string;
  vehicle_number: string;
  place?: string;
  visited_at: string;
  out_at?: string | null;
  recorded_by?: string;
}

export const getAttendanceLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z
      .object({
        date_bs: z.string().trim().max(20).optional(),
        person_id: z.string().trim().max(100).optional(),
      })
      .optional(),
  )
  .handler(async ({ data, context }) => {
    let q = context.supabase
      .from("attendance_logs")
      .select("*")
      .eq("owner_id", context.userId)
      .order("scanned_at", { ascending: false })
      .limit(500);

    if (data?.date_bs) {
      q = q.eq("date_bs", data.date_bs);
    }
    if (data?.person_id) {
      q = q.eq("person_id", data.person_id);
    }

    const res = await q;
    if (res.error) {
      if (isMissingTable(res.error)) return [] as AttendanceLog[];
      throw new Error(res.error.message || "Could not load attendance logs.");
    }
    return (res.data ?? []) as AttendanceLog[];
  });

export const recordAttendanceScan = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      date_bs: z.string().trim().min(1).max(20),
      person_type: z.enum(["employee", "member"]),
      person_id: z.string().trim().min(1).max(100),
      person_name: z.string().trim().min(1).max(120),
      designation: z.string().trim().max(100).optional().default(""),
      place: z.string().trim().min(1).max(80),
      remarks: z.string().trim().max(250).optional().default(""),
      recorded_by: z.string().trim().max(100).optional().default(""),
      action: z.enum(["in", "out"]).optional(),
      out_type: z.enum(["field", "real_out", ""]).optional().default(""),
      scan_source: z.string().trim().max(40).optional().default("kiosk"),
    }),
  )
  .handler(async ({ data, context }) => {
    // Check latest scan for this person on this BS date to automatically toggle IN <-> OUT
    const latestRes = await context.supabase
      .from("attendance_logs")
      .select("id, action, scanned_at")
      .eq("owner_id", context.userId)
      .eq("date_bs", data.date_bs)
      .eq("person_id", data.person_id)
      .order("scanned_at", { ascending: false })
      .limit(1);

    if (latestRes.error) {
      throw new Error(latestRes.error.message || "Could not check previous attendance scan.");
    }

    const lastAction = (latestRes.data?.[0] as { action?: string } | undefined)?.action;
    const nextAction: "in" | "out" = data.action ?? (lastAction === "in" ? "out" : "in");
    const nowIso = new Date().toISOString();

    const basePayload = {
      owner_id: context.userId,
      date_bs: data.date_bs,
      person_type: data.person_type,
      person_id: data.person_id,
      person_name: data.person_name,
      designation: data.designation || "",
      action: nextAction,
      place: data.place,
      remarks: data.remarks || "",
      scanned_at: nowIso,
      recorded_by: data.recorded_by || "",
    };

    const extendedPayload = {
      ...basePayload,
      out_type: nextAction === "out" ? data.out_type || "real_out" : "",
      field_visit_done: false,
      scan_source: data.scan_source || "kiosk",
    };

    let insRes = await context.supabase
      .from("attendance_logs")
      .insert(extendedPayload)
      .select("*")
      .single();

    // Graceful fallback if 0051 migration hasn't been applied yet and no field out_type is needed
    if (
      insRes.error &&
      /column|schema cache/i.test(insRes.error.message || "") &&
      data.out_type !== "field"
    ) {
      insRes = await context.supabase
        .from("attendance_logs")
        .insert(basePayload)
        .select("*")
        .single();
    }

    if (insRes.error) {
      throw new Error(insRes.error.message || "Could not record attendance scan.");
    }

    return insRes.data as AttendanceLog;
  });

export const completeFieldVisit = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      log_id: z.string().trim().min(1),
      field_role: z.enum(["driver", "collector"]),
      vehicle_number: z.string().trim().max(60).optional().default(""),
      distance_km: z.number().nonnegative().optional(),
      tole_visited: z.string().trim().max(120).optional().default(""),
      last_theli_no: z.string().trim().max(60).optional().default(""),
      remarks: z.string().trim().max(250).optional().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    if (data.field_role === "driver") {
      if (!data.vehicle_number.trim()) {
        throw new Error("सवारी नं. (Vehicle Number) अनिवार्य छ।");
      }
      if (data.distance_km === undefined || Number.isNaN(data.distance_km)) {
        throw new Error("दूरी (Distance in km) अनिवार्य छ।");
      }
    } else {
      if (!data.tole_visited.trim()) {
        throw new Error("टोल भ्रमण (Tole Visit) अनिवार्य छ।");
      }
      if (!data.last_theli_no.trim()) {
        throw new Error("अन्तिम थेली नं. (Last Theli Number) अनिवार्य छ।");
      }
    }

    const nowIso = new Date().toISOString();
    const updatePayload: Record<string, unknown> = {
      field_visit_done: true,
      field_done_at: nowIso,
      field_role: data.field_role,
      vehicle_number: data.field_role === "driver" ? data.vehicle_number.trim() : "",
      distance_km: data.field_role === "driver" ? data.distance_km ?? 0 : null,
      tole_visited: data.field_role === "collector" ? data.tole_visited.trim() : "",
      last_theli_no: data.field_role === "collector" ? data.last_theli_no.trim() : "",
    };
    if (data.remarks.trim()) {
      updatePayload.remarks = data.remarks.trim();
    }

    const updRes = await context.supabase
      .from("attendance_logs")
      .update(updatePayload)
      .eq("id", data.log_id)
      .eq("owner_id", context.userId)
      .select("*")
      .single();

    if (updRes.error) {
      throw new Error(updRes.error.message || "Could not complete field visit.");
    }
    return updRes.data as AttendanceLog;
  });

export const deleteAttendanceLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().trim().min(1) }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("attendance_logs")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) {
      throw new Error(res.error.message || "Could not delete attendance log.");
    }
    return { ok: true };
  });

export const getVisitorLogs = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z
      .object({
        date_bs: z.string().trim().max(20).optional(),
      })
      .optional(),
  )
  .handler(async ({ data, context }) => {
    let q = context.supabase
      .from("visitor_logs")
      .select("*")
      .eq("owner_id", context.userId)
      .order("visited_at", { ascending: false })
      .limit(500);

    if (data?.date_bs) {
      q = q.eq("date_bs", data.date_bs);
    }

    const res = await q;
    if (res.error) {
      if (isMissingTable(res.error)) return [] as VisitorLog[];
      throw new Error(res.error.message || "Could not load visitor logs.");
    }
    return (res.data ?? []) as VisitorLog[];
  });

export const recordVisitorEntry = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      date_bs: z.string().trim().min(1).max(20),
      visitor_name: z.string().trim().min(1).max(120),
      purpose: z.string().trim().min(1).max(250),
      num_people: z.number().int().min(1).max(500).default(1),
      has_vehicle: z.boolean().default(false),
      vehicle_type: z.string().trim().max(60).optional().default(""),
      vehicle_number: z.string().trim().max(60).optional().default(""),
      place: z.string().trim().min(1).max(80).optional().default("Office"),
      recorded_by: z.string().trim().max(100).optional().default(""),
    }),
  )
  .handler(async ({ data, context }) => {
    if (data.has_vehicle) {
      if (!data.vehicle_type.trim()) {
        throw new Error("सवारीको प्रकार (Vehicle Type) अनिवार्य छ।");
      }
      if (!data.vehicle_number.trim()) {
        throw new Error("सवारी नं. (Vehicle Number) अनिवार्य छ।");
      }
    }

    const nowIso = new Date().toISOString();
    const baseRow = {
      owner_id: context.userId,
      date_bs: data.date_bs,
      visitor_name: data.visitor_name.trim(),
      purpose: data.purpose.trim(),
      num_people: data.num_people,
      has_vehicle: data.has_vehicle,
      vehicle_type: data.has_vehicle ? data.vehicle_type.trim() : "",
      vehicle_number: data.has_vehicle ? data.vehicle_number.trim() : "",
      visited_at: nowIso,
      recorded_by: data.recorded_by || "",
    };

    let res = await context.supabase
      .from("visitor_logs")
      .insert({ ...baseRow, place: data.place || "Office" })
      .select("*")
      .single();

    if (res.error && /column|schema cache/i.test(res.error.message || "")) {
      res = await context.supabase.from("visitor_logs").insert(baseRow).select("*").single();
    }

    if (res.error) {
      throw new Error(res.error.message || "Could not record visitor entry.");
    }
    return res.data as VisitorLog;
  });

export const recordPublicVisitorEntry = createServerFn({ method: "POST" })
  .inputValidator(
    z.object({
      owner_id: z.string().uuid("अमान्य संस्था QR कोड (Invalid Gate QR)."),
      date_bs: z.string().trim().min(1).max(20),
      visitor_name: z.string().trim().min(1, "नाम अनिवार्य छ।").max(120),
      purpose: z.string().trim().min(1, "उद्देश्य अनिवार्य छ।").max(250),
      num_people: z.number().int().min(1).max(500).default(1),
      has_vehicle: z.boolean().default(false),
      vehicle_type: z.string().trim().max(60).optional().default(""),
      vehicle_number: z.string().trim().max(60).optional().default(""),
      place: z.string().trim().min(1).max(80).optional().default("Office"),
    }),
  )
  .handler(async ({ data }) => {
    const ipHint = getClientIpHint();
    const limit = checkRateLimit(`pub_visitor:${data.owner_id}:${ipHint}`, 20, 60 * 1000);
    if (!limit.allowed) {
      throw new Error("धेरै अनुरोध पठाइयो। कृपया एक मिनेट पछि पुनः प्रयास गर्नुहोस्।");
    }
    if (data.has_vehicle) {
      if (!data.vehicle_type.trim()) {
        throw new Error("सवारीको प्रकार (Vehicle Type) अनिवार्य छ।");
      }
      if (!data.vehicle_number.trim()) {
        throw new Error("सवारी नं. (Vehicle Number) अनिवार्य छ।");
      }
    }

    const nowIso = new Date().toISOString();
    const baseRow = {
      owner_id: data.owner_id,
      date_bs: data.date_bs,
      visitor_name: data.visitor_name.trim(),
      purpose: data.purpose.trim(),
      num_people: data.num_people,
      has_vehicle: data.has_vehicle,
      vehicle_type: data.has_vehicle ? data.vehicle_type.trim() : "",
      vehicle_number: data.has_vehicle ? data.vehicle_number.trim() : "",
      visited_at: nowIso,
      recorded_by: "Gate QR (Visitor)",
    };
    const rowPayload = {
      ...baseRow,
      place: data.place || "Office",
    };

    const hasServiceRole = Boolean(process.env["SUPABASE_SERVICE_ROLE_KEY"]);
    if (hasServiceRole) {
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const ownerCheck = await supabaseAdmin.auth.admin.getUserById(data.owner_id);
      if (ownerCheck.error || !ownerCheck.data?.user) {
        throw new Error("अमान्य संस्था QR कोड (Invalid Gate QR)।");
      }
      let res = await supabaseAdmin.from("visitor_logs").insert(rowPayload);
      if (res.error && /column|schema cache/i.test(res.error.message || "")) {
        res = await supabaseAdmin.from("visitor_logs").insert(baseRow);
      }
      if (res.error) {
        throw new Error(res.error.message || "आगन्तुक दर्ता सुरक्षित हुन सकेन।");
      }
      return {
        visitor_name: rowPayload.visitor_name,
        date_bs: rowPayload.date_bs,
        place: rowPayload.place,
        visited_at: nowIso,
      };
    }

    const supabaseUrl = process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"];
    const supabaseKey =
      process.env["SUPABASE_PUBLISHABLE_KEY"] ||
      process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ||
      process.env["SUPABASE_ANON_KEY"];

    if (!supabaseUrl || !supabaseKey) {
      throw new Error("Supabase configuration missing on server.");
    }

    const { createClient } = await import("@supabase/supabase-js");
    const anonClient = createClient(supabaseUrl, supabaseKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    let res = await anonClient.from("visitor_logs").insert(rowPayload);
    if (res.error && /column|schema cache/i.test(res.error.message || "")) {
      res = await anonClient.from("visitor_logs").insert(baseRow);
    }
    if (res.error) {
      throw new Error(res.error.message || "आगन्तुक दर्ता सुरक्षित हुन सकेन।");
    }
    return {
      visitor_name: rowPayload.visitor_name,
      date_bs: rowPayload.date_bs,
      place: rowPayload.place,
      visited_at: nowIso,
    };
  });

export const markVisitorOut = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().trim().min(1) }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("visitor_logs")
      .update({ out_at: new Date().toISOString() })
      .eq("id", data.id)
      .eq("owner_id", context.userId)
      .select("*")
      .single();

    if (res.error) {
      throw new Error(res.error.message || "Could not mark visitor out.");
    }
    return res.data as VisitorLog;
  });

export const deleteVisitorLog = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().trim().min(1) }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("visitor_logs")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) {
      throw new Error(res.error.message || "Could not delete visitor log.");
    }
    return { ok: true };
  });

export interface TeamMessage {
  id: string;
  owner_id?: string;
  room_id: string;
  sender_id: string;
  sender_name: string;
  sender_role: "admin" | "employee";
  message_type: "text" | "location" | "call_log";
  body: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

export interface TeamGroup {
  id: string;
  owner_id?: string;
  name: string;
  member_ids: string[];
  created_by: string;
  created_at: string;
}

export const getTeamGroups = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      viewer_id: z.string().trim().min(1).max(100),
    }),
  )
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("team_groups")
      .select("*")
      .eq("owner_id", context.userId)
      .order("created_at", { ascending: false });

    if (res.error) {
      if (isMissingTable(res.error)) return [] as TeamGroup[];
      throw new Error(res.error.message || "Could not load chat groups.");
    }

    const all = (res.data ?? []) as TeamGroup[];
    return all.filter(
      (g) =>
        g.created_by === data.viewer_id ||
        (Array.isArray(g.member_ids) && g.member_ids.includes(data.viewer_id)),
    );
  });

export const createTeamGroup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      name: z.string().trim().min(1).max(80),
      member_ids: z.array(z.string().trim().min(1).max(100)).min(1),
      created_by: z.string().trim().min(1).max(100),
    }),
  )
  .handler(async ({ data, context }) => {
    const members = Array.from(new Set([...data.member_ids, data.created_by]));
    const res = await context.supabase
      .from("team_groups")
      .insert({
        owner_id: context.userId,
        name: data.name,
        member_ids: members,
        created_by: data.created_by,
      })
      .select("*")
      .single();

    if (res.error) {
      throw new Error(res.error.message || "Could not create group.");
    }
    return res.data as TeamGroup;
  });

export const deleteTeamGroup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(z.object({ id: z.string().trim().min(1) }))
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("team_groups")
      .delete()
      .eq("id", data.id)
      .eq("owner_id", context.userId);
    if (res.error) {
      throw new Error(res.error.message || "Could not delete group.");
    }
    return { ok: true };
  });

export const getTeamMessages = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      room_id: z.string().trim().min(1).max(160),
      viewer_id: z.string().trim().min(1).max(100).optional(),
      limit: z.number().int().min(1).max(200).optional().default(100),
    }),
  )
  .handler(async ({ data, context }) => {
    if (data.viewer_id) {
      if (data.room_id.startsWith("dm:")) {
        const [, p1, p2] = data.room_id.split(":");
        if (data.viewer_id !== p1 && data.viewer_id !== p2) {
          return [] as TeamMessage[];
        }
      } else if (data.room_id.startsWith("grp:")) {
        const grpId = data.room_id.slice(4);
        const grpRes = await context.supabase
          .from("team_groups")
          .select("member_ids, created_by")
          .eq("owner_id", context.userId)
          .eq("id", grpId)
          .maybeSingle();
        if (grpRes.data) {
          const g = grpRes.data as { member_ids?: string[]; created_by?: string };
          const isMember =
            g.created_by === data.viewer_id ||
            (Array.isArray(g.member_ids) && g.member_ids.includes(data.viewer_id));
          if (!isMember) return [] as TeamMessage[];
        }
      }
    }

    const res = await context.supabase
      .from("team_messages")
      .select("*")
      .eq("owner_id", context.userId)
      .eq("room_id", data.room_id)
      .order("created_at", { ascending: false })
      .limit(data.limit);

    if (res.error) {
      if (isMissingTable(res.error)) return [] as TeamMessage[];
      throw new Error(res.error.message || "Could not load team messages.");
    }

    return ((res.data ?? []) as TeamMessage[]).reverse();
  });

export const sendTeamMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator(
    z.object({
      room_id: z.string().trim().min(1).max(160),
      sender_id: z.string().trim().min(1).max(100),
      sender_name: z.string().trim().min(1).max(120),
      sender_role: z.enum(["admin", "employee"]),
      message_type: z.enum(["text", "location", "call_log"]).optional().default("text"),
      body: z.string().trim().min(1).max(2000),
      metadata: z.record(z.string(), z.unknown()).optional().default({}),
    }),
  )
  .handler(async ({ data, context }) => {
    const res = await context.supabase
      .from("team_messages")
      .insert({
        owner_id: context.userId,
        room_id: data.room_id,
        sender_id: data.sender_id,
        sender_name: data.sender_name,
        sender_role: data.sender_role,
        message_type: data.message_type,
        body: data.body,
        metadata: data.metadata ?? {},
      })
      .select("*")
      .single();

    if (res.error) {
      throw new Error(res.error.message || "Could not send message.");
    }

    return res.data as TeamMessage;
  });
