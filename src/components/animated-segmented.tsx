import type { ReactNode } from "react";

export interface AnimatedSegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  title?: string;
  activeClass?: string;
}

interface AnimatedSegmentedProps<T extends string> {
  value: T;
  options: AnimatedSegmentOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function AnimatedSegmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
}: AnimatedSegmentedProps<T>) {
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`relative inline-flex max-w-full rounded-xl border bg-muted/60 p-1 text-xs font-bold ${className ?? ""}`}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-1 left-1 rounded-lg bg-background shadow-sm ring-1 ring-foreground/5 transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
        style={{
          width: `calc((100% - 0.5rem) / ${options.length})`,
          transform: `translateX(${activeIndex * 100}%)`,
        }}
      />
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={active}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={`relative z-10 flex flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg px-2.5 py-1 transition-[color,transform] duration-150 ease-out active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 ${
              active
                ? (option.activeClass ?? "text-foreground")
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
