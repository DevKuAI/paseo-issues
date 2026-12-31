import { useRpc } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { View } from "react-native";
import { PRIORITIES, TYPES, type Ticket, sortTicket } from "../shared/contracts";
import { forget, useKept } from "./kept";
import { Button, Options, Problem, type Styles } from "./kit";
import { useWords } from "./messages";

/** Changes what kind of ticket it is and how urgent. Only what the user picked is sent. */
export function SortModal(props: { styles: Styles; server: string; ticket: Ticket; onClose(): void; onDone(): void }) {
  const { styles, server, ticket } = props;
  const { t, word, problem } = useWords();
  const toast = useToast();
  const draft = `sort:${server}#${ticket.id}:`;
  const [set, setSet] = useKept<{ type?: (typeof TYPES)[number]; priority?: (typeof PRIORITIES)[number] }>(draft, {});
  const run = useRpc(sortTicket);
  const save = useMutation({
    mutationFn: () => run({ server, id: ticket.id, ...set }),
    onSuccess: () => {
      forget(draft);
      toast.show(t("done.sorted", { id: ticket.id }), { variant: "success" });
      props.onDone();
    },
  });
  const close = () => {
    forget(draft);
    props.onClose();
  };
  const same = (set.type ?? ticket.type) === ticket.type && (set.priority ?? ticket.priority) === ticket.priority;
  return (
    <Modal title={`${t("sort.title")} · #${ticket.id}`} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        <Options styles={styles} label={t("create.type")} value={set.type ?? ticket.type} options={TYPES.map((value) => ({ value, label: word("type", value) }))} onChange={(type) => setSet((now) => ({ ...now, type: type as (typeof TYPES)[number] }))} />
        <Options styles={styles} label={t("create.priority")} value={set.priority ?? ticket.priority} options={PRIORITIES.map((value) => ({ value, label: word("priority", value) }))} onChange={(priority) => setSet((now) => ({ ...now, priority: priority as (typeof PRIORITIES)[number] }))} />
        <Problem styles={styles} text={save.error ? problem(save.error) : null} />
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={save.isPending ? t("sending") : t("sort.save")} disabled={save.isPending} onPress={() => (same ? close() : save.mutate())} />
          <Button styles={styles} label={t("cancel")} onPress={close} />
        </View>
      </Modal.Content>
    </Modal>
  );
}
