import { AlertTriangle } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { ApiError } from "@/lib/api/errors";

/** Screen state for a failed backend call: says what failed, in the user's language, without raw details. */
export async function ApiErrorState({
  error,
}: {
  error: ApiError;
}): Promise<React.JSX.Element> {
  const t = await getTranslations("apiError");
  const info = error.info;
  const message =
    info.kind === "network"
      ? t("network")
      : info.kind === "invalid-response"
        ? t("invalidResponse")
        : t(`problem.${info.code}`);
  return (
    <Alert role="alert" variant="destructive">
      <AlertTriangle aria-hidden />
      <AlertTitle>{t("title")}</AlertTitle>
      <AlertDescription>
        {message} {t("retry")}
      </AlertDescription>
    </Alert>
  );
}
