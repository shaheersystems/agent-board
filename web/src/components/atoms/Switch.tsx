"use client";

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`group/switch relative h-[22px] w-[38px] shrink-0 touch-manipulation rounded-full
        transition-[background-color,box-shadow] duration-[180ms] ease-[cubic-bezier(0.23,1,0.32,1)]
        ${checked ? "bg-accent shadow-[inset_0_1px_1px_rgba(0,0,0,0.12)]" : "bg-line-strong hover:bg-ink-3/50"}`}
    >
      <span
        aria-hidden="true"
        className="absolute top-[2px] left-[2px] size-[18px] rounded-full bg-white
          shadow-[0_1px_2px_rgba(0,0,0,0.22)] transition-transform duration-[200ms]
          ease-[cubic-bezier(0.23,1,0.32,1)] group-active/switch:scale-[0.92]"
        style={{
          transform: checked ? "translateX(16px)" : "translateX(0)",
        }}
      />
    </button>
  );
}
