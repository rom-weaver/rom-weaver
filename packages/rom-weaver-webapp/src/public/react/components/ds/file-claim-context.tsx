import { createContext } from "react";

/**
 * Lets the page shell take files that a workflow's main drop zone received, dropped or picked, and
 * ask where they go. It returns true when it took them; the workflow then never sees them.
 */
type ClaimFiles = (files: File[]) => boolean;

const FileClaimContext = createContext<ClaimFiles | null>(null);

export { type ClaimFiles, FileClaimContext };
