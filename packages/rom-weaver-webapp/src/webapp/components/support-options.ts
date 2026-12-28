import { Coffee, HeartHandshake, type LucideIcon, Star } from "lucide-react";
import type { MessageId } from "../../presentation/localization/catalog.ts";
import { GITHUB_URL, KOFI_URL, SPONSORS_URL } from "../project-links.ts";

type SupportOptionId = "kofi" | "sponsors" | "star";

type SupportOption = { href: string; icon: LucideIcon; id: SupportOptionId; label: MessageId; note: MessageId };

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
};

const PROMPT_OPTIONS = [star, coffee];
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
