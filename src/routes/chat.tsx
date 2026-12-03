import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { WorkspacePage, useWorkspace } from "@/components/workspace";
import { useAppState } from "@/components/app-shell";
import { dmRoomId, useTeamComms } from "@/lib/team-comms";
import {
  getTeamMessages,
  sendTeamMessage,
  type TeamMessage,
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
} from "lucide-react";

export const Route = createFileRoute("/chat")({
  head: () => ({
    meta: [
      { title: "Team Chat & Call — Sangstha" },
      {
        name: "description",
        content: "Real-time team chat, direct messages, GPS location sharing, and voice/video calling.",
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
    callStatus,
    startCall,
    broadcastChatMessage,
    subscribeChatMessages,
    unreadByRoom,
    setActiveRoomId,
  } = useTeamComms();

  const getMessagesFn = useServerFn(getTeamMessages);
  const sendMessageFn = useServerFn(sendTeamMessage);

  // Selected target: "general" for group chat, or peer ID for 1-to-1 DM
  const [selectedTarget, setSelectedTarget] = useState<string>("general");
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [sharingGps, setSharingGps] = useState(false);
  const [err, setErr] = useState("");
  const [liveMessages, setLiveMessages] = useState<TeamMessage[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);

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
    return list;
  }, [employees, activeEmployeeId, selfId]);

  const activePeer = useMemo(
    () => (selectedTarget === "general" ? null : peers.find((p) => p.id === selectedTarget) ?? null),
    [selectedTarget, peers],
  );

  const activeRoomId = useMemo(
    () => (selectedTarget === "general" ? "general" : dmRoomId(selfId, selectedTarget)),
    [selectedTarget, selfId],
  );

  // Inform TeamCommsProvider which room is currently open so unread counts clear
  useEffect(() => {
    setActiveRoomId(activeRoomId);
    return () => setActiveRoomId(null);
  }, [activeRoomId, setActiveRoomId]);

  const messagesQuery = useQuery({
    queryKey: ["team-messages", userId, activeRoomId],
    queryFn: () => getMessagesFn({ data: { room_id: activeRoomId, limit: 100 } }),
    enabled: signedIn && Boolean(userId) && Boolean(activeRoomId),
  });

  // Reset live appended buffer whenever fetched history updates
  useEffect(() => {
    if (Array.isArray(messagesQuery.data)) {
      setLiveMessages(messagesQuery.data);
    }
  }, [messagesQuery.data, activeRoomId]);

  // Listen for real-time incoming messages for the active room
  useEffect(() => {
    return subscribeChatMessages((msg) => {
      if (msg.room_id !== activeRoomId) return;
      setLiveMessages((prev) => {
        if (prev.some((m) => m.id === msg.id)) return prev;
        return [...prev, msg];
      });
    });
  }, [activeRoomId, subscribeChatMessages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [liveMessages.length, activeRoomId]);

  async function handleSendText() {
    const text = draft.trim();
    if (!text || sending || readOnly) return;
    setSending(true);
    setErr("");
    try {
      const saved = await sendMessageFn({
        data: {
          room_id: activeRoomId,
          sender_id: selfId,
          sender_name: selfName,
          sender_role: selfRole,
          message_type: "text",
          body: text,
        },
      });
      setDraft("");
      broadcastChatMessage(saved);
      void queryClient.invalidateQueries({ queryKey: ["team-messages", userId, activeRoomId] });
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
          broadcastChatMessage(saved);
          void queryClient.invalidateQueries({ queryKey: ["team-messages", userId, activeRoomId] });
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

  const onlineCount = Object.keys(onlineUsers).length;

  return (
    <WorkspacePage title="टिम च्याट र कल (Team Chat & Call)">
      <div className="grid grid-cols-1 md:grid-cols-[290px_minmax(0,1fr)] gap-4 h-[calc(100vh-11rem)] min-h-[460px]">
        {/* ── Left Panel: Group + Direct Contacts ── */}
        <div
          className={`flex flex-col rounded-xl border bg-card shadow-2xs overflow-hidden ${
            mobileShowChat ? "hidden md:flex" : "flex"
          }`}
        >
          <div className="flex items-center justify-between border-b bg-muted/40 px-4 py-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-foreground">
              सम्पर्क सूची (Team)
            </div>
            <Badge variant="outline" className="text-[10px] font-bold text-success border-success/30">
              ● {onlineCount} अनलाइन
            </Badge>
          </div>

          <div className="flex-1 overflow-y-auto divide-y">
            {/* Group Chat Room */}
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

            {/* Individual Peers */}
            {peers.map((peer) => {
              const room = dmRoomId(selfId, peer.id);
              const unread = unreadByRoom[room] ?? 0;
              const isOnline = Boolean(onlineUsers[peer.id]);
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
                        title={isOnline ? "Online" : "Offline"}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-foreground">{peer.name}</div>
                      <div className="truncate text-[11px] text-muted-foreground">
                        {peer.designation} · {isOnline ? "अनलाइन" : "अफलाइन"}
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
                    {activePeer ? activePeer.name : "सबै टिम (Team Group Chat)"}
                  </span>
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {activePeer
                    ? `${activePeer.designation} · ${onlineUsers[activePeer.id] ? "🟢 अनलाइन" : "अफलाइन"}`
                    : `${onlineCount} सदस्य हाल अनलाइन`}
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

                return (
                  <div
                    key={m.id}
                    className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[82%] sm:max-w-[70%] rounded-2xl px-3.5 py-2 text-sm shadow-2xs ${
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
                        className={`mt-1 text-[10px] text-right ${
                          isMine ? "text-primary-foreground/75" : "text-muted-foreground"
                        }`}
                      >
                        {formatMsgTime(m.created_at)}
                      </div>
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
              onChange={(e) => setDraft(e.target.value)}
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
    </WorkspacePage>
  );
}
