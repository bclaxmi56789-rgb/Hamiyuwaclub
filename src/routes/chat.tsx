import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { WorkspacePage, useWorkspace } from "@/components/workspace";
import { useAppState } from "@/components/app-shell";
import { dmRoomId, groupRoomId, useTeamComms } from "@/lib/team-comms";
import {
  getTeamMessages,
  sendTeamMessage,
  getTeamGroups,
  createTeamGroup,
  deleteTeamGroup,
  type TeamMessage,
  type TeamGroup,
} from "@/lib/workspace.functions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  MessageSquare,
  Phone,
  Video,
  Send,
  MapPin,
  Users,
  ArrowLeft,
  ShieldCheck,
  ExternalLink,
  RefreshCw,
  Check,
  CheckCheck,
  Reply,
  X,
  Plus,
  Trash2,
} from "lucide-react";

export const Route = createFileRoute("/chat")({
  head: () => ({
    meta: [
      { title: "Team Chat & Call — Sangstha" },
      {
        name: "description",
        content: "Real-time team chat, direct messages, custom groups, GPS sharing, and voice/video calling.",
      },
    ],
  }),
  component: ChatPage,
});

interface PeerEntry {
  id: string;
  name: string;
  designation: string;
  role: "admin" | "employee";
}

function formatMsgTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    return d.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch {
    return "";
  }
}

function formatLastSeen(ts: number | undefined, nowMs: number): string {
  if (!ts) return "अफलाइन";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return "भर्खरै (Just now)";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} मिनेट पहिले (${diffMin}m ago)`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} घण्टा पहिले (${diffHr}h ago)`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays} दिन पहिले (${diffDays}d ago)`;
}

function ChatPage() {
  const { signedIn, userId, isPageReadOnly } = useWorkspace();
  const { employees, activeEmployeeId } = useAppState();
  const readOnly = isPageReadOnly("/chat");
  const queryClient = useQueryClient();

  const {
    selfId,
    selfName,
    selfRole,
    onlineUsers,
    lastSeenUsers,
    messageStatusMap,
    typingByRoom,
    callStatus,
    startCall,
    broadcastChatMessage,
    subscribeChatMessages,
    registerGroupMembers,
    broadcastGroupSync,
    subscribeGroupSync,
    sendTyping,
    markMessagesSeen,
    unreadByRoom,
    setActiveRoomId,
  } = useTeamComms();

  const getMessagesFn = useServerFn(getTeamMessages);
  const sendMessageFn = useServerFn(sendTeamMessage);
  const getGroupsFn = useServerFn(getTeamGroups);
  const createGroupFn = useServerFn(createTeamGroup);
  const deleteGroupFn = useServerFn(deleteTeamGroup);

  // Selected target: "general", "grp:<id>", or peer ID for 1-to-1 DM
  const [selectedTarget, setSelectedTarget] = useState<string>("general");
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const [draft, setDraft] = useState("");
  const [replyingTo, setReplyingTo] = useState<{
    id: string;
    sender_name: string;
    body: string;
  } | null>(null);
  const [sending, setSending] = useState(false);
  const [sharingGps, setSharingGps] = useState(false);
  const [err, setErr] = useState("");
  const [liveMessages, setLiveMessages] = useState<TeamMessage[]>([]);
  const [nowTick, setNowTick] = useState(() => Date.now());

  // Create Group modal state
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupMembers, setNewGroupMembers] = useState<string[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Refresh "X min ago" labels every 30s
  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  // Request browser notification permission gently when visiting /chat
  useEffect(() => {
    if (typeof Notification !== "undefined" && Notification.permission === "default") {
      void Notification.requestPermission().catch(() => {});
    }
  }, []);

  const peers: PeerEntry[] = useMemo(() => {
    const list: PeerEntry[] = [];
    if (selfId !== "admin") {
      list.push({
        id: "admin",
        name: "Admin (मुख्य व्यवस्थापक)",
        designation: "प्रशासक",
        role: "admin",
      });
    }
    for (const emp of employees) {
      if (!emp.id || emp.id === activeEmployeeId) continue;
      list.push({
        id: emp.id,
        name: emp.name,
        designation: emp.designation || "कर्मचारी",
        role: "employee",
      });
    }
    list.sort((a, b) => {
      const aOnline = onlineUsers[a.id] ? 1 : 0;
      const bOnline = onlineUsers[b.id] ? 1 : 0;
      if (aOnline !== bOnline) return bOnline - aOnline;
      const aLast = lastSeenUsers[a.id] ?? 0;
      const bLast = lastSeenUsers[b.id] ?? 0;
      if (aLast !== bLast) return bLast - aLast;
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [employees, activeEmployeeId, selfId, onlineUsers, lastSeenUsers]);

  const groupsQuery = useQuery({
    queryKey: ["team-groups", userId, selfId],
    queryFn: () => getGroupsFn({ data: { viewer_id: selfId } }),
    enabled: signedIn && Boolean(userId) && Boolean(selfId),
  });

  const groups: TeamGroup[] = Array.isArray(groupsQuery.data) ? groupsQuery.data : [];

  useEffect(() => {
    for (const g of groups) {
      registerGroupMembers(groupRoomId(g.id), g.member_ids ?? []);
    }
  }, [groups, registerGroupMembers]);

  useEffect(() => {
    return subscribeGroupSync(() => {
      void queryClient.invalidateQueries({ queryKey: ["team-groups", userId, selfId] });
    });
  }, [subscribeGroupSync, queryClient, userId, selfId]);

  const activeGroup = useMemo(
    () =>
      selectedTarget.startsWith("grp:")
        ? groups.find((g) => groupRoomId(g.id) === selectedTarget) ?? null
        : null,
    [selectedTarget, groups],
  );

  const activePeer = useMemo(
    () =>
      selectedTarget === "general" || selectedTarget.startsWith("grp:")
        ? null
        : peers.find((p) => p.id === selectedTarget) ?? null,
    [selectedTarget, peers],
  );

  const activeRoomId = useMemo(() => {
    if (selectedTarget === "general" || selectedTarget.startsWith("grp:")) return selectedTarget;
    return dmRoomId(selfId, selectedTarget);
  }, [selectedTarget, selfId]);

  useEffect(() => {
    setActiveRoomId(activeRoomId);
    setReplyingTo(null);
    return () => setActiveRoomId(null);
  }, [activeRoomId, setActiveRoomId]);

  const messagesQuery = useQuery({
    queryKey: ["team-messages", userId, activeRoomId, selfId],
    queryFn: () =>
      getMessagesFn({ data: { room_id: activeRoomId, viewer_id: selfId, limit: 100 } }),
    enabled: signedIn && Boolean(userId) && Boolean(activeRoomId),
  });

  useEffect(() => {
    if (Array.isArray(messagesQuery.data)) {
      setLiveMessages(messagesQuery.data);
      const unseenIds = messagesQuery.data
        .filter((m) => m.sender_id !== selfId)
        .map((m) => m.id);
      if (unseenIds.length > 0) {
        markMessagesSeen(activeRoomId, unseenIds);
      }
    }
  }, [messagesQuery.data, activeRoomId, selfId, markMessagesSeen]);

  useEffect(() => {
    return subscribeChatMessages((msg) => {
      if (msg.room_id !== activeRoomId) return;
      setLiveMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
      if (msg.sender_id !== selfId) {
        markMessagesSeen(activeRoomId, [msg.id]);
      }
    });
  }, [activeRoomId, subscribeChatMessages, selfId, markMessagesSeen]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [liveMessages.length, activeRoomId]);

  function handleDraftChange(val: string) {
    setDraft(val);
    sendTyping(activeRoomId, Boolean(val.trim()));
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (val.trim()) {
      typingTimeoutRef.current = setTimeout(() => {
        sendTyping(activeRoomId, false);
      }, 2500);
    }
  }

  async function handleSendText() {
    const text = draft.trim();
    if (!text || sending || readOnly) return;
    setSending(true);
    setErr("");
    sendTyping(activeRoomId, false);
    try {
      const metadata: Record<string, unknown> = {};
      if (replyingTo) {
        metadata.replyTo = replyingTo;
      }
      const saved = await sendMessageFn({
        data: {
          room_id: activeRoomId,
          sender_id: selfId,
          sender_name: selfName,
          sender_role: selfRole,
          message_type: "text",
          body: text,
          metadata,
        },
      });
      setDraft("");
      setReplyingTo(null);
      broadcastChatMessage(saved, activeGroup?.member_ids);
      void queryClient.invalidateQueries({
        queryKey: ["team-messages", userId, activeRoomId, selfId],
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "सन्देश पठाउन सकिएन।");
    } finally {
      setSending(false);
    }
  }

  function handleShareLocation() {
    if (sharingGps || readOnly || !("geolocation" in navigator)) return;
    setSharingGps(true);
    setErr("");
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          const saved = await sendMessageFn({
            data: {
              room_id: activeRoomId,
              sender_id: selfId,
              sender_name: selfName,
              sender_role: selfRole,
              message_type: "location",
              body: `📍 लाइभ लोकेसन: ${lat.toFixed(5)}, ${lng.toFixed(5)}`,
              metadata: { lat, lng },
            },
          });
          broadcastChatMessage(saved, activeGroup?.member_ids);
          void queryClient.invalidateQueries({
            queryKey: ["team-messages", userId, activeRoomId, selfId],
          });
        } catch (e) {
          setErr(e instanceof Error ? e.message : "लोकेसन पठाउन सकिएन।");
        } finally {
          setSharingGps(false);
        }
      },
      () => {
        setErr("GPS लोकेसन प्राप्त गर्न सकिएन। कृपया अनुमति दिनुहोस्।");
        setSharingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  async function handleCreateGroup() {
    const name = newGroupName.trim();
    if (!name || newGroupMembers.length === 0 || creatingGroup) return;
    setCreatingGroup(true);
    setErr("");
    try {
      const created = await createGroupFn({
        data: {
          name,
          member_ids: newGroupMembers,
          created_by: selfId,
        },
      });
      const rId = groupRoomId(created.id);
      registerGroupMembers(rId, created.member_ids);
      broadcastGroupSync();
      await queryClient.invalidateQueries({ queryKey: ["team-groups", userId, selfId] });
      setGroupModalOpen(false);
      setNewGroupName("");
      setNewGroupMembers([]);
      setSelectedTarget(rId);
      setMobileShowChat(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "ग्रुप बनाउन सकिएन।");
    } finally {
      setCreatingGroup(false);
    }
  }

  const onlineCount = Object.keys(onlineUsers).length;
  const activeTypingUsers = Object.values(typingByRoom[activeRoomId] ?? {});

  return (
    <WorkspacePage title="टिम च्याट र कल (Team Chat & Call)">
      <div className="grid grid-cols-1 md:grid-cols-[300px_minmax(0,1fr)] gap-4 h-[calc(100vh-11rem)] min-h-[460px]">
        {/* ── Left Panel: Groups + Direct Contacts ── */}
        <div
          className={`flex flex-col rounded-xl border bg-card shadow-2xs overflow-hidden ${
            mobileShowChat ? "hidden md:flex" : "flex"
          }`}
        >
          <div className="flex items-center justify-between border-b bg-muted/40 px-3.5 py-2.5 gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-extrabold uppercase tracking-wider text-foreground truncate">
                सम्पर्क (Team)
              </span>
              <Badge variant="outline" className="text-[10px] font-bold text-success border-success/30 shrink-0">
                ● {onlineCount}
              </Badge>
            </div>
            {!readOnly && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs font-bold gap-1 shrink-0"
                onClick={() => {
                  setNewGroupName("");
                  setNewGroupMembers([]);
                  setGroupModalOpen(true);
                }}
              >
                <Plus className="size-3.5" />
                <span>ग्रुप</span>
              </Button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto divide-y">
            {/* General Group Chat Room */}
            <button
              type="button"
              onClick={() => {
                setSelectedTarget("general");
                setMobileShowChat(true);
              }}
              className={`flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors ${
                selectedTarget === "general" ? "bg-primary/10" : "hover:bg-accent/50"
              }`}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/15 text-primary">
                  <Users className="size-4" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-foreground">
                    सबै टिम (Group Chat)
                  </div>
                  <div className="truncate text-[11px] text-muted-foreground">
                    Admin, चालक, संकलक र कर्मचारी
                  </div>
                </div>
              </div>
              {(unreadByRoom["general"] ?? 0) > 0 && (
                <Badge className="bg-primary text-primary-foreground text-[10px] px-1.5">
                  {unreadByRoom["general"]}
                </Badge>
              )}
            </button>

            {/* Custom Groups */}
            {groups.map((grp) => {
              const rId = groupRoomId(grp.id);
              const unread = unreadByRoom[rId] ?? 0;
              const isSelected = selectedTarget === rId;
              return (
                <div
                  key={grp.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 transition-colors ${
                    isSelected ? "bg-primary/10" : "hover:bg-accent/40"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTarget(rId);
                      setMobileShowChat(true);
                    }}
                    className="flex flex-1 items-center gap-2.5 text-left min-w-0"
                  >
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-info/15 text-info font-black text-xs">
                      {grp.name.slice(0, 1).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-foreground">{grp.name}</div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        ग्रुप · {grp.member_ids?.length ?? 0} सदस्य
                      </div>
                    </div>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    {unread > 0 && (
                      <Badge className="bg-primary text-primary-foreground text-[10px] px-1.5">
                        {unread}
                      </Badge>
                    )}
                    {(selfRole === "admin" || grp.created_by === selfId) && !readOnly && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        className="size-7 text-muted-foreground hover:text-destructive"
                        title="ग्रुप हटाउनुहोस्"
                        onClick={async () => {
                          if (!window.confirm(`"${grp.name}" ग्रुप हटाउने हो?`)) return;
                          await deleteGroupFn({ data: { id: grp.id } });
                          if (selectedTarget === rId) setSelectedTarget("general");
                          broadcastGroupSync();
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Individual Peers (Private 1-to-1 DMs) */}
            {peers.map((peer) => {
              const room = dmRoomId(selfId, peer.id);
              const unread = unreadByRoom[room] ?? 0;
              const isOnline = Boolean(onlineUsers[peer.id]);
              const lastSeenText = isOnline
                ? "🟢 अनलाइन"
                : formatLastSeen(lastSeenUsers[peer.id], nowTick);
              const isSelected = selectedTarget === peer.id;

              return (
                <div
                  key={peer.id}
                  className={`flex items-center justify-between gap-2 px-3 py-2.5 transition-colors ${
                    isSelected ? "bg-primary/10" : "hover:bg-accent/40"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTarget(peer.id);
                      setMobileShowChat(true);
                    }}
                    className="flex flex-1 items-center gap-2.5 text-left min-w-0"
                  >
                    <div className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-muted font-bold text-xs text-foreground">
                      {peer.role === "admin" ? (
                        <ShieldCheck className="size-4 text-primary" />
                      ) : (
                        peer.name.slice(0, 1).toUpperCase()
                      )}
                      <span
                        className={`absolute bottom-0 right-0 size-2.5 rounded-full border-2 border-card ${
                          isOnline ? "bg-emerald-500" : "bg-slate-400"
                        }`}
                        title={lastSeenText}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-foreground">{peer.name}</div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {peer.designation} · {lastSeenText}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    {unread > 0 && (
                      <Badge className="bg-primary text-primary-foreground text-[10px] px-1.5">
                        {unread}
                      </Badge>
                    )}
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8 text-success hover:bg-success/10"
                      disabled={callStatus !== "idle" || !isOnline}
                      onClick={() => void startCall(peer, "audio")}
                      title={isOnline ? "अडियो कल (Voice Call)" : "प्रयोगकर्ता अफलाइन हुनुहुन्छ"}
                    >
                      <Phone className="size-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      className="size-8 text-primary hover:bg-primary/10"
                      disabled={callStatus !== "idle" || !isOnline}
                      onClick={() => void startCall(peer, "video")}
                      title={isOnline ? "भिडियो कल (Video Call)" : "प्रयोगकर्ता अफलाइन हुनुहुन्छ"}
                    >
                      <Video className="size-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* ── Right Panel: Conversation & Call Actions ── */}
        <div
          className={`flex flex-col rounded-xl border bg-card shadow-2xs overflow-hidden ${
            mobileShowChat ? "flex" : "hidden md:flex"
          }`}
        >
          {/* Chat Header */}
          <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-4 py-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-8 md:hidden shrink-0"
                onClick={() => setMobileShowChat(false)}
                aria-label="Back to contacts"
              >
                <ArrowLeft className="size-4" />
              </Button>
              <div className="min-w-0">
                <div className="truncate text-sm font-extrabold text-foreground flex items-center gap-2">
                  <MessageSquare className="size-4 text-primary shrink-0" />
                  <span>
                    {activePeer
                      ? activePeer.name
                      : activeGroup
                        ? activeGroup.name
                        : "सबै टिम (Team Group Chat)"}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {activeTypingUsers.length > 0 ? (
                    <span className="font-bold text-primary animate-pulse">
                      {activeTypingUsers.map((u) => u.name).join(", ")} लेख्दै हुनुहुन्छ (typing…)
                    </span>
                  ) : activePeer ? (
                    `${activePeer.designation} · ${
                      onlineUsers[activePeer.id]
                        ? "🟢 अनलाइन (Online)"
                        : `अन्तिम सक्रिय: ${formatLastSeen(lastSeenUsers[activePeer.id], nowTick)}`
                    }`
                  ) : activeGroup ? (
                    `निजी ग्रुप · ${activeGroup.member_ids?.length ?? 0} सदस्य`
                  ) : (
                    `${onlineCount} सदस्य हाल अनलाइन`
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {activePeer && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={callStatus !== "idle" || !onlineUsers[activePeer.id]}
                    onClick={() => void startCall(activePeer, "audio")}
                    className="gap-1.5 text-success border-success/40 hover:bg-success/10"
                  >
                    <Phone className="size-3.5" />
                    <span className="hidden sm:inline">Voice Call</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={callStatus !== "idle" || !onlineUsers[activePeer.id]}
                    onClick={() => void startCall(activePeer, "video")}
                    className="gap-1.5 text-primary border-primary/40 hover:bg-primary/10"
                  >
                    <Video className="size-3.5" />
                    <span className="hidden sm:inline">Video Call</span>
                  </Button>
                </>
              )}
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => void messagesQuery.refetch()}
                title="ताजा गर्नुहोस्"
              >
                <RefreshCw className={`size-4 ${messagesQuery.isFetching ? "animate-spin" : ""}`} />
              </Button>
            </div>
          </div>

          {/* Messages Feed */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-muted/10">
            {liveMessages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-muted-foreground">
                <MessageSquare className="size-9 mb-2 opacity-40" />
                <p className="text-sm font-semibold">अहिलेसम्म कुनै सन्देश छैन।</p>
                <p className="text-xs">तलबाट सन्देश वा लाइभ GPS लोकेसन पठाउनुहोस्।</p>
              </div>
            ) : (
              liveMessages.map((m) => {
                const isMine = m.sender_id === selfId;
                const lat = typeof m.metadata?.lat === "number" ? m.metadata.lat : null;
                const lng = typeof m.metadata?.lng === "number" ? m.metadata.lng : null;
                const replyMeta = m.metadata?.replyTo as
                  | { id?: string; sender_name?: string; body?: string }
                  | undefined;
                const deliveryStatus = messageStatusMap[m.id] ?? "sent";

                return (
                  <div
                    key={m.id}
                    className={`group flex flex-col ${isMine ? "items-end" : "items-start"}`}
                  >
                    <div className="flex items-end gap-1.5 max-w-[85%] sm:max-w-[72%]">
                      {isMine && !readOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            setReplyingTo({ id: m.id, sender_name: m.sender_name, body: m.body })
                          }
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-opacity"
                          title="Reply"
                        >
                          <Reply className="size-3.5" />
                        </button>
                      )}

                      <div
                        className={`rounded-2xl px-3.5 py-2 text-sm shadow-2xs ${
                          isMine
                            ? "bg-primary text-primary-foreground rounded-br-xs"
                            : "bg-card border text-foreground rounded-bl-xs"
                        }`}
                      >
                        {!isMine && (
                          <div className="mb-0.5 text-[11px] font-extrabold text-primary">
                            {m.sender_name}
                          </div>
                        )}

                        {replyMeta?.body && (
                          <div
                            className={`mb-1.5 rounded-lg border-l-2 px-2 py-1 text-[11px] ${
                              isMine
                                ? "border-primary-foreground/60 bg-primary-foreground/15 text-primary-foreground/90"
                                : "border-primary bg-muted/60 text-muted-foreground"
                            }`}
                          >
                            <div className="font-bold">{replyMeta.sender_name || "Reply"}</div>
                            <div className="truncate max-w-[220px]">{replyMeta.body}</div>
                          </div>
                        )}

                        <div className="whitespace-pre-wrap break-words">{m.body}</div>
                        {m.message_type === "location" && lat !== null && lng !== null && (
                          <a
                            href={`https://www.google.com/maps?q=${lat},${lng}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`mt-1.5 inline-flex items-center gap-1 text-xs font-bold underline ${
                              isMine ? "text-primary-foreground" : "text-primary"
                            }`}
                          >
                            <ExternalLink className="size-3" />
                            Google Maps मा हेर्नुहोस्
                          </a>
                        )}

                        <div
                          className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${
                            isMine ? "text-primary-foreground/80" : "text-muted-foreground"
                          }`}
                        >
                          <span>{formatMsgTime(m.created_at)}</span>
                          {isMine && (
                            <span
                              className="inline-flex items-center gap-0.5 font-semibold"
                              title={
                                deliveryStatus === "seen"
                                  ? "Seen"
                                  : deliveryStatus === "delivered"
                                    ? "Delivered"
                                    : "Sent"
                              }
                            >
                              {deliveryStatus === "seen" ? (
                                <CheckCheck className="size-3.5 text-sky-300" />
                              ) : deliveryStatus === "delivered" ? (
                                <CheckCheck className="size-3.5" />
                              ) : (
                                <Check className="size-3" />
                              )}
                            </span>
                          )}
                        </div>
                      </div>

                      {!isMine && !readOnly && (
                        <button
                          type="button"
                          onClick={() =>
                            setReplyingTo({ id: m.id, sender_name: m.sender_name, body: m.body })
                          }
                          className="opacity-0 group-hover:opacity-100 focus:opacity-100 rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-opacity"
                          title="Reply"
                        >
                          <Reply className="size-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={bottomRef} />
          </div>

          {err && (
            <div className="border-t bg-destructive/10 px-4 py-1.5 text-xs font-semibold text-destructive">
              {err}
            </div>
          )}

          {/* Reply Preview Banner */}
          {replyingTo && (
            <div className="flex items-center justify-between gap-2 border-t bg-muted/40 px-4 py-2 text-xs">
              <div className="min-w-0 border-l-2 border-primary pl-2">
                <div className="font-bold text-primary">Replying to {replyingTo.sender_name}</div>
                <div className="truncate text-muted-foreground">{replyingTo.body}</div>
              </div>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                className="rounded p-1 text-muted-foreground hover:bg-accent"
                aria-label="Cancel reply"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleSendText();
            }}
            className="flex items-center gap-2 border-t bg-card p-3"
          >
            <Button
              type="button"
              variant="outline"
              size="icon"
              disabled={sharingGps || readOnly}
              onClick={handleShareLocation}
              title="हालको GPS लोकेसन पठाउनुहोस्"
              className="shrink-0"
            >
              <MapPin className={`size-4 ${sharingGps ? "animate-pulse text-primary" : ""}`} />
            </Button>
            <Input
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              placeholder={
                readOnly
                  ? "हेर्न मात्र पहुँच (Read-only)"
                  : "सन्देश लेख्नुहोस्…"
              }
              disabled={sending || readOnly}
              className="flex-1"
              maxLength={2000}
            />
            <Button
              type="submit"
              disabled={sending || readOnly || !draft.trim()}
              className="gap-1.5 shrink-0 font-bold"
            >
              <Send className="size-4" />
              <span className="hidden sm:inline">पठाउनुहोस्</span>
            </Button>
          </form>
        </div>
      </div>

      {/* Create Group Modal */}
      {groupModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center overflow-y-auto bg-black/50 p-3 sm:p-4 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !creatingGroup) setGroupModalOpen(false);
          }}
        >
          <div className="w-full max-w-md rounded-2xl border bg-card p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
                <Users className="size-4 text-primary" />
                <span>नयाँ ग्रुप बनाउनुहोस् (Create Group)</span>
              </h2>
              <button
                type="button"
                disabled={creatingGroup}
                onClick={() => setGroupModalOpen(false)}
                className="rounded p-1 text-muted-foreground hover:bg-accent"
              >
                <X className="size-5" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div>
                <label className="block text-xs font-bold text-foreground mb-1">
                  ग्रुपको नाम (Group Name) *
                </label>
                <Input
                  value={newGroupName}
                  onChange={(e) => setNewGroupName(e.target.value)}
                  placeholder="उदा: Drivers Group, Ward 1 Team..."
                  maxLength={80}
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-foreground mb-1.5">
                  सदस्य छान्नुहोस् (Select Members) *
                </label>
                <div className="max-h-52 overflow-y-auto divide-y rounded-lg border bg-background">
                  {peers.map((peer) => {
                    const checked = newGroupMembers.includes(peer.id);
                    return (
                      <label
                        key={peer.id}
                        className={`flex cursor-pointer items-center justify-between gap-2 px-3 py-2 text-xs ${
                          checked ? "bg-primary/10 font-bold" : "hover:bg-accent/50"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewGroupMembers((prev) =>
                                prev.includes(peer.id)
                                  ? prev.filter((x) => x !== peer.id)
                                  : [...prev, peer.id],
                              )
                            }
                            className="accent-primary"
                          />
                          <span className="truncate">{peer.name}</span>
                        </span>
                        <span className="text-[11px] text-muted-foreground shrink-0">
                          {peer.designation}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 border-t pt-3">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={creatingGroup}
                  onClick={() => setGroupModalOpen(false)}
                >
                  रद्द
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={creatingGroup || !newGroupName.trim() || newGroupMembers.length === 0}
                  onClick={() => void handleCreateGroup()}
                >
                  {creatingGroup ? "बनाउँदैछ…" : "ग्रुप बनाउनुहोस्"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </WorkspacePage>
  );
}
