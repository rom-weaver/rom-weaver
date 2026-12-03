import { Coffee, HeartHandshake, type LucideIcon, Star } from "lucide-react";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { GITHUB_URL, KOFI_URL, SPONSORS_URL } from "../project-links.ts";

type SupportOptionId = "kofi" | "sponsors" | "star";

type SupportOption = { href: string; icon: LucideIcon; id: SupportOptionId; label: MessageId; note: MessageId };

/** Ways to support the project, in display order; the first is the highlighted one. */
const SUPPORT_OPTIONS: readonly SupportOption[] = [
  { href: KOFI_URL, icon: Coffee, id: "kofi", label: "ui.support.coffee", note: "ui.support.kofiNote" },
  {
    href: SPONSORS_URL,
    icon: HeartHandshake,
    id: "sponsors",
    label: "ui.support.sponsor",
    note: "ui.support.sponsorNote",
  },
  { href: GITHUB_URL, icon: Star, id: "star", label: "ui.support.star", note: "ui.support.starNote" },
];

export type { SupportOptionId };
export { SUPPORT_OPTIONS };
