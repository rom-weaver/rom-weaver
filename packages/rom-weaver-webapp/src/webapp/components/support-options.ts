import { Coffee, HeartHandshake, type LucideIcon, Star } from "lucide-react";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { GITHUB_URL, KOFI_URL, SPONSORS_URL } from "../project-links.ts";

type SupportOptionId = "kofi" | "sponsors" | "star";

type SupportOption = {
  href: string;
  icon: LucideIcon;
  id: SupportOptionId;
  label: MessageId;
  note: MessageId;
  shortLabel?: MessageId;
};

const star: SupportOption = {
  href: GITHUB_URL,
  icon: Star,
  id: "star",
  label: "ui.support.star",
  note: "ui.support.starNote",
};
const coffee: SupportOption = {
  href: KOFI_URL,
  icon: Coffee,
  id: "kofi",
  label: "ui.support.coffee",
  note: "ui.support.kofiNote",
  shortLabel: "ui.support.coffeeShort",
};

/** Options for the success prompt, in display order. The first option is primary. */
const PROMPT_OPTIONS = [star, coffee];
/** Options for the Support dialog, in display order. The first option is featured. */
const SUPPORT_OPTIONS: readonly SupportOption[] = [
  coffee,
  {
    href: SPONSORS_URL,
    icon: HeartHandshake,
    id: "sponsors",
    label: "ui.support.sponsor",
    note: "ui.support.sponsorNote",
  },
  star,
];

export type { SupportOptionId };
export { PROMPT_OPTIONS, SUPPORT_OPTIONS };
