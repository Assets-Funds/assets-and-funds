import type { Metadata } from "next";
import { pageTitle } from "@/lib/page-title";
import { LegalPage } from "@/components/finance/legal-page";

const SECTIONS = [
  "purpose",
  "notAdvice",
  "data",
  "thirdParties",
  "accuracy",
  "liability",
  "changes",
] as const;

export function generateMetadata(): Promise<Metadata> {
  return pageTitle("terms");
}

/** Terms and conditions of use. Public: it is linked from the sign-in page. */
export default function TermsPage(): Promise<React.JSX.Element> {
  return LegalPage({ ns: "terms", sections: SECTIONS });
}
