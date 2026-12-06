import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useAppState } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { recordPublicVisitorEntry } from "@/lib/workspace.functions";
import { todayBS, np } from "@/lib/receipt-rules";
import {
  CalendarDays,
  Car,
  CheckCircle2,
  Clock,
  MapPin,
  QrCode,
  UserCheck,
  UserPlus,
  AlertTriangle,
} from "lucide-react";

type VisitorGateSearch = {
  org?: string | undefined;
  name?: string | undefined;
};

export const Route = createFileRoute("/visitor-gate")({
  validateSearch: (search: Record<string, unknown>): VisitorGateSearch => ({
    org: typeof search["org"] === "string" ? search["org"] : undefined,
    name: typeof search["name"] === "string" ? search["name"] : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Visitor Gate Check-In — आगन्तुक दर्ता" },
      {
        name: "description",
        content: "Public Gate QR Visitor Registration — Name, automated Date & Time, Purpose, People, and Vehicle details.",
      },
    ],
  }),
  component: VisitorGatePage,
});

const VISITOR_PLACES = [
  { value: "Office", label: "Office (कार्यालय)" },
  { value: "Club", label: "Club (क्लब)" },
  { value: "Farm", label: "Farm (फार्म)" },
] as const;

const VISITOR_PURPOSES = [
  "भेटघाट (Meeting)",
  "सोधपुछ (Inquiry)",
  "सामान डेलिभरी (Delivery)",
  "आधिकारिक काम (Official)",
] as const;

const VEHICLE_TYPES = [
  "बाइक / स्कुटर",
  "कार / जीप",
  "भ्यान / पिकअप",
  "ट्र्याक्टर / ट्रक",
  "साइकल",
  "अन्य",
] as const;

function VisitorGatePage() {
  const search = Route.useSearch();
  const { signedIn } = useAppState();
  const recordPublicVisitorFn = useServerFn(recordPublicVisitorEntry);

  const orgId = search.org?.trim() || "";
  const orgName = search.name?.trim() || "हामी युवा क्लब";
  const today = todayBS();

  const [nowTime, setNowTime] = useState<Date>(() => new Date());
  const [visitorName, setVisitorName] = useState("");
  const [place, setPlace] = useState("Office");
  const [customPlace, setCustomPlace] = useState("");
  const [purpose, setPurpose] = useState("");
  const [numPeople, setNumPeople] = useState("1");
  const [hasVehicle, setHasVehicle] = useState(false);
  const [vehicleType, setVehicleType] = useState("");
  const [vehicleNumber, setVehicleNumber] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState<{
    visitor_name: string;
    date_bs: string;
    visited_at: string;
    place: string;
    purpose: string;
    num_people: number;
    has_vehicle: boolean;
    vehicle_type: string;
    vehicle_number: string;
  } | null>(null);

  useEffect(() => {
    const timer = setInterval(() => setNowTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!orgId) {
      setError("संस्थाको QR कोड अमान्य छ। कृपया गेटमा रहेको सही QR पुनः स्क्यान गर्नुहोस्।");
      return;
    }
    if (!visitorName.trim()) {
      setError("कृपया आफ्नो पूरा नाम (Name) लेख्नुहोस्।");
      return;
    }
    if (!purpose.trim()) {
      setError("कृपया आउनुको उद्देश्य (Purpose) लेख्नुहोस्।");
      return;
    }
    const count = Math.max(1, parseInt(numPeople, 10) || 1);
    if (hasVehicle) {
      if (!vehicleType.trim()) {
        setError("कृपया सवारीको प्रकार (Vehicle Type) छान्नुहोस्।");
        return;
      }
      if (!vehicleNumber.trim()) {
        setError("कृपया सवारी नं. (Vehicle Number) लेख्नुहोस्।");
        return;
      }
    }

    const activePlace = (place === "__custom__" ? customPlace.trim() : place) || "Office";
    if (place === "__custom__" && !customPlace.trim()) {
      setError("कृपया स्थान (Place) लेख्नुहोस्।");
      return;
    }

    setSaving(true);
    try {
      const saved = await recordPublicVisitorFn({
        data: {
          owner_id: orgId,
          date_bs: today,
          visitor_name: visitorName.trim(),
          purpose: purpose.trim(),
          num_people: count,
          has_vehicle: hasVehicle,
          vehicle_type: hasVehicle ? vehicleType.trim() : "",
          vehicle_number: hasVehicle ? vehicleNumber.trim() : "",
          place: activePlace,
        },
      });
      setSubmitted({
        visitor_name: saved.visitor_name,
        date_bs: saved.date_bs,
        visited_at: saved.visited_at,
        place: saved.place || activePlace,
        purpose: purpose.trim(),
        num_people: count,
        has_vehicle: hasVehicle,
        vehicle_type: hasVehicle ? vehicleType.trim() : "",
        vehicle_number: hasVehicle ? vehicleNumber.trim() : "",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "आगन्तुक दर्ता सुरक्षित हुन सकेन।");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-muted/30 px-4 py-6 sm:py-10">
      <div className="mx-auto max-w-lg space-y-4">
        {/* If an already signed-in employee opens the Gate QR with phone camera, offer 1-tap switch */}
        {signedIn && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-xs">
            <span className="font-bold text-primary flex items-center gap-1.5">
              <UserCheck className="size-4 shrink-0" />
              तपाईं कर्मचारी एपमा लग-इन हुनुहुन्छ
            </span>
            <Button asChild size="sm" className="h-7 text-xs font-extrabold">
              <Link to="/attendance" search={{ gate: "1" }}>
                कर्मचारी हाजिरी (IN / OUT) →
              </Link>
            </Button>
          </div>
        )}

        {/* Header Card */}
        <div className="rounded-2xl border bg-card p-5 shadow-sm text-center space-y-2">
          <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <QrCode className="size-6" />
          </div>
          <h1 className="text-xl font-black text-foreground">{orgName}</h1>
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            आगन्तुक दर्ता (Gate Visitor Check-In)
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Badge variant="outline" className="gap-1 font-bold">
              <CalendarDays className="size-3.5 text-primary" />
              मिति (Auto): {np(today)}
            </Badge>
            <Badge variant="outline" className="gap-1 font-mono font-bold text-primary">
              <Clock className="size-3.5" />
              समय (Auto):{" "}
              {nowTime.toLocaleTimeString("en-US", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
                hour12: true,
              })}
            </Badge>
          </div>
        </div>

        {!orgId ? (
          <div className="rounded-2xl border border-destructive/40 bg-destructive/10 p-5 text-center text-sm text-destructive space-y-2">
            <AlertTriangle className="size-8 mx-auto" />
            <div className="font-bold">संस्थाको QR कोड फेला परेन</div>
            <p className="text-xs">
              कृपया कार्यालयको गेटमा रहेको आधिकारिक QR कोड पुनः स्क्यान गर्नुहोस्।
            </p>
          </div>
        ) : submitted ? (
          <div className="rounded-2xl border border-success/40 bg-card p-6 shadow-sm space-y-4">
            <div className="flex items-center gap-3 text-success">
              <CheckCircle2 className="size-8 shrink-0" />
              <div>
                <h2 className="text-lg font-black">आगन्तुक दर्ता सफल भयो ✓</h2>
                <p className="text-xs text-muted-foreground">
                  तपाईंको विवरण सुरक्षित गरिएको छ। धन्यवाद!
                </p>
              </div>
            </div>

            <div className="rounded-xl border bg-muted/40 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">नाम (Name):</span>
                <span className="font-black">{submitted.visitor_name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">मिति (Date):</span>
                <span className="font-bold">{np(submitted.date_bs)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">समय (Time):</span>
                <span className="font-mono font-bold text-primary">
                  {new Date(submitted.visited_at).toLocaleTimeString("en-US", {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                    hour12: true,
                  })}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">स्थान (Place):</span>
                <span className="font-bold">{submitted.place}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">उद्देश्य (Purpose):</span>
                <span className="font-semibold">{submitted.purpose}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">संख्या (People):</span>
                <span className="font-bold">{np(submitted.num_people)} जना</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">सवारी (Vehicle):</span>
                <span className="font-semibold">
                  {submitted.has_vehicle
                    ? `${submitted.vehicle_type} (${submitted.vehicle_number})`
                    : "छैन (No)"}
                </span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              className="w-full font-bold"
              onClick={() => {
                setSubmitted(null);
                setVisitorName("");
                setPlace("Office");
                setCustomPlace("");
                setPurpose("");
                setNumPeople("1");
                setHasVehicle(false);
                setVehicleType("");
                setVehicleNumber("");
              }}
            >
              अर्को आगन्तुक दर्ता गर्नुहोस्
            </Button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="rounded-2xl border bg-card p-5 shadow-sm space-y-4">
            <div>
              <label className="block text-xs font-bold mb-1.5">
                तपाईंको पूरा नाम (Visitor Name) *
              </label>
              <Input
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                placeholder="नाम लेख्नुहोस्..."
                disabled={saving}
                autoFocus
              />
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold mb-1.5">
                <MapPin className="size-3.5 text-primary" />
                भेट्ने स्थान (Place) *
              </label>
              <div className="flex flex-wrap gap-1.5">
                {VISITOR_PLACES.map((p) => (
                  <Button
                    key={p.value}
                    type="button"
                    size="sm"
                    variant={place === p.value ? "default" : "outline"}
                    onClick={() => setPlace(p.value)}
                    className="h-8 text-xs font-bold"
                  >
                    {p.label}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant={place === "__custom__" ? "default" : "outline"}
                  onClick={() => setPlace("__custom__")}
                  className="h-8 text-xs font-bold"
                >
                  अन्य (Other)
                </Button>
              </div>
              {place === "__custom__" && (
                <Input
                  className="mt-2"
                  value={customPlace}
                  onChange={(e) => setCustomPlace(e.target.value)}
                  placeholder="स्थानको नाम लेख्नुहोस्..."
                  disabled={saving}
                  maxLength={80}
                />
              )}
            </div>

            <div>
              <label className="block text-xs font-bold mb-1.5">
                आउनुको उद्देश्य (Purpose) *
              </label>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {VISITOR_PURPOSES.map((p) => (
                  <Button
                    key={p}
                    type="button"
                    size="sm"
                    variant={purpose === p ? "default" : "outline"}
                    onClick={() => setPurpose(p)}
                    className="h-7 text-xs font-semibold"
                  >
                    {p}
                  </Button>
                ))}
              </div>
              <Input
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="उद्देश्य / भेट्नुपर्ने व्यक्ति..."
                disabled={saving}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-bold mb-1.5">
                  मानिसको संख्या (No. of People) *
                </label>
                <Input
                  type="number"
                  min={1}
                  max={500}
                  value={numPeople}
                  onChange={(e) => setNumPeople(e.target.value)}
                  disabled={saving}
                />
              </div>

              <div>
                <label className="block text-xs font-bold mb-1.5">
                  सवारी साधन छ? (Vehicle?)
                </label>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={!hasVehicle ? "default" : "outline"}
                    onClick={() => setHasVehicle(false)}
                    className="flex-1 font-bold"
                  >
                    छैन (No)
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={hasVehicle ? "default" : "outline"}
                    onClick={() => setHasVehicle(true)}
                    className="flex-1 gap-1.5 font-bold"
                  >
                    <Car className="size-4" />
                    <span>छ (Yes)</span>
                  </Button>
                </div>
              </div>
            </div>

            {hasVehicle && (
              <div className="rounded-xl border bg-muted/30 p-3.5 space-y-3">
                <div className="text-xs font-bold text-primary flex items-center gap-1.5">
                  <Car className="size-4" /> सवारी साधनको विवरण (Vehicle Details)
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {VEHICLE_TYPES.map((vt) => (
                    <Button
                      key={vt}
                      type="button"
                      size="sm"
                      variant={vehicleType === vt ? "default" : "outline"}
                      onClick={() => setVehicleType(vt)}
                      className="h-7 text-xs font-semibold"
                    >
                      {vt}
                    </Button>
                  ))}
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-xs font-bold mb-1">
                      सवारीको प्रकार (Type) *
                    </label>
                    <Input
                      value={vehicleType}
                      onChange={(e) => setVehicleType(e.target.value)}
                      placeholder="बाइक, कार..."
                      disabled={saving}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold mb-1">
                      सवारी नं. (Number) *
                    </label>
                    <Input
                      value={vehicleNumber}
                      onChange={(e) => setVehicleNumber(e.target.value)}
                      placeholder="उदा: प्र १-०२-०४५ प १२३४"
                      disabled={saving}
                    />
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs font-semibold text-destructive">
                {error}
              </div>
            )}

            <Button type="submit" disabled={saving} className="w-full h-11 gap-2 font-extrabold">
              <UserPlus className="size-5" />
              <span>{saving ? "दर्ता हुँदैछ..." : "आगन्तुक दर्ता गर्नुहोस् (Submit)"}</span>
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}
