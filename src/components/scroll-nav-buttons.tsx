import { useLocation } from "@tanstack/react-router";
import { ArrowUp, ArrowDown } from "lucide-react";

export function ScrollNavigationButtons({
  scrollRef,
}: {
  scrollRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const { pathname } = useLocation();

  // Hide on /chat so it never overlaps the bottom-right Send button
  if (pathname === "/chat") return null;

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (scrollRef?.current) {
      scrollRef.current.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const scrollToBottom = () => {
    const docHeight = Math.max(
      document.body.scrollHeight,
      document.documentElement.scrollHeight,
      window.innerHeight,
    );
    window.scrollTo({ top: docHeight, behavior: "smooth" });
    if (scrollRef?.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: "smooth",
      });
    }
  };

  return (
    <div
      className="no-print fixed bottom-3 right-2.5 z-30 flex flex-col gap-0.5 rounded-full border border-border/70 bg-card/85 p-0.5 shadow-sm backdrop-blur-sm opacity-65 hover:opacity-100 transition-opacity"
      role="group"
      aria-label="पृष्ठ स्क्रोल नेभिगेसन (Page scroll navigation)"
    >
      <button
        type="button"
        onClick={scrollToTop}
        className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground transition-colors active:scale-95"
        aria-label="माथि जानुहोस् (Scroll to top)"
        title="माथि जानुहोस् (Scroll to top)"
      >
        <ArrowUp className="size-3" />
      </button>

      <button
        type="button"
        onClick={scrollToBottom}
        className="flex size-6 items-center justify-center rounded-full bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground transition-colors active:scale-95"
        aria-label="तल जानुहोस् (Scroll to bottom)"
        title="तल जानुहोस् (Scroll to bottom)"
      >
        <ArrowDown className="size-3" />
      </button>
    </div>
  );
}

