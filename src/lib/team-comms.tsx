import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "@/integrations/supabase/client";
import type { TeamMessage } from "@/lib/workspace.functions";

const PROJECT_ID = "tjawgszwbozvxqugdnva";

export function dmRoomId(a: string, b: string): string {
  const [x, y] = [a, b].sort();
  return `dm:${x}:${y}`;
}

export function groupRoomId(groupId: string): string {
  return `grp:${groupId}`;
}

export function isParticipantInRoom(
  roomId: string,
  selfId: string,
  groupMembers?: string[],
): boolean {
  if (roomId === "general") return true;
  if (roomId.startsWith("dm:")) {
    const [, a, b] = roomId.split(":");
    return a === selfId || b === selfId;
  }
  if (roomId.startsWith("grp:")) {
    return Array.isArray(groupMembers) && groupMembers.includes(selfId);
  }
  return false;
}

export interface OnlineTeamMember {
  id: string;
  name: string;
  role: "admin" | "employee";
  designation?: string;
  onlineAt: number;
}

export type CallType = "audio" | "video";
export type CallStatus = "idle" | "outgoing" | "incoming" | "connected";
export type MsgDeliveryStatus = "sent" | "delivered" | "seen";

export interface ActiveCallInfo {
  callId: string;
  peerId: string;
  peerName: string;
  peerDesignation?: string;
  callType: CallType;
  startedAt?: number;
}

interface TeamCommsContextValue {
  selfId: string;
  selfName: string;
  selfRole: "admin" | "employee";
  onlineUsers: Record<string, OnlineTeamMember>;
  lastSeenUsers: Record<string, number>;
  messageStatusMap: Record<string, MsgDeliveryStatus>;
  typingByRoom: Record<string, Record<string, { name: string; at: number }>>;
  callStatus: CallStatus;
  activeCall: ActiveCallInfo | null;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micMuted: boolean;
  camOff: boolean;
  callError: string;
  clearCallError: () => void;
  startCall: (
    peer: { id: string; name: string; designation?: string },
    callType: CallType,
  ) => Promise<void>;
  acceptCall: () => Promise<void>;
  rejectCall: () => void;
  endCall: () => void;
  toggleMic: () => void;
  toggleCamera: () => void;
  broadcastChatMessage: (msg: TeamMessage, groupMembers?: string[]) => void;
  subscribeChatMessages: (cb: (msg: TeamMessage) => void) => () => void;
  registerGroupMembers: (roomId: string, memberIds: string[]) => void;
  broadcastGroupSync: () => void;
  subscribeGroupSync: (cb: () => void) => () => void;
  sendTyping: (roomId: string, isTyping: boolean) => void;
  markMessagesSeen: (roomId: string, msgIds: string[]) => void;
  unreadByRoom: Record<string, number>;
  totalUnread: number;
  markRoomRead: (roomId: string) => void;
  setActiveRoomId: (roomId: string | null) => void;
}

const TeamCommsContext = createContext<TeamCommsContextValue | null>(null);

export function useTeamComms() {
  const ctx = useContext(TeamCommsContext);
  if (!ctx) throw new Error("useTeamComms must be used inside TeamCommsProvider");
  return ctx;
}

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export function TeamCommsProvider({
  userId,
  selfId,
  selfName,
  selfRole,
  selfDesignation,
  active,
  children,
}: {
  userId: string | null;
  selfId: string;
  selfName: string;
  selfRole: "admin" | "employee";
  selfDesignation?: string;
  active: boolean;
  children: ReactNode;
}) {
  const [onlineUsers, setOnlineUsers] = useState<Record<string, OnlineTeamMember>>({});
  const [lastSeenUsers, setLastSeenUsers] = useState<Record<string, number>>(() => {
    if (typeof window === "undefined" || !userId) return {};
    try {
      return JSON.parse(localStorage.getItem(`hami_last_seen_${userId}`) || "{}") as Record<
        string,
        number
      >;
    } catch {
      return {};
    }
  });
  const [messageStatusMap, setMessageStatusMap] = useState<Record<string, MsgDeliveryStatus>>({});
  const [typingByRoom, setTypingByRoom] = useState<
    Record<string, Record<string, { name: string; at: number }>>
  >({});
  const [callStatus, setCallStatus] = useState<CallStatus>("idle");
  const [activeCall, setActiveCall] = useState<ActiveCallInfo | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micMuted, setMicMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [callError, setCallError] = useState("");
  const [unreadByRoom, setUnreadByRoom] = useState<Record<string, number>>({});

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const incomingOfferRef = useRef<RTCSessionDescriptionInit | null>(null);
  const activeCallRef = useRef<ActiveCallInfo | null>(null);
  const callStatusRef = useRef<CallStatus>("idle");
  const chatListenersRef = useRef<Set<(msg: TeamMessage) => void>>(new Set());
  const groupSyncListenersRef = useRef<Set<() => void>>(new Set());
  const groupMembersMapRef = useRef<Record<string, string[]>>({});
  const activeRoomRef = useRef<string | null>(null);
  const ringtoneTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const getAudioCtx = useCallback((): AudioContext | null => {
    if (typeof window === "undefined") return null;
    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === "closed") {
        const Ctx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!Ctx) return null;
        audioCtxRef.current = new Ctx();
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  }, []);

  // Unlock AudioContext on first user interaction so background notifications play reliably
  useEffect(() => {
    if (typeof window === "undefined") return;
    const unlock = () => {
      const ctx = getAudioCtx();
      if (ctx && ctx.state === "suspended") {
        void ctx.resume().catch(() => {});
      }
    };
    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    window.addEventListener("touchstart", unlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
      window.removeEventListener("touchstart", unlock);
    };
  }, [getAudioCtx]);

  activeCallRef.current = activeCall;
  callStatusRef.current = callStatus;

  const selfRef = useRef({ selfId, selfName, selfRole, selfDesignation });
  selfRef.current = { selfId, selfName, selfRole, selfDesignation };

  const stopRingtone = useCallback(() => {
    if (ringtoneTimerRef.current) {
      clearInterval(ringtoneTimerRef.current);
      ringtoneTimerRef.current = null;
    }
  }, []);

  const playTone = useCallback(
    (notes: Array<{ freq: number; delay: number; dur: number }>, volume = 0.18) => {
      const ctx = getAudioCtx();
      if (!ctx) return;
      const run = () => {
        try {
          const base = ctx.currentTime;
          for (const n of notes) {
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = "sine";
            osc.frequency.setValueAtTime(n.freq, base + n.delay);
            gain.gain.setValueAtTime(0.001, base + n.delay);
            gain.gain.exponentialRampToValueAtTime(volume, base + n.delay + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.001, base + n.delay + n.dur);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(base + n.delay);
            osc.stop(base + n.delay + n.dur + 0.02);
          }
        } catch {
          // ignore
        }
      };
      if (ctx.state === "suspended") {
        void ctx.resume().then(run).catch(() => {});
      } else {
        run();
      }
    },
    [getAudioCtx],
  );

  const playRingBurst = useCallback(() => {
    playTone(
      [
        { freq: 659.25, delay: 0, dur: 0.18 },
        { freq: 880, delay: 0.18, dur: 0.28 },
      ],
      0.18,
    );
  }, [playTone]);

  const startRingtone = useCallback(() => {
    stopRingtone();
    playRingBurst();
    ringtoneTimerRef.current = setInterval(playRingBurst, 2000);
  }, [playRingBurst, stopRingtone]);

  const cleanupCall = useCallback(() => {
    stopRingtone();
    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.close();
      } catch {
        // ignore
      }
      pcRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    pendingIceRef.current = [];
    incomingOfferRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
    setMicMuted(false);
    setCamOff(false);
    setActiveCall(null);
    setCallStatus("idle");
  }, [stopRingtone]);

  const sendSignal = useCallback((event: string, payload: Record<string, unknown>) => {
    if (!channelRef.current) return;
    void channelRef.current.send({
      type: "broadcast",
      event,
      payload,
    });
  }, []);

  const createPeerConnection = useCallback(
    (callId: string, peerId: string) => {
      const pc = new RTCPeerConnection(ICE_SERVERS);
      const remote = new MediaStream();
      setRemoteStream(remote);

      pc.ontrack = (e) => {
        e.streams[0]?.getTracks().forEach((track) => {
          remote.addTrack(track);
        });
      };

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          sendSignal("call:ice", {
            callId,
            fromId: selfRef.current.selfId,
            toId: peerId,
            candidate: e.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          stopRingtone();
          setCallStatus("connected");
          setActiveCall((prev) => (prev ? { ...prev, startedAt: prev.startedAt || Date.now() } : prev));
        } else if (
          pc.connectionState === "failed" ||
          pc.connectionState === "closed" ||
          pc.connectionState === "disconnected"
        ) {
          cleanupCall();
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [cleanupCall, sendSignal, stopRingtone],
  );

  // Connect to tenant Realtime channel for Presence, Chat Broadcast & Call Signaling.
  // Only depends on [active, userId] so profile metadata hydration (selfName/selfDesignation)
  // never tears down and re-creates the channel mid-flight.
  useEffect(() => {
    if (!active || !userId) {
      setOnlineUsers({});
      return;
    }

    let cancelled = false;
    const channelName = `team-comms-${PROJECT_ID}-${userId}`;
    let activeChannel: ReturnType<typeof supabase.channel> | null = null;

    const init = async () => {
      try {
        // Ensure any previous channel with the same topic is fully removed before attaching listeners
        const existing = supabase.getChannels().find((c) => c.topic === `realtime:${channelName}`);
        if (existing) {
          try {
            await supabase.removeChannel(existing);
          } catch {
            // ignore
          }
        }
        if (cancelled) return;

        const channel = supabase.channel(channelName, {
          config: { presence: { key: selfRef.current.selfId } },
        });
        if (channel.state === "joined" || channel.state === "joining") {
          channelRef.current = channel;
          return;
        }
        activeChannel = channel;

    const syncPresence = () => {
      const state = channel.presenceState<OnlineTeamMember>();
      const next: Record<string, OnlineTeamMember> = {};
      const now = Date.now();
      const seenUpdates: Record<string, number> = {};
      for (const [key, presences] of Object.entries(state)) {
        const latest = [...presences].sort((a, b) => (b.onlineAt || 0) - (a.onlineAt || 0))[0];
        if (latest) {
          const id = latest.id || key;
          next[id] = { ...latest, id };
          seenUpdates[id] = now;
        }
      }
      setOnlineUsers(next);
      if (Object.keys(seenUpdates).length > 0) {
        setLastSeenUsers((prev) => {
          const merged = { ...prev, ...seenUpdates };
          try {
            localStorage.setItem(`hami_last_seen_${userId}`, JSON.stringify(merged));
          } catch {}
          return merged;
        });
      }
    };

    const playMsgChime = (soft = false) => {
      playTone(
        soft
          ? [{ freq: 987.77, delay: 0, dur: 0.14 }]
          : [
              { freq: 880, delay: 0, dur: 0.14 },
              { freq: 1174.66, delay: 0.11, dur: 0.22 },
            ],
        soft ? 0.08 : 0.18,
      );
    };

    channel
      .on("presence", { event: "sync" }, syncPresence)
      .on("presence", { event: "leave" }, ({ key, leftPresences }) => {
        const leftId = (leftPresences?.[0] as OnlineTeamMember | undefined)?.id || key;
        if (!leftId) return;
        const now = Date.now();
        setLastSeenUsers((prev) => {
          const merged = { ...prev, [leftId]: now };
          try {
            localStorage.setItem(`hami_last_seen_${userId}`, JSON.stringify(merged));
          } catch {}
          return merged;
        });
      })
      .on("broadcast", { event: "chat:msg" }, ({ payload }) => {
        const msg = payload?.message as TeamMessage | undefined;
        if (!msg) return;
        const payloadMembers = Array.isArray(payload?.groupMembers)
          ? (payload.groupMembers as string[])
          : groupMembersMapRef.current[msg.room_id];
        if (payloadMembers && msg.room_id.startsWith("grp:")) {
          groupMembersMapRef.current[msg.room_id] = payloadMembers;
        }
        // Strict privacy: ignore DMs or private groups the current user is not part of
        if (!isParticipantInRoom(msg.room_id, selfRef.current.selfId, payloadMembers)) {
          return;
        }
        chatListenersRef.current.forEach((cb) => cb(msg));
        if (msg.sender_id !== selfRef.current.selfId) {
          const isViewing =
            activeRoomRef.current === msg.room_id &&
            typeof document !== "undefined" &&
            !document.hidden;
          sendSignal("chat:ack", {
            roomId: msg.room_id,
            msgIds: [msg.id],
            status: isViewing ? "seen" : "delivered",
            byId: selfRef.current.selfId,
          });
          if (isViewing) {
            playMsgChime(true);
          } else {
            setUnreadByRoom((prev) => ({
              ...prev,
              [msg.room_id]: (prev[msg.room_id] ?? 0) + 1,
            }));
            playMsgChime(false);
            if (typeof window !== "undefined") {
              void import("sonner").then(({ toast }) => {
                toast(`💬 ${msg.sender_name}`, {
                  description: msg.body.slice(0, 90),
                  duration: 5000,
                  action: {
                    label: "खोल्नुहोस्",
                    onClick: () => {
                      window.location.href = "/chat";
                    },
                  },
                });
              });
            }
            if (
              typeof Notification !== "undefined" &&
              Notification.permission === "granted" &&
              document.hidden
            ) {
              try {
                new Notification(`💬 ${msg.sender_name}`, { body: msg.body.slice(0, 120) });
              } catch {}
            }
          }
        }
      })
      .on("broadcast", { event: "group:sync" }, () => {
        groupSyncListenersRef.current.forEach((cb) => cb());
      })
      .on("broadcast", { event: "chat:ack" }, ({ payload }) => {
        if (!payload || payload.byId === selfRef.current.selfId) return;
        const rId = String(payload.roomId || "");
        if (rId && !isParticipantInRoom(rId, selfRef.current.selfId, groupMembersMapRef.current[rId])) {
          return;
        }
        const ids = Array.isArray(payload.msgIds) ? (payload.msgIds as string[]) : [];
        const status = payload.status === "seen" ? "seen" : "delivered";
        if (ids.length === 0) return;
        setMessageStatusMap((prev) => {
          const next = { ...prev };
          for (const id of ids) {
            if (next[id] !== "seen") next[id] = status;
          }
          return next;
        });
      })
      .on("broadcast", { event: "chat:typing" }, ({ payload }) => {
        if (!payload || payload.fromId === selfRef.current.selfId) return;
        const rId = String(payload.roomId || "");
        const fId = String(payload.fromId || "");
        const fName = String(payload.fromName || "सहकर्मी");
        if (!rId || !fId) return;
        if (!isParticipantInRoom(rId, selfRef.current.selfId, groupMembersMapRef.current[rId])) {
          return;
        }
        setTypingByRoom((prev) => {
          const roomMap = { ...(prev[rId] ?? {}) };
          if (payload.isTyping) {
            roomMap[fId] = { name: fName, at: Date.now() };
          } else {
            delete roomMap[fId];
          }
          return { ...prev, [rId]: roomMap };
        });
      })
      .on("broadcast", { event: "call:offer" }, ({ payload }) => {
        if (!payload || payload.toId !== selfRef.current.selfId) return;
        if (callStatusRef.current !== "idle") {
          sendSignal("call:reject", {
            callId: payload.callId,
            fromId: selfRef.current.selfId,
            toId: payload.fromId,
            reason: "busy",
          });
          return;
        }
        incomingOfferRef.current = payload.sdp as RTCSessionDescriptionInit;
        pendingIceRef.current = [];
        setCallError("");
        setActiveCall({
          callId: String(payload.callId),
          peerId: String(payload.fromId),
          peerName: String(payload.fromName || "सहकर्मी"),
          peerDesignation: payload.fromDesignation ? String(payload.fromDesignation) : undefined,
          callType: payload.callType === "video" ? "video" : "audio",
        });
        setCallStatus("incoming");
        startRingtone();
      })
      .on("broadcast", { event: "call:answer" }, async ({ payload }) => {
        if (!payload || payload.toId !== selfRef.current.selfId) return;
        const cur = activeCallRef.current;
        if (!cur || cur.callId !== payload.callId || !pcRef.current) return;
        try {
          await pcRef.current.setRemoteDescription(
            new RTCSessionDescription(payload.sdp as RTCSessionDescriptionInit),
          );
          for (const cand of pendingIceRef.current) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(cand));
          }
          pendingIceRef.current = [];
          setCallStatus("connected");
          setActiveCall((prev) => (prev ? { ...prev, startedAt: Date.now() } : prev));
        } catch {
          setCallError("कल जडान हुन सकेन।");
          cleanupCall();
        }
      })
      .on("broadcast", { event: "call:ice" }, async ({ payload }) => {
        if (!payload || payload.toId !== selfRef.current.selfId) return;
        const cur = activeCallRef.current;
        if (!cur || cur.callId !== payload.callId) return;
        const cand = payload.candidate as RTCIceCandidateInit;
        if (pcRef.current && pcRef.current.remoteDescription) {
          try {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(cand));
          } catch {
            // ignore stale ICE
          }
        } else {
          pendingIceRef.current.push(cand);
        }
      })
      .on("broadcast", { event: "call:reject" }, ({ payload }) => {
        if (!payload || payload.toId !== selfRef.current.selfId) return;
        const cur = activeCallRef.current;
        if (!cur || cur.callId !== payload.callId) return;
        setCallError(
          payload.reason === "busy"
            ? `${cur.peerName} अर्को कलमा व्यस्त हुनुहुन्छ।`
            : `${cur.peerName} ले कल अस्वीकार गर्नुभयो।`,
        );
        cleanupCall();
      })
      .on("broadcast", { event: "call:end" }, ({ payload }) => {
        if (!payload || payload.toId !== selfRef.current.selfId) return;
        const cur = activeCallRef.current;
        if (!cur || cur.callId !== payload.callId) return;
        cleanupCall();
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED" && !cancelled) {
          void channel.track({
            id: selfRef.current.selfId,
            name: selfRef.current.selfName,
            role: selfRef.current.selfRole,
            designation: selfRef.current.selfDesignation,
            onlineAt: Date.now(),
          });
        }
      });

      channelRef.current = channel;
      } catch (err) {
        console.warn("TeamComms realtime init error:", err);
      }
    };

    void init();

    return () => {
      cancelled = true;
      cleanupCall();
      if (activeChannel) {
        void activeChannel.untrack();
        void supabase.removeChannel(activeChannel);
      }
      channelRef.current = null;
    };
  }, [active, userId, cleanupCall, sendSignal, startRingtone]);

  // Re-track presence metadata whenever selfId / selfName / selfDesignation updates
  useEffect(() => {
    if (!active || !channelRef.current) return;
    if (channelRef.current.state === "joined") {
      void channelRef.current.track({
        id: selfId,
        name: selfName,
        role: selfRole,
        designation: selfDesignation,
        onlineAt: Date.now(),
      });
    }
  }, [active, selfId, selfName, selfRole, selfDesignation]);

  const startCall = useCallback(
    async (peer: { id: string; name: string; designation?: string }, callType: CallType) => {
      if (callStatusRef.current !== "idle") return;
      if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        setCallError("यो ब्राउजरमा माइक्रोफोन/क्यामेरा कल समर्थित छैन।");
        return;
      }
      setCallError("");
      const callId = `call-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: callType === "video",
        });
        localStreamRef.current = stream;
        setLocalStream(stream);
        setActiveCall({
          callId,
          peerId: peer.id,
          peerName: peer.name,
          peerDesignation: peer.designation,
          callType,
        });
        setCallStatus("outgoing");

        const pc = createPeerConnection(callId, peer.id);
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        sendSignal("call:offer", {
          callId,
          fromId: selfRef.current.selfId,
          fromName: selfRef.current.selfName,
          fromDesignation: selfRef.current.selfDesignation,
          toId: peer.id,
          callType,
          sdp: offer,
        });
      } catch (err) {
        cleanupCall();
        setCallError(
          err instanceof Error && /permission|notallowed/i.test(err.message)
            ? "कृपया माइक्रोफोन/क्यामेरा अनुमति (Allow) दिनुहोस्।"
            : "कल सुरु गर्न सकिएन।",
        );
      }
    },
    [cleanupCall, createPeerConnection, sendSignal],
  );

  const acceptCall = useCallback(async () => {
    const cur = activeCallRef.current;
    const offer = incomingOfferRef.current;
    if (!cur || !offer) return;
    stopRingtone();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: cur.callType === "video",
      });
      localStreamRef.current = stream;
      setLocalStream(stream);

      const pc = createPeerConnection(cur.callId, cur.peerId);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      for (const cand of pendingIceRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      }
      pendingIceRef.current = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      sendSignal("call:answer", {
        callId: cur.callId,
        fromId: selfRef.current.selfId,
        toId: cur.peerId,
        sdp: answer,
      });

      setCallStatus("connected");
      setActiveCall((prev) => (prev ? { ...prev, startedAt: Date.now() } : prev));
    } catch {
      setCallError("माइक्रोफोन/क्यामेरा अनुमति नभएकोले कल उठ्न सकेन।");
      sendSignal("call:reject", {
        callId: cur.callId,
        fromId: selfRef.current.selfId,
        toId: cur.peerId,
      });
      cleanupCall();
    }
  }, [cleanupCall, createPeerConnection, sendSignal, stopRingtone]);

  const rejectCall = useCallback(() => {
    const cur = activeCallRef.current;
    if (cur) {
      sendSignal("call:reject", {
        callId: cur.callId,
        fromId: selfRef.current.selfId,
        toId: cur.peerId,
      });
    }
    cleanupCall();
  }, [cleanupCall, sendSignal]);

  const endCall = useCallback(() => {
    const cur = activeCallRef.current;
    if (cur) {
      sendSignal("call:end", {
        callId: cur.callId,
        fromId: selfRef.current.selfId,
        toId: cur.peerId,
      });
    }
    cleanupCall();
  }, [cleanupCall, sendSignal]);

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !micMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setMicMuted(nextMuted);
  }, [micMuted]);

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextOff = !camOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !nextOff;
    });
    setCamOff(nextOff);
  }, [camOff]);

  const broadcastChatMessage = useCallback(
    (msg: TeamMessage, groupMembers?: string[]) => {
      setMessageStatusMap((prev) => ({ ...prev, [msg.id]: prev[msg.id] ?? "sent" }));
      chatListenersRef.current.forEach((cb) => cb(msg));
      sendSignal("chat:msg", { message: msg, groupMembers });
    },
    [sendSignal],
  );

  const registerGroupMembers = useCallback((roomId: string, memberIds: string[]) => {
    groupMembersMapRef.current[roomId] = memberIds;
  }, []);

  const broadcastGroupSync = useCallback(() => {
    groupSyncListenersRef.current.forEach((cb) => cb());
    sendSignal("group:sync", {});
  }, [sendSignal]);

  const subscribeGroupSync = useCallback((cb: () => void) => {
    groupSyncListenersRef.current.add(cb);
    return () => {
      groupSyncListenersRef.current.delete(cb);
    };
  }, []);

  const sendTyping = useCallback(
    (roomId: string, isTyping: boolean) => {
      sendSignal("chat:typing", {
        roomId,
        fromId: selfRef.current.selfId,
        fromName: selfRef.current.selfName,
        isTyping,
      });
    },
    [sendSignal],
  );

  const markMessagesSeen = useCallback(
    (roomId: string, msgIds: string[]) => {
      if (!msgIds.length) return;
      sendSignal("chat:ack", {
        roomId,
        msgIds,
        status: "seen",
        byId: selfRef.current.selfId,
      });
    },
    [sendSignal],
  );

  // Expire stale typing indicators after 4s
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setTypingByRoom((prev) => {
        let changed = false;
        const next: Record<string, Record<string, { name: string; at: number }>> = {};
        for (const [rId, users] of Object.entries(prev)) {
          const kept: Record<string, { name: string; at: number }> = {};
          for (const [uId, info] of Object.entries(users)) {
            if (now - info.at < 4000) kept[uId] = info;
            else changed = true;
          }
          if (Object.keys(kept).length > 0) next[rId] = kept;
        }
        return changed ? next : prev;
      });
    }, 2000);
    return () => clearInterval(timer);
  }, []);

  const subscribeChatMessages = useCallback((cb: (msg: TeamMessage) => void) => {
    chatListenersRef.current.add(cb);
    return () => {
      chatListenersRef.current.delete(cb);
    };
  }, []);

  const markRoomRead = useCallback((roomId: string) => {
    setUnreadByRoom((prev) => {
      if (!prev[roomId]) return prev;
      const next = { ...prev };
      delete next[roomId];
      return next;
    });
  }, []);

  const setActiveRoomId = useCallback(
    (roomId: string | null) => {
      activeRoomRef.current = roomId;
      if (roomId) markRoomRead(roomId);
    },
    [markRoomRead],
  );

  const totalUnread = useMemo(
    () => Object.values(unreadByRoom).reduce((s, n) => s + n, 0),
    [unreadByRoom],
  );

  const value: TeamCommsContextValue = useMemo(
    () => ({
      selfId,
      selfName,
      selfRole,
      onlineUsers,
      lastSeenUsers,
      messageStatusMap,
      typingByRoom,
      callStatus,
      activeCall,
      localStream,
      remoteStream,
      micMuted,
      camOff,
      callError,
      clearCallError: () => setCallError(""),
      startCall,
      acceptCall,
      rejectCall,
      endCall,
      toggleMic,
      toggleCamera,
      broadcastChatMessage,
      subscribeChatMessages,
      registerGroupMembers,
      broadcastGroupSync,
      subscribeGroupSync,
      sendTyping,
      markMessagesSeen,
      unreadByRoom,
      totalUnread,
      markRoomRead,
      setActiveRoomId,
    }),
    [
      selfId,
      selfName,
      selfRole,
      onlineUsers,
      lastSeenUsers,
      messageStatusMap,
      typingByRoom,
      callStatus,
      activeCall,
      localStream,
      remoteStream,
      micMuted,
      camOff,
      callError,
      startCall,
      acceptCall,
      rejectCall,
      endCall,
      toggleMic,
      toggleCamera,
      broadcastChatMessage,
      subscribeChatMessages,
      registerGroupMembers,
      broadcastGroupSync,
      subscribeGroupSync,
      sendTyping,
      markMessagesSeen,
      unreadByRoom,
      totalUnread,
      markRoomRead,
      setActiveRoomId,
    ],
  );

  return <TeamCommsContext.Provider value={value}>{children}</TeamCommsContext.Provider>;
}
