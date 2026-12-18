import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { formatAppError } from "@/lib/error-handling";
import { reportLovableError } from "@/lib/lovable-error-reporting";

interface SectionErrorBoundaryProps {
  children: ReactNode;
  sectionName?: string;
  onReset?: () => void;
}

interface SectionErrorBoundaryState {
  error: Error | null;
}

/**
 * Local Error Boundary for heavy UI sections (maps, charts, drawers).
 * Keeps the rest of the page usable and offers a clean Nepali retry action.
 */
export class SectionErrorBoundary extends Component<
  SectionErrorBoundaryProps,
  SectionErrorBoundaryState
> {
  override state: SectionErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): SectionErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`[SectionErrorBoundary:${this.props.sectionName ?? "section"}]`, error, info);
    reportLovableError(error, {
      boundary: "section_error_boundary",
      section: this.props.sectionName ?? "unknown",
    });
  }

  private handleReset = () => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  override render() {
    if (!this.state.error) {
      return this.props.children;
    }

    const formatted = formatAppError(this.state.error);
    return (
      <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-foreground">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="font-bold text-destructive">
              {this.props.sectionName ? `${this.props.sectionName}: ` : ""}
              {formatted.title}
            </div>
            <p className="text-xs text-muted-foreground">{formatted.message}</p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={this.handleReset}
                className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90"
              >
                <RotateCcw className="size-3.5" />
                पुनः प्रयास गर्नुहोस्
              </button>
            </div>
            <details className="pt-1">
              <summary className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground">
                प्राविधिक विवरण
              </summary>
              <pre className="mt-1 max-h-28 overflow-auto rounded bg-background/80 p-2 font-mono text-[10px] text-destructive whitespace-pre-wrap break-all">
                {formatted.technical}
              </pre>
            </details>
          </div>
        </div>
      </div>
    );
  }
}
