import { createContext, type ReactNode } from "react";

/** A page's own introduction, shown below the empty hero's help row. */
const HeroDetailsContext = createContext<ReactNode>(null);

export { HeroDetailsContext };
