import { useRpc } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Text, type TextInput, View } from "react-native";
import { type Confirmed, type Ticket, confirmTicket, plain } from "../shared/contracts";
import { useConfirmation } from "./confirmation";
import { forget, keep, useKept } from "./kept";
import { Button, Field, Problem, type Styles } from "./kit";
import { useWords } from "./messages";

/** Records that the client agreed to a ticket's text, or to another that takes its place. */
export function ConfirmModal(props: { styles: Styles; server: string; ticket: Ticket; onClose(): void; onDone(): void }) {
  const { styles, server, ticket } = props;
  const { t, problem } = useWords();
  const toast = useToast();
  // The version it was opened on: with another recorded since, the server refuses this one.
  const [last] = useState(ticket.confirmation?.version ?? 0);
  const draftKey = `confirm:${server}#${ticket.id}:`;
  // A draft is of the text it was begun on, whichever field was filled in: another version recorded since
  // must not slip in under what the user has written of the old one.
  const [touched, setTouched] = useKept(`${draftKey}touched`, false);
  useState(() => {
    if (touched) return;
    forget(draftKey);
    keep(`${draftKey}base`, last);
    keep(`${draftKey}title`, ticket.title);
    keep(`${draftKey}content`, ticket.content);
  });
  const [base, setBase] = useKept(`${draftKey}base`, last);
  const [title, setTitle] = useKept(`${draftKey}title`, ticket.title);
  const [content, setContent] = useKept(`${draftKey}content`, ticket.content);
  const [checked, setChecked] = useState(false);
  const titleRef = useRef<TextInput>(null);
  const contentRef = useRef<TextInput>(null);
  const confirmation = useConfirmation(styles, draftKey, true, () => setTouched(true));
  const run = useRpc(confirmTicket);
  const send = useMutation({
    mutationFn: (confirmed: Confirmed) => run({ server, id: ticket.id, version: last + 1, confirmation: confirmed, title: title.trim(), content: content.trim() }),
    onSuccess: () => {
      forget(draftKey);
      toast.show(t("done.confirmed", { id: ticket.id }), { variant: "success" });
      props.onDone();
    },
  });
  const write = (set: (text: string) => void) => (text: string) => {
    set(text);
    setTouched(true);
  };
  const submit = () => {
    setChecked(true);
    const confirmed = confirmation.read();
    if (!confirmed) return;
    if (title.trim() && content.trim()) return send.mutate(confirmed);
    (title.trim() ? contentRef : titleRef).current?.focus();
  };
  const begun = ["working", "review", "accepted"].includes(ticket.status) && (plain(title) !== plain(ticket.title) || plain(content) !== plain(ticket.content));
  return (
    <Modal title={t("confirm.title", { id: ticket.id })} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        {base === last ? null : (
          <View style={styles.section}>
            <Text style={styles.warning}>{t("confirm.outdated", { version: last })}</Text>
            <View style={styles.row}>
              <Button
                styles={styles}
                label={t("confirm.useCurrent")}
                onPress={() => {
                  setTitle(ticket.title);
                  setContent(ticket.content);
                  setBase(last);
                  confirmation.clear();
                  setTouched(false);
                }}
              />
            </View>
          </View>
        )}
        {confirmation.fields}
        <Field styles={styles} single inputRef={titleRef} label={t("create.name")} value={title} onChange={write(setTitle)} maxLength={255} error={checked && !title.trim() ? t("create.needName") : null} />
        <Field markdown styles={styles} inputRef={contentRef} label={t("create.content")} value={content} onChange={write(setContent)} hint={t("confirm.contentHint")} error={checked && !content.trim() ? t("create.needContent") : null} />
        {begun ? <Text style={styles.warning}>{t("confirm.stops")}</Text> : null}
        <Problem styles={styles} text={send.error ? problem(send.error) : null} />
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={send.isPending ? t("sending") : t("confirm.record")} disabled={send.isPending} onPress={submit} />
          <Button
            styles={styles}
            label={t("cancel")}
            onPress={() => {
              forget(draftKey);
              props.onClose();
            }}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}
