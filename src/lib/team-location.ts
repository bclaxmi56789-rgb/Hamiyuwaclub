/**
 * team-location.ts
 *
 * Shared Supabase Realtime Presence utility for broadcasting and subscribing
 * to live team member GPS positions.
 *
 * Uses the project's shared channel "team-location-tjawgszwbozvxqugdnva" so that:
 * - Drivers on their phones (e.g. logged in with freeflyplaying3214@gmail.com)
 * - Collectors in the field
 * - Admins and managers on the dashboard
 * all join the exact same Realtime presence channel and see each other's live
 * locations and actual names in real time without being blocked by differing user IDs.
 */

import { useEffect, useRef, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";

/** The shared Supabase project ID — shared by all users of this project */
const PROJECT_ID = "tjawgszwbozvxqugdnva";
export const TEAM_LOCATION_CHANNEL = `team-location-${PROJECT_ID}`;

/**
 * Always return the shared project channel.
 *
 * Do NOT scope this by the auth user id: drivers/collectors on their phones are
 * often signed in with a different login than the dashboard admin, so a
 * per-user suffix puts them on separate Realtime topics and presence never
 * syncs (the dashboard then shows "live: 0"). Everyone must join one topic.
 */
export function getTeamLocationChannel(): string {
  return TEAM_LOCATION_CHANNEL;
}

// Shared channel manager per channelName so multiple hooks on the same page
// (e.g. AppShell AutoFieldGpsBroadcaster + DashboardLiveMap + TripDriver)
// never register `.on('presence', ...)` after `.subscribe()` or tear down each other's channel.
interface SharedChannelEntry {
  channel: ReturnType<typeof supabase.channel>;
  refCount: number;
  status: TeamConnectionStatus;
  syncListeners: Set<() => void>;
  statusListeners: Set<(status: TeamConnectionStatus) => void>;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

const sharedChannels = new Map<string, SharedChannelEntry>();
const memberKeyRefCounts = new Map<string, number>();

function getOrCreateSharedChannel(channelName: string, presenceKey?: string): SharedChannelEntry {
  const existing = sharedChannels.get(channelName);
  if (existing) {
    if (existing.cleanupTimer) {
      clearTimeout(existing.cleanupTimer);
      existing.cleanupTimer = null;
    }
    existing.refCount += 1;
    return existing;
  }

  const channel = supabase.channel(
    channelName,
    presenceKey ? { config: { presence: { key: presenceKey } } } : undefined,
  );

  const entry: SharedChannelEntry = {
    channel,
    refCount: 1,
    status: channel.state === "joined" ? "live" : "connecting",
    syncListeners: new Set(),
    statusListeners: new Set(),
    cleanupTimer: null,
  };
  sharedChannels.set(channelName, entry);

  // Guard against attaching presence callbacks if the underlying Supabase channel
  // singleton is already in a joined/joining state (e.g. during fast HMR/remounts).
  if (channel.state !== "joined" && channel.state !== "joining") {
    channel
      .on("presence", { event: "sync" }, () => {
        entry.syncListeners.forEach((fn) => fn());
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") {
          entry.status = "live";
          entry.statusListeners.forEach((fn) => fn("live"));
          entry.syncListeners.forEach((fn) => fn());
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          entry.status = "offline";
          entry.statusListeners.forEach((fn) => fn("offline"));
        }
      });
  }

  return entry;
}

function releaseSharedChannel(channelName: string) {
  const entry = sharedChannels.get(channelName);
  if (!entry) return;
  entry.refCount -= 1;
  if (entry.refCount <= 0) {
    entry.refCount = 0;
    if (entry.cleanupTimer) clearTimeout(entry.cleanupTimer);
    entry.cleanupTimer = setTimeout(() => {
      const cur = sharedChannels.get(channelName);
      if (cur && cur.refCount <= 0) {
        sharedChannels.delete(channelName);
        void supabase.removeChannel(cur.channel);
      }
    }, 1500);
  }
}

export type TeamConnectionStatus = "connecting" | "live" | "offline";

export type TeamMemberRole = "collector" | "driver" | "admin" | "other";

export interface TeamMemberLocation {
  id: string; // unique member key e.g. `${userId || email}:${employeeId || role}`
  userId: string;
  email?: string;
  employeeId?: string | null;
  name: string;
  designation?: string;
  role: TeamMemberRole;
  /** Active driver trip type — "collection" | "dumping" (only while a trip session is running) */
  tripType?: string;
  tripSessionId?: string;
  lat: number;
  lng: number;
  updatedAt: number; // epoch ms
}

/** Shared emoji/colour/label per role — used by dashboard and field pages alike */
export const TEAM_ROLE_STYLE: Record<
  TeamMemberRole,
  { emoji: string; color: string; label: string }
> = {
  collector: { emoji: "🚚", color: "#2563eb", label: "संकलक" },
  driver: { emoji: "🛻", color: "#7c3aed", label: "चालक" },
  admin: { emoji: "🏢", color: "#059669", label: "प्रशासक" },
  other: { emoji: "👤", color: "#64748b", label: "अन्य" },
};

// ─────────────────────────────────────────────────────────────────────────────
// Broadcaster hook (used by Collection Map and Trip Driver)
// ─────────────────────────────────────────────────────────────────────────────

interface BroadcastOptions {
  /** The signed-in user's Supabase auth UUID */
  userId: string | null;
  /** Optional user email */
  userEmail?: string | null;
  /** Optional active employee ID */
  employeeId?: string | null;
  /** Display name shown on the dashboard map */
  name: string;
  /** Designation/post */
  designation?: string;
  /** Role label — drives the emoji and colour on the dashboard */
  role: TeamMemberRole;
  /** Active trip info — set while the driver has a trip session running */
  tripType?: string;
  tripSessionId?: string;
  /** Only broadcast while this is true (tracks the GPS-ON state of the page) */
  active: boolean;
  /** Optional callback to observe Realtime presence connection status */
  onStatusChange?: (status: TeamConnectionStatus) => void;
}

/**
 * Joins the shared team-location Realtime channel and returns a stable
 * `broadcast(lat, lng)` function.
 *
 * The channel is ALWAYS joined (regardless of `active`) so that the first GPS
 * fix is immediately propagated. `active=false` just means we do NOT call
 * track() on subscribe — we still stay connected. The only time we untrack is
 * on unmount (cleanup) or when the user explicitly turns off GPS (`active`
 * transitions from true → false).
 */
export function useTeamLocationBroadcast({
  userId,
  userEmail,
  employeeId,
  name,
  designation,
  role,
  tripType,
  tripSessionId,
  active,
  onStatusChange,
}: BroadcastOptions): (lat: number, lng: number) => void {
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const channelStatusRef = useRef<TeamConnectionStatus>("offline");
  const statusCbRef = useRef(onStatusChange);
  statusCbRef.current = onStatusChange;

  const activeRef = useRef(active);
  const prevActiveRef = useRef(active);
  activeRef.current = active;
  const metaRef = useRef({
    userId,
    userEmail,
    employeeId,
    name,
    designation,
    role,
    tripType,
    tripSessionId,
  });
  metaRef.current = {
    userId,
    userEmail,
    employeeId,
    name,
    designation,
    role,
    tripType,
    tripSessionId,
  };
  const lastFixRef = useRef<TeamMemberLocation | null>(null);

  const memberKey = `${userId || userEmail || "worker"}:${employeeId || role}`;
  const channelName = getTeamLocationChannel();

  // Always join the shared channel — never tear it down on active change
  useEffect(() => {
    const countKey = `${channelName}::${memberKey}`;
    memberKeyRefCounts.set(countKey, (memberKeyRefCounts.get(countKey) ?? 0) + 1);

    const entry = getOrCreateSharedChannel(channelName, memberKey);
    channelRef.current = entry.channel;

    const onStatus = (status: TeamConnectionStatus) => {
      channelStatusRef.current = status;
      statusCbRef.current?.(status);
      if (status === "live" && lastFixRef.current && activeRef.current) {
        void entry.channel.track(lastFixRef.current);
      }
    };

    entry.statusListeners.add(onStatus);
    onStatus(entry.status);

    return () => {
      entry.statusListeners.delete(onStatus);
      channelStatusRef.current = "offline";
      statusCbRef.current?.("offline");
      const nextMemberCount = (memberKeyRefCounts.get(countKey) ?? 1) - 1;
      if (nextMemberCount <= 0) {
        memberKeyRefCounts.delete(countKey);
        void entry.channel.untrack();
      } else {
        memberKeyRefCounts.set(countKey, nextMemberCount);
      }
      releaseSharedChannel(channelName);
      channelRef.current = null;
    };
  }, [memberKey, channelName]);

  // Only untrack when active transitions true → false (GPS deliberately turned off)
  useEffect(() => {
    if (prevActiveRef.current && !active) {
      void channelRef.current?.untrack();
    }
    prevActiveRef.current = active;
  }, [active]);

  const broadcast = useCallback((lat: number, lng: number) => {
    const {
      userId: uid,
      userEmail: uemail,
      employeeId: empId,
      name: nm,
      designation: desig,
      role: rl,
      tripType: ttype,
      tripSessionId: tsession,
    } = metaRef.current;
    if (!channelRef.current) return;
    const key = `${uid || uemail || "worker"}:${empId || rl}`;
    const fix: TeamMemberLocation = {
      id: key,
      userId: uid || "",
      email: uemail || undefined,
      employeeId: empId || null,
      name: nm || (rl === "driver" ? "चालक" : "संकलक"),
      designation: desig || undefined,
      role: rl,
      tripType: ttype,
      tripSessionId: tsession,
      lat,
      lng,
      updatedAt: Date.now(),
    };
    lastFixRef.current = fix;
    if (channelStatusRef.current === "live") {
      void channelRef.current.track(fix);
    }
  }, []);

  return broadcast;
}

// ─────────────────────────────────────────────────────────────────────────────
// Subscriber hook (used by Dashboard, Collection Map, Trip Driver)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Subscribes to the shared team-location channel and pushes the up-to-date
 * list of active team members into `onMembers` whenever presence syncs.
 */
export function useTeamLocationSubscribe(
  userId: string | null,
  onMembers: (members: TeamMemberLocation[]) => void,
): void {
  const cbRef = useRef(onMembers);
  cbRef.current = onMembers;

  const viewerKey = useRef(`viewer-${Math.random().toString(36).slice(2, 8)}`).current;
  const channelName = getTeamLocationChannel();

  useEffect(() => {
    if (!userId) {
      cbRef.current([]);
      return;
    }
    let cancelled = false;

    const entry = getOrCreateSharedChannel(channelName, viewerKey);

    const sync = () => {
      if (cancelled) return;
      const state = entry.channel.presenceState<TeamMemberLocation>();
      const byId = new Map<string, TeamMemberLocation>();
      for (const [key, presences] of Object.entries(state)) {
        if (key.startsWith("viewer-")) continue;
        const latest = [...presences].sort(
          (a, b) => (b as TeamMemberLocation).updatedAt - (a as TeamMemberLocation).updatedAt,
        )[0] as TeamMemberLocation | undefined;
        if (latest?.lat && latest?.lng) {
          const id = latest.id || key;
          const existing = byId.get(id);
          if (!existing || latest.updatedAt >= existing.updatedAt) {
            byId.set(id, { ...latest, id });
          }
        }
      }
      cbRef.current(Array.from(byId.values()));
    };

    entry.syncListeners.add(sync);
    if (entry.status === "live") {
      sync();
    }

    return () => {
      cancelled = true;
      entry.syncListeners.delete(sync);
      releaseSharedChannel(channelName);
    };
  }, [viewerKey, channelName, userId]);
}
