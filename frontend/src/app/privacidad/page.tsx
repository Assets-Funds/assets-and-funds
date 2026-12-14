import { LegalPage } from "@/components/finance/legal-page";

const SECTIONS = [
  "controller",
  "collected",
  "purpose",
  "sharing",
  "security",
  "cookies",
  "retention",
  "rights",
] as const;

/** Privacy policy. Public: it is linked from the sign-in page. */
export default function PrivacyPage(): Promise<React.JSX.Element> {
  return LegalPage({ ns: "policy", sections: SECTIONS });
}
