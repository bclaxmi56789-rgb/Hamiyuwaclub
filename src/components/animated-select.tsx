import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";

export interface AnimatedSelectOption {
  value: string;
  label: string;
  group?: string;
}

interface AnimatedSelectProps {
  value: string;
  options: AnimatedSelectOption[];
  onChange: (value: string) => void;
  ariaLabel?: string;
  title?: string;
  className?: string;
}

export function AnimatedSelect({
  value,
  options,
  onChange,
  ariaLabel,
  title,
  className,
}: AnimatedSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative ${className ?? ""}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={title}
        onClick={() => setOpen((o) => !o)}
        className="flex h-8 w-full items-center justify-between gap-2 rounded-lg border bg-background px-2.5 text-xs font-bold text-foreground transition-[background-color,transform] duration-150 ease-out hover:bg-accent/50 active:scale-[0.98] motion-reduce:transition-none motion-reduce:active:scale-100"
      >
        <span className="truncate">{selected?.label ?? ""}</span>
        <ChevronDown
          className={`size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      {open && (
        <div
          role="listbox"
          aria-label={ariaLabel}
          className="absolute right-0 z-50 mt-1.5 w-max min-w-full max-w-[min(90vw,340px)] origin-top animate-in fade-in-0 zoom-in-95 slide-in-from-top-1 rounded-xl border bg-popover p-1 text-xs font-semibold text-popover-foreground shadow-lg duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:animate-none"
        >
          {options.map((option, index) => {
            const prevGroup = index > 0 ? options[index - 1]?.group : undefined;
            const showGroup = option.group && option.group !== prevGroup;
            const active = option.value === value;
            return (
              <div key={option.value}>
                {showGroup && (
                  <div className="px-2 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                    {option.group}
                  </div>
                )}
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left transition-colors duration-100 ${
                    active ? "bg-primary/10 text-primary" : "text-foreground hover:bg-accent"
                  }`}
                >
                  <span className="truncate">{option.label}</span>
                  {active && <Check className="size-3.5 shrink-0" />}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
