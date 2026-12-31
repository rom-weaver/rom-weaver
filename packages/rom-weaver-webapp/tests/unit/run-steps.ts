import { configureLogger } from "../../src/lib/logging.ts";

/** Collects the run steps logged from now on. Callers MUST call the returned stop. */
export const recordRunSteps = () => {
  const steps: string[] = [];
  configureLogger({
    level: "info",
    sink: ({ message, namespace }) => {
      if (namespace === "run") steps.push(message);
    },
  });
  return { steps, stop: () => configureLogger({ level: "warn", sink: null }) };
};
