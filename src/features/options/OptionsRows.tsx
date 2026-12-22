import {
  ChevronRight,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

export function OptionsSection({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-3">
      <h3 className="font-[var(--font-mono)] text-[11px] font-semibold uppercase text-[var(--ink-3)]">
        {label}
      </h3>
      <div className="grid gap-3">{children}</div>
    </section>
  );
}

export function OptionsGroup({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-xl border border-[var(--line-soft)] bg-[var(--bg-card)] shadow-sm divide-y divide-[var(--line-soft)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function OptionsIcon({
  icon: Icon,
  danger = false,
}: {
  icon: LucideIcon;
  danger?: boolean;
}) {
  return (
    <div
      className={cn(
        "grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--meter-track)] text-[var(--ink-2)]",
        danger && "bg-[var(--bg-danger)] text-[var(--ink-danger)]",
      )}
    >
      <Icon className="h-5 w-5" aria-hidden />
    </div>
  );
}

export function OptionsSwitch({
  checked,
}: {
  checked: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative h-7 w-12 shrink-0 rounded-full transition-colors",
        checked ? "bg-[var(--ink-1)]" : "bg-[var(--meter-track)]",
      )}
    >
      <span
        className={cn(
          "absolute top-1 h-5 w-5 rounded-full bg-[var(--bg-card)] shadow-sm transition-transform",
          checked ? "translate-x-6" : "translate-x-1",
        )}
      />
    </span>
  );
}

export function OptionsSwitchRow({
  icon,
  title,
  detail,
  checked,
  onChange,
}: {
  icon?: LucideIcon;
  title: string;
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void | Promise<void>;
}) {
  return (
    <label className="flex min-h-16 cursor-pointer items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-[var(--meter-track)]/40 sm:px-5">
      {icon ? <OptionsIcon icon={icon} /> : null}
      <span className="min-w-0 flex-1">
        <span className="block text-base font-medium text-[var(--ink-1)]">{title}</span>
        {detail ? <span className="block text-sm text-[var(--ink-3)]">{detail}</span> : null}
      </span>
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => {
          void onChange(event.target.checked);
        }}
        className="sr-only"
      />
      <OptionsSwitch checked={checked} />
    </label>
  );
}

export function OptionsSegmentedControl({
  value,
  options,
  onChange,
}: {
  value: string;
  options: Array<{ value: string; label: string; icon?: LucideIcon }>;
  onChange: (value: string) => void;
}) {
  return (
    <div
      className="grid gap-1 rounded-xl border border-[var(--line-soft)] bg-[var(--meter-track)] p-1"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option) => {
        const Icon = option.icon;
        const active = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => onChange(option.value)}
            className={cn(
              "flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-all",
              active
                ? "bg-[var(--ink-1)] text-[var(--bg-paper)] shadow-sm"
                : "text-[var(--ink-2)] hover:bg-[var(--bg-card)]",
            )}
          >
            {Icon ? <Icon className="h-4 w-4" aria-hidden /> : null}
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function InfoRow({
  icon: Icon,
  title,
  detail,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
}) {
  return (
    <div className="flex min-h-16 items-center gap-4 px-4 py-3 sm:px-5">
      <OptionsIcon icon={Icon} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-base font-medium text-[var(--ink-1)]">{title}</p>
        {detail ? <p className="text-sm text-[var(--ink-3)]">{detail}</p> : null}
      </div>
    </div>
  );
}

export function OptionsRow({
  icon: Icon,
  title,
  detail,
  danger = false,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  detail?: string;
  danger?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-16 w-full items-center gap-4 px-4 py-3 text-left transition-colors hover:bg-[var(--meter-track)]/40 sm:px-5",
        danger && "bg-[var(--bg-danger)] text-[var(--ink-danger)] hover:bg-[var(--bg-danger)]",
      )}
    >
      <OptionsIcon icon={Icon} danger={danger} />
      <div className="min-w-0 flex-1">
        <p className={cn("text-base font-medium text-[var(--ink-1)]", danger && "text-[var(--ink-danger)]")}>{title}</p>
        {detail ? <p className={cn("text-sm text-[var(--ink-3)]", danger && "text-[var(--ink-danger)]")}>{detail}</p> : null}
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-[var(--ink-3)]" aria-hidden />
    </button>
  );
}
