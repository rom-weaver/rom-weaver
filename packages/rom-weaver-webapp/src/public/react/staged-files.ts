import { useEffect } from "react";

/**
 * Which mounted tools hold files the visitor added. The unload guard asks only
 * about some tools; a reload the visitor did not ask for MUST check them all.
 */
const holders = new Set<symbol>();

const hasStagedFiles = () => holders.size > 0;

/** Counts the calling tool as holding files while `active` is true and it stays mounted. */
const useStagedFiles = (active: boolean) => {
  useEffect(() => {
    if (!active) return undefined;
    const holder = Symbol("staged files");
    holders.add(holder);
    return () => {
      holders.delete(holder);
    };
  }, [active]);
};

export { hasStagedFiles, useStagedFiles };
