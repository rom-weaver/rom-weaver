import { createContext } from "react";

/**
 * Lets the page shell claim files dropped or picked on a workflow's main drop zone. The shell then
 * asks where they go. It returns true when it took them; the workflow then never sees them.
 */
type ClaimFiles = (files: File[]) => boolean;

const FileClaimContext = createContext<ClaimFiles | null>(null);

export { type ClaimFiles, FileClaimContext };
