import * as React from "react";
import { Dialog } from "@base-ui/react/dialog";
import { ChevronLeft, X } from "lucide-react";
import { cn } from "@/lib/utils";

const DEBUG_CHIP_SELECTOR = "[data-debug-chip]";
const REACTION_TRAY_SELECTOR = "[data-reaction-tray]";
const NESTED_DIALOG_SELECTOR = "[data-sheet-nested-dialog]";

type SheetProps = React.ComponentPropsWithoutRef<typeof Dialog.Root>;

function matchesSelector(event: Event, selector: string) {
  const target = event.target;
  const relatedTarget = event instanceof FocusEvent ? event.relatedTarget : null;

  return (
    (target instanceof Element && target.closest(selector) !== null) ||
    (relatedTarget instanceof Element && relatedTarget.closest(selector) !== null)
  );
}

/**
 * The event happened in a nested dialog that is not this sheet's own. A `SheetContent` with `nestedDialog` stamps
 * its popup and backdrop with its sheet's id, so a press on its own backdrop still closes it.
 */
function inOtherNestedDialog(event: Event, sheetId: string) {
  const relatedTarget = event instanceof FocusEvent ? event.relatedTarget : null;
  return [event.target, relatedTarget].some((node) => {
    const nested = node instanceof Element ? node.closest(NESTED_DIALOG_SELECTOR) : null;
    return nested !== null && nested.getAttribute("data-sheet-nested-dialog") !== sheetId;
  });
}

const SheetIdContext = React.createContext<string | undefined>(undefined);

const Sheet = ({ onOpenChange, ...props }: SheetProps) => {
  const sheetId = React.useId();
  return (
    <SheetIdContext.Provider value={sheetId}>
      <Dialog.Root
        onOpenChange={(open, eventDetails) => {
          if (
            !open &&
            (eventDetails.reason === "outside-press" || eventDetails.reason === "focus-out") &&
            (matchesSelector(eventDetails.event, DEBUG_CHIP_SELECTOR) ||
              matchesSelector(eventDetails.event, REACTION_TRAY_SELECTOR) ||
              inOtherNestedDialog(eventDetails.event, sheetId))
          ) {
            eventDetails.cancel();
            return;
          }

          onOpenChange?.(open, eventDetails);
        }}
        {...props}
      />
    </SheetIdContext.Provider>
  );
};

const SheetTrigger = Dialog.Trigger;
const SheetClose = Dialog.Close;
const SheetPortal = Dialog.Portal;

const SheetBackdrop = React.forwardRef<
  HTMLDivElement,
  React.ComponentPropsWithoutRef<typeof Dialog.Backdrop>
>(({ className, ...props }, ref) => (
  <Dialog.Backdrop
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-black/40 transition-opacity duration-300 ease-out",
      "data-[ending-style]:opacity-0 data-[starting-style]:opacity-0",
      className,
    )}
    {...props}
  />
));
SheetBackdrop.displayName = "SheetBackdrop";

interface SheetContentProps extends React.ComponentPropsWithoutRef<typeof Dialog.Popup> {
  side?: "top" | "right" | "bottom" | "left";
  showBackdrop?: boolean;
  /**
   * Non-modal map-adjacent sheets: lowers z-index to z-10 (below the Dock at z-20). Bottom sheets already stop
   * above the Dock via `--dock-clearance` (see `.sheet-bottom`), so no extra bottom padding is needed.
   * Use on all bottom sheets with modal={false} showBackdrop={false}.
   */
  mapAdjacent?: boolean;
  /**
   * A dialog opened over a non-modal sheet it does not belong to (beside it in the React tree): marks the popup AND
   * its backdrop with `data-sheet-nested-dialog`, so a press on either does not also close that sheet. The mark
   * carries this sheet's id, so a press on its own backdrop still closes this one.
   */
  nestedDialog?: boolean;
}

const SheetContent = React.forwardRef<HTMLDivElement, SheetContentProps>(
  (
    { side = "right", showBackdrop = true, mapAdjacent = false, nestedDialog = false, className, children, ...props },
    ref,
  ) => {
    const sheetId = React.useContext(SheetIdContext);
    const nestedMark = nestedDialog ? (sheetId ?? "") : undefined;
    return (
      <SheetPortal>
        {showBackdrop ? (
          <SheetBackdrop
            data-sheet-nested-dialog={nestedMark}
            className={side === "bottom" ? "sheet-backdrop-bottom" : undefined}
          />
        ) : null}
        <Dialog.Popup
          ref={ref}
          data-sheet-nested-dialog={nestedMark}
          data-fold-segment={side === "bottom" ? "sheet-bottom" : side === "top" ? "sheet-top" : "sheet-side"}
          className={cn(
            "fixed z-50 flex flex-col bg-background shadow-xl",
            mapAdjacent && "z-[10]",
            side === "bottom" &&
              "sheet-bottom inset-x-0 bottom-0 rounded-t-xl border-t transition-transform duration-[340ms] ease-[cubic-bezier(0.22,0.9,0.3,1.05)] data-[ending-style]:translate-y-full data-[starting-style]:translate-y-full",
            side === "top" &&
              "inset-x-0 top-0 max-h-[85dvh] pl-[var(--safe-left)] pr-[var(--safe-right)] rounded-b-xl border-b transition-transform duration-200 ease-out data-[ending-style]:-translate-y-full data-[starting-style]:-translate-y-full",
            side === "left" &&
              "inset-y-0 left-[var(--safe-left)] h-full w-3/4 max-w-sm border-r transition-transform duration-200 ease-out data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full",
            side === "right" &&
              "inset-y-0 right-[var(--safe-right)] h-full w-3/4 max-w-sm border-l transition-transform duration-200 ease-out data-[ending-style]:translate-x-full data-[starting-style]:translate-x-full",
            className,
          )}
          {...props}
        >
          {children}
        </Dialog.Popup>
      </SheetPortal>
    );
  },
);
SheetContent.displayName = "SheetContent";

const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex flex-col space-y-1.5 p-4", className)} {...props} />
);
SheetHeader.displayName = "SheetHeader";

const SheetFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn("flex flex-col-reverse gap-2 p-4 pt-0 sm:flex-row sm:justify-end", className)}
    {...props}
  />
);
SheetFooter.displayName = "SheetFooter";

const SheetTitle = React.forwardRef<
  HTMLHeadingElement,
  React.ComponentPropsWithoutRef<typeof Dialog.Title>
>(({ className, ...props }, ref) => (
  <Dialog.Title
    ref={ref}
    className={cn("text-lg font-semibold text-foreground", className)}
    {...props}
  />
));
SheetTitle.displayName = "SheetTitle";

const SheetDescription = React.forwardRef<
  HTMLParagraphElement,
  React.ComponentPropsWithoutRef<typeof Dialog.Description>
>(({ className, ...props }, ref) => (
  <Dialog.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
));
SheetDescription.displayName = "SheetDescription";

interface SheetBackButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {}

const SheetBackButton = React.forwardRef<HTMLButtonElement, SheetBackButtonProps>(
  ({ className, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-label="Back"
      className={cn(
        "flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-1)] transition-colors hover:bg-[var(--meter-track)]",
        className,
      )}
      {...props}
    >
      <ChevronLeft className="h-5 w-5" aria-hidden="true" />
    </button>
  ),
);
SheetBackButton.displayName = "SheetBackButton";

interface SheetCloseButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {}

const SheetCloseButton = React.forwardRef<HTMLButtonElement, SheetCloseButtonProps>(
  ({ className, ...props }, ref) => (
    <Dialog.Close
      ref={ref}
      aria-label="Close"
      className={cn(
        "flex h-8 w-8 items-center justify-center rounded-full text-[var(--ink-1)] transition-colors hover:bg-[var(--meter-track)]",
        className,
      )}
      {...props}
    >
      <X className="h-4 w-4" aria-hidden="true" />
    </Dialog.Close>
  ),
);
SheetCloseButton.displayName = "SheetCloseButton";

interface SheetTabsProps extends React.HTMLAttributes<HTMLDivElement> {}

const SheetTabs = ({ className, ...props }: SheetTabsProps) => (
  <div
    role="tablist"
    className={cn(
      "flex gap-1 overflow-x-auto border-b border-[var(--line-soft)] px-4 pb-2",
      className,
    )}
    {...props}
  />
);
SheetTabs.displayName = "SheetTabs";

interface SheetTabProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
}

const SheetTab = React.forwardRef<HTMLButtonElement, SheetTabProps>(
  ({ className, active = false, ...props }, ref) => (
    <button
      ref={ref}
      type="button"
      role="tab"
      aria-selected={active}
      className={cn(
        "shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
        active
          ? "bg-[var(--ink-1)] text-[var(--ink-on-dark)]"
          : "text-[var(--ink-2)] hover:bg-[var(--meter-track)]",
        className,
      )}
      {...props}
    />
  ),
);
SheetTab.displayName = "SheetTab";

const SheetBody = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div className={cn("flex-1 overflow-y-auto p-4", className)} {...props} />
);
SheetBody.displayName = "SheetBody";

interface SheetAccentRailProps extends React.HTMLAttributes<HTMLDivElement> {
  color?: string;
}

const SheetAccentRail = ({ color, className, style, ...props }: SheetAccentRailProps) => (
  <div
    aria-hidden="true"
    className={cn("absolute left-0 right-0 top-0 h-1 rounded-t-xl", className)}
    style={color ? { background: color, ...style } : style}
    {...props}
  />
);
SheetAccentRail.displayName = "SheetAccentRail";

interface SheetGradientHeaderProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Personality accent color: drives the 1px top rail. */
  color: string;
  /** Personality tinted background: top of the 180deg gradient that fades to paper. */
  bg: string;
}

/**
 * Standard sheet header chrome shared across every bottom sheet: a 1px colored
 * accent rail plus a header bar whose background fades from the personality tint
 * to `--bg-paper`. Render header content (title, actions) as children.
 */
const SheetGradientHeader = ({
  color,
  bg,
  className,
  style,
  children,
  ...props
}: SheetGradientHeaderProps) => (
  <>
    <SheetAccentRail color={color} />
    <div
      className={cn(
        "flex items-start justify-between gap-2 border-b border-[var(--line-soft)] px-4 pb-3 pt-2",
        className,
      )}
      style={{ background: `linear-gradient(180deg, ${bg} 0%, var(--bg-paper) 100%)`, ...style }}
      {...props}
    >
      {children}
    </div>
  </>
);
SheetGradientHeader.displayName = "SheetGradientHeader";

export {
  Sheet,
  SheetPortal,
  SheetBackdrop,
  SheetTrigger,
  SheetClose,
  SheetContent,
  SheetHeader,
  SheetFooter,
  SheetTitle,
  SheetDescription,
  SheetBackButton,
  SheetCloseButton,
  SheetTabs,
  SheetTab,
  SheetBody,
  SheetAccentRail,
  SheetGradientHeader,
};
