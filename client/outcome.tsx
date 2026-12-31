import type { Ref } from "react";
import type { TextInput } from "react-native";
import { Field, type Styles } from "./kit";
import { useWords } from "./messages";

/** What the submitter will read once the ticket is done. */
export function OutcomeField(props: { styles: Styles; value: string; onChange(value: string): void; error?: string | null; inputRef?: Ref<TextInput>; disabled?: boolean }) {
  const { t } = useWords();
  return <Field {...props} markdown label={t("outcome.label")} hint={t("outcome.hint")} maxLength={2_000} />;
}
