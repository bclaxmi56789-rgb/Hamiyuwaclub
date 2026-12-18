/**
 * Centralized error formatting and smart retry helpers for mobile & flaky networks.
 * Keeps user-facing error messages in clear Nepali while preserving technical details.
 */

export interface FormattedAppError {
  title: string;
  message: string;
  technical: string;
  isOffline: boolean;
  isAuth: boolean;
  isRetryable: boolean;
}

const HTTP_STATUS_RE = /\b(400|401|403|404|408|409|422|429|500|502|503|504)\b/;

function extractErrorText(error: unknown): string {
  if (!error) return "";
  if (typeof error === "string") return error;
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  if (typeof error === "object") {
    const rec = error as Record<string, unknown>;
    const msg = typeof rec["message"] === "string" ? rec["message"] : "";
    const details = typeof rec["details"] === "string" ? rec["details"] : "";
    const hint = typeof rec["hint"] === "string" ? rec["hint"] : "";
    return [msg, details, hint].filter(Boolean).join(" — ") || JSON.stringify(error);
  }
  return String(error);
}

export function isNonRetryableError(error: unknown): boolean {
  const text = extractErrorText(error).toLowerCase();
  if (!text) return false;
  if (
    text.includes("jwt") ||
    text.includes("unauthorized") ||
    text.includes("forbidden") ||
    text.includes("permission denied") ||
    text.includes("row-level security") ||
    text.includes("duplicate key") ||
    text.includes("unique constraint") ||
    text.includes("violates") ||
    text.includes("invalid input") ||
    text.includes("validation")
  ) {
    return true;
  }
  const match = text.match(HTTP_STATUS_RE);
  if (match) {
    const code = Number(match[1]);
    return code >= 400 && code < 500 && code !== 408 && code !== 429;
  }
  return false;
}

/**
 * Smart TanStack Query retry predicate:
 * - Never retries when browser is offline
 * - Never retries 4xx validation / auth / duplicate-key errors
 * - Retries transient network / 5xx errors up to 2 times
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return false;
  }
  if (isNonRetryableError(error)) {
    return false;
  }
  return failureCount < 2;
}

export function retryDelayWithBackoff(attemptIndex: number): number {
  return Math.min(1000 * 2 ** attemptIndex, 8000);
}

/**
 * Maps raw JS / Supabase / network errors into actionable Nepali messages.
 */
export function formatAppError(error: unknown): FormattedAppError {
  const technical = extractErrorText(error) || "Unknown error";
  const lower = technical.toLowerCase();
  const offline =
    (typeof navigator !== "undefined" && navigator.onLine === false) ||
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network request failed") ||
    lower.includes("load failed") ||
    lower.includes("err_internet_disconnected");

  if (offline) {
    return {
      title: "इन्टरनेट जडान विच्छेद भयो",
      message: "तपाईंको मोबाइलमा इन्टरनेट जडान कमजोर वा बन्द छ। कृपया जडान जाँच गरी पुनः प्रयास गर्नुहोस्।",
      technical,
      isOffline: true,
      isAuth: false,
      isRetryable: true,
    };
  }

  if (
    lower.includes("aborterror") ||
    lower.includes("timed out") ||
    lower.includes("timeout")
  ) {
    return {
      title: "सर्भरबाट प्रतिक्रिया ढिलो भयो",
      message: "नेटवर्क सुस्त भएकाले अनुरोध समयमै पूरा भएन। कृपया एकछिन पछि पुनः प्रयास गर्नुहोस्।",
      technical,
      isOffline: false,
      isAuth: false,
      isRetryable: true,
    };
  }

  if (
    lower.includes("jwt") ||
    lower.includes("session") ||
    lower.includes("unauthorized") ||
    lower.includes("401")
  ) {
    return {
      title: "लगइन सत्र समाप्त भयो",
      message: "सुरक्षाको लागि तपाईंको सत्र समाप्त भएको छ। कृपया पुनः साइन-इन (Sign In) गर्नुहोस्।",
      technical,
      isOffline: false,
      isAuth: true,
      isRetryable: false,
    };
  }

  if (
    lower.includes("forbidden") ||
    lower.includes("permission denied") ||
    lower.includes("row-level security") ||
    lower.includes("403")
  ) {
    return {
      title: "पहुँच अनुमति छैन",
      message: "यो कार्य वा विवरण हेर्न तपाईंको खातालाई अनुमति दिइएको छैन।",
      technical,
      isOffline: false,
      isAuth: true,
      isRetryable: false,
    };
  }

  if (lower.includes("duplicate key") || lower.includes("unique constraint")) {
    return {
      title: "डेटा दोहोरिएको छ",
      message: "यो विवरण वा नम्बर पहिले नै दर्ता भइसकेको छ। कृपया सूची रिफ्रेस गरेर जाँच गर्नुहोस्।",
      technical,
      isOffline: false,
      isAuth: false,
      isRetryable: false,
    };
  }

  if (
    lower.includes("failed to fetch dynamically imported module") ||
    lower.includes("loading chunk") ||
    lower.includes("importing a module script failed")
  ) {
    return {
      title: "नयाँ अपडेट उपलब्ध छ",
      message: "एपको नयाँ संस्करण आएको छ। कृपया पृष्ठ रिफ्रेस (Reload) गर्नुहोस्।",
      technical,
      isOffline: false,
      isAuth: false,
      isRetryable: true,
    };
  }

  return {
    title: "केही प्राविधिक समस्या आयो",
    message: "कृपया पुनः प्रयास गर्नुहोस्। समस्या दोहोरिएमा पेज रिफ्रेस गर्नुहोस्।",
    technical,
    isOffline: false,
    isAuth: false,
    isRetryable: true,
  };
}
