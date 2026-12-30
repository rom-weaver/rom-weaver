const TAB_STEPS: Record<string, number> = { ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1 };

/** The tab that a key selects in a tab list with a roving focus; undefined for a key that moves nothing. */
const nextTab = <Tab>(key: string, tabs: readonly Tab[], tab: Tab): Tab | undefined => {
  const step = TAB_STEPS[key];
  if (step) return tabs.at((tabs.indexOf(tab) + step) % tabs.length);
  if (key === "Home") return tabs[0];
  return key === "End" ? tabs.at(-1) : undefined;
};

export { nextTab };
