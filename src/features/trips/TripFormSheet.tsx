import { useRef, type ReactNode, type RefObject } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetCloseButton, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useOnlineStatus } from "../../components/resilience/useOnlineStatus";
import { useKeyboardInset } from "../../hooks/useKeyboardInset";

type TripFormSheetProps = {
  title: ReactNode;
  /** The form fields. */
  children: ReactNode;
  /** Shown between the offline line and the server error. */
  notice?: ReactNode;
  serverError: string | null;
  saving: boolean;
  submitLabel: string;
  /** Disables submit beyond saving and offline. */
  submitBlocked?: boolean;
  onSubmit: () => void;
  onClose: () => void;
  returnFocusRef?: RefObject<HTMLElement | null>;
};

/**
 * The frame of the create and edit trip sheets: full width from the bottom, over the Trips pane, below the status bar.
 * It cannot be dismissed while saving. Mount it only while open.
 */
export function TripFormSheet({
  title,
  children,
  notice,
  serverError,
  saving,
  submitLabel,
  submitBlocked,
  onSubmit,
  onClose,
  returnFocusRef,
}: TripFormSheetProps) {
  const online = useOnlineStatus();
  const sheetRef = useRef<HTMLDivElement>(null);
  const keyboardInset = useKeyboardInset();
  return (
    <Sheet open onOpenChange={(open) => (open || saving ? undefined : onClose())}>
      {/* Focus lands on the sheet, not a field, so no keyboard pops up on open. */}
      <SheetContent
        ref={sheetRef}
        side="bottom"
        nestedDialog
        initialFocus={sheetRef}
        finalFocus={returnFocusRef}
        // `cn` keeps the last `max-h`, so this replaces the bottom sheet's 85dvh.
        className="max-h-[calc(100dvh-env(safe-area-inset-top)-1rem)]"
      >
        <SheetHeader className="flex-row items-center justify-between">
          <SheetTitle>{title}</SheetTitle>
          <SheetCloseButton />
        </SheetHeader>
        {/* Clear of the home indicator, plus the keyboard so the submit button can scroll above it. */}
        <SheetBody style={{ paddingBottom: `calc(max(1rem, env(safe-area-inset-bottom)) + ${keyboardInset}px)` }}>
          <form
            className="mx-auto grid w-full max-w-md gap-4"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              onSubmit();
            }}
          >
            {children}
            {!online ? <p className="text-xs text-[var(--ink-3)]">You're offline.</p> : null}
            {notice}
            {serverError ? (
              <p role="alert" className="text-xs text-[var(--ink-danger)]">
                {serverError}
              </p>
            ) : null}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" disabled={saving} onClick={onClose}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving || submitBlocked || !online}>
                {submitLabel}
              </Button>
            </div>
          </form>
        </SheetBody>
      </SheetContent>
    </Sheet>
  );
}
