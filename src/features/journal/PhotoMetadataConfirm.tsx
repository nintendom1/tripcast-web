import { ConfirmModal } from "../../components/ui/ConfirmModal";
import { formatCoordinate } from "@/lib/utils";

type Coordinate = { lat: number; lon: number };

/** A photo's date or location waiting for the Traveler to accept it over the current value. */
export type PendingPhotoMetadata =
  | { type: "date"; newValue: string; oldValue: string }
  /** `oldValue` is text when there is no current location. */
  | { type: "gps"; newValue: Coordinate; oldValue: Coordinate | string };

function MetadataValue({ value }: { value: Coordinate | string | undefined }) {
  if (typeof value === "string") return value;
  return (
    <>
      {formatCoordinate(value?.lat ?? 0)},<br />
      {formatCoordinate(value?.lon ?? 0)}
    </>
  );
}

type PhotoMetadataConfirmProps = {
  /** `null` keeps the dialog closed. */
  pending: PendingPhotoMetadata | null;
  onCancel: () => void;
  onConfirm: () => void;
};

export function PhotoMetadataConfirm({ pending, onCancel, onConfirm }: PhotoMetadataConfirmProps) {
  return (
    <ConfirmModal
      open={pending !== null}
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
      title={pending?.type === "date" ? "Update date/time?" : "Update location?"}
      description={
        <div className="space-y-3">
          <p>Use the metadata from the photo instead of the current value?</p>
          <div className="grid grid-cols-2 gap-4 rounded-lg bg-[var(--bg-paper-2)] p-3 text-xs">
            <div className="space-y-1">
              <span className="font-bold uppercase tracking-wider text-[var(--ink-3)]">Current</span>
              <div className="font-mono text-[var(--ink-1)]">
                <MetadataValue value={pending?.oldValue} />
              </div>
            </div>
            <div className="space-y-1">
              <span className="font-bold uppercase tracking-wider text-[var(--flag)]">Photo</span>
              <div className="font-mono text-[var(--ink-1)]">
                <MetadataValue value={pending?.newValue} />
              </div>
            </div>
          </div>
        </div>
      }
      confirmLabel="Update"
      onConfirm={onConfirm}
    />
  );
}
