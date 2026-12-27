const AGE_UNITS = [
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
] as const;

/** How long ago, in the largest whole unit. `short` abbreviates the unit, for a tile's caption. */
const formatAge = (savedAt: number, now: number, locale: string, style: "long" | "short" = "long") => {
  const elapsed = Math.max(0, now - savedAt);
  const [unit, size] = AGE_UNITS.find(([, length]) => elapsed >= length) ?? (["second", 1000] as const);
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto", style }).format(-Math.floor(elapsed / size), unit);
};

export { formatAge };
