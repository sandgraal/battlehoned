"use client";

/** A row of view switches: the panels stay in the page, and all but one are hidden by their owner. */
export function ViewTabs<K extends string>({
  label,
  tabs,
  value,
  onChange,
  testId,
}: {
  label: string;
  tabs: readonly { key: K; label: string; count?: number }[];
  value: K;
  onChange: (key: K) => void;
  testId: string;
}) {
  return (
    <div className="view-tabs" role="group" aria-label={label} data-testid={testId}>
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          aria-pressed={t.key === value}
          data-testid={`${testId}-${t.key}`}
          onClick={() => {
            onChange(t.key);
          }}
        >
          {t.label}
          {t.count !== undefined ? <span className="view-count">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
