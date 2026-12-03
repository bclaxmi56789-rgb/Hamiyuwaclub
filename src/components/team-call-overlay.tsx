import { useEffect, useRef, useState } from "react";
import { useTeamComms } from "@/lib/team-comms";
import { Button } from "@/components/ui/button";
import {
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  AlertTriangle,
  X,
} from "lucide-react";

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(totalSec / 60)).padStart(2, "0");
  const s = String(totalSec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

export function TeamCallOverlay() {
  const {
    callStatus,
    activeCall,
    localStream,
    remoteStream,
    micMuted,
    camOff,
    callError,
    clearCallError,
    acceptCall,
    rejectCall,
    endCall,
    toggleMic,
    toggleCamera,
  } = useTeamComms();

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream;
    }
  }, [remoteStream]);

  useEffect(() => {
    if (callStatus !== "connected" || !activeCall?.startedAt) {
      setElapsedMs(0);
      return;
    }
    const tick = () => setElapsedMs(Date.now() - (activeCall.startedAt || Date.now()));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [callStatus, activeCall?.startedAt]);

  return (
    <>
      {/* Hidden audio element for voice calls */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Error Toast */}
      {callError && callStatus === "idle" && (
        <div className="fixed bottom-4 right-4 z-[70] flex max-w-sm items-center gap-2.5 rounded-xl border border-destructive/40 bg-card p-3.5 text-xs font-semibold text-destructive shadow-xl">
          <AlertTriangle className="size-4 shrink-0" />
          <span className="flex-1">{callError}</span>
          <button
            type="button"
            onClick={clearCallError}
            className="rounded p-1 hover:bg-muted"
            aria-label="Close"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Incoming Call Modal */}
      {callStatus === "incoming" && activeCall && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xs rounded-2xl border bg-card p-6 text-center shadow-2xl animate-in zoom-in-95">
            <div className="mx-auto mb-3 flex size-16 items-center justify-center rounded-full bg-success/15 text-success ring-4 ring-success/20 animate-pulse">
              {activeCall.callType === "video" ? (
                <Video className="size-7" />
              ) : (
                <Phone className="size-7" />
              )}
            </div>
            <div className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {activeCall.callType === "video" ? "भिडियो कल आउँदैछ…" : "अडियो कल आउँदैछ…"}
            </div>
            <h3 className="mt-1 text-xl font-black text-foreground">{activeCall.peerName}</h3>
            {activeCall.peerDesignation && (
              <p className="text-xs text-muted-foreground">{activeCall.peerDesignation}</p>
            )}
            <div className="mt-6 flex items-center justify-center gap-4">
              <Button
                type="button"
                variant="destructive"
                size="lg"
                onClick={rejectCall}
                className="rounded-full px-5 gap-2 font-bold"
              >
                <PhoneOff className="size-4" />
                <span>काट्नुहोस्</span>
              </Button>
              <Button
                type="button"
                size="lg"
                onClick={() => void acceptCall()}
                className="rounded-full bg-success hover:bg-success/90 text-success-foreground px-5 gap-2 font-bold"
              >
                <Phone className="size-4" />
                <span>उठाउनुहोस्</span>
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Outgoing / Active Call Overlay */}
      {(callStatus === "outgoing" || callStatus === "connected") && activeCall && (
        <div className="fixed bottom-4 right-4 z-[80] w-[calc(100vw-2rem)] max-w-sm overflow-hidden rounded-2xl border bg-slate-950 text-white shadow-2xl">
          {activeCall.callType === "video" ? (
            <div className="relative aspect-video bg-slate-900">
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className="h-full w-full object-cover"
              />
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className="absolute bottom-2 right-2 h-20 w-28 rounded-lg border border-white/20 bg-black object-cover shadow-md"
              />
              <div className="absolute left-3 top-2.5 rounded-full bg-black/60 px-2.5 py-0.5 text-[11px] font-bold">
                {activeCall.peerName} ·{" "}
                {callStatus === "outgoing" ? "घण्टी जाँदैछ…" : formatElapsed(elapsedMs)}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 p-4">
              <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary/20 text-primary-foreground font-black text-lg border border-white/15">
                {activeCall.peerName.slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate font-extrabold text-sm">{activeCall.peerName}</div>
                <div className="text-xs text-slate-300 font-mono">
                  {callStatus === "outgoing"
                    ? "घण्टी जाँदैछ (Calling)…"
                    : `जडान भएको · ${formatElapsed(elapsedMs)}`}
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center justify-center gap-3 border-t border-white/10 bg-slate-900/90 px-4 py-3">
            <Button
              type="button"
              size="icon"
              variant="secondary"
              onClick={toggleMic}
              className={`rounded-full size-10 ${micMuted ? "bg-amber-500 text-black hover:bg-amber-400" : ""}`}
              title={micMuted ? "Unmute" : "Mute"}
            >
              {micMuted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </Button>

            {activeCall.callType === "video" && (
              <Button
                type="button"
                size="icon"
                variant="secondary"
                onClick={toggleCamera}
                className={`rounded-full size-10 ${camOff ? "bg-amber-500 text-black hover:bg-amber-400" : ""}`}
                title={camOff ? "Turn Camera On" : "Turn Camera Off"}
              >
                {camOff ? <VideoOff className="size-4" /> : <Video className="size-4" />}
              </Button>
            )}

            <Button
              type="button"
              size="icon"
              variant="destructive"
              onClick={endCall}
              className="rounded-full size-10 px-6 w-auto gap-1.5 font-bold"
              title="End Call"
            >
              <PhoneOff className="size-4" />
              <span className="text-xs">बन्द</span>
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
