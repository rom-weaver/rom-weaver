import { createContext } from "react";

type SendTarget = "patcher" | "save-editor" | "test";

type SendFiles = {
  /** Apply adds to the files it holds, so a patch is only tried while it holds none. */
  applyIsFree: boolean;
  send: (view: SendTarget, files: File[]) => void;
};

/** Set by the app shell. Without it, as in an embedded form, no tool link shows. */
const SendFilesContext = createContext<SendFiles | null>(null);

export { type SendFiles, SendFilesContext, type SendTarget };
