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

/** Terms and conditions of use. Public: it is linked from the sign-in page. */
export default function TermsPage(): Promise<React.JSX.Element> {
  return LegalPage({ ns: "terms", sections: SECTIONS });
}
