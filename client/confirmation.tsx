import { type ReactNode, useEffect, useRef, useState } from "react";
import type { TextInput } from "react-native";
import type { Confirmed } from "../shared/contracts";
import { useKept } from "./kept";
import { Field, type Styles } from "./kit";
import { useWords } from "./messages";
import { readTime, writeTime } from "./text";

/** What says that the client agreed: who, when, and where that can be checked. `shown` is whether the fields are on the screen, `onEdit` hears of every change. `read` answers null, with the first field that lacks something in focus, until all is there. */
export function useConfirmation(styles: Styles, draftKey: string, shown: boolean, onEdit?: () => void): { fields: ReactNode; clear(): void; read(focus?: boolean): Confirmed | null } {
  const { t } = useWords();
  const [by, setBy] = useKept(`${draftKey}by`, "");
  // The time first shown stays, however long the draft waits.
  const [at, setAt] = useKept(shown ? `${draftKey}at` : "not shown", writeTime(new Date()));
  useEffect(() => {
    if (shown) setAt((now) => now);
  }, [shown, setAt]);
  const [evidence, setEvidence] = useKept(`${draftKey}evidence`, "");
  const [checked, setChecked] = useState(false);
  const [byRef, atRef, evidenceRef] = [useRef<TextInput>(null), useRef<TextInput>(null), useRef<TextInput>(null)];

  const time = readTime(at);
  const late = time !== null && time.getTime() > Date.now();
  const complete = Boolean(by.trim() && time && !late && evidence.trim());
  const read = (focus = true) => {
    setChecked(true);
    if (complete && time) return { by: by.trim(), at: time.toISOString(), evidence: evidence.trim() };
    if (focus) (!by.trim() ? byRef : !time || late ? atRef : evidenceRef).current?.focus();
    return null;
  };
  const clear = () => {
    setBy("");
    setAt(writeTime(new Date()));
    setEvidence("");
    setChecked(false);
  };
  const edit = (set: (text: string) => void) => (text: string) => {
    set(text);
    onEdit?.();
  };
  const fields = (
    <>
      <Field styles={styles} single inputRef={byRef} label={t("confirm.by")} value={by} onChange={edit(setBy)} maxLength={255} error={checked && !by.trim() ? t("confirm.needBy") : null} />
      <Field styles={styles} single inputRef={atRef} label={t("confirm.at")} value={at} onChange={edit(setAt)} placeholder="2026-01-31 09:30" error={checked && (!time || late) ? t(late ? "confirm.late" : "confirm.needAt") : null} />
      <Field
        styles={styles}
        single
        inputRef={evidenceRef}
        label={t("confirm.evidence")}
        value={evidence}
        onChange={edit(setEvidence)}
        maxLength={2000}
        hint={t("confirm.evidenceHint")}
        error={checked && !evidence.trim() ? t("confirm.needEvidence") : null}
      />
    </>
  );
  return { fields, clear, read };
}
