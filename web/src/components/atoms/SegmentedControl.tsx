"use client";

/** Segmented control — equal-width segments, sliding thumb on compositor transform. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  className = "",
}: {
  options: readonly T[];
  value: T;
  onChange: (v: T) => void;
  label?: string;
  className?: string;
}) {
  const index = Math.max(0, options.indexOf(value));
  return (
    <div
      className={`relative inline-grid h-8 select-none rounded-full bg-inset p-0.5 shadow-hairline ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
      role="tablist"
      aria-label={label}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0.5 rounded-full bg-surface shadow-btn
          transition-transform duration-[200ms] ease-[cubic-bezier(0.23,1,0.32,1)]"
        style={{
          width: `calc((100% - 4px) / ${options.length})`,
          left: 2,
          transform: `translateX(${index * 100}%)`,
        }}
      />
      {options.map((opt) => {
        const active = opt === value;
        return (
          <button
            key={opt}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(opt)}
            className={`relative z-10 touch-manipulation truncate rounded-full px-3 text-[12.5px] font-medium
              transition-colors duration-150
              ${active ? "text-ink" : "text-ink-3 hover:text-ink-2"}`}
          >
            {opt}
          </button>
        );
      })}
    </div>
  );
}
