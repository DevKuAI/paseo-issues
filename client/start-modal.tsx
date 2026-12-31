import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { Modal } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { type Ticket, lastRead, preferences, startTicket } from "../shared/contracts";
import { useChoice } from "./choice";
import { forget, useKept } from "./kept";
import { Button, Field, Options, Problem, type Styles, Switch } from "./kit";
import { useWords } from "./messages";

export function StartModal(props: { styles: Styles; server: string; ticket: Ticket; localPath: string; onClose(): void; onStarted(agentId: string): void }) {
  const { styles, ticket } = props;
  const { t, problem } = useWords();
  const settings = useSettings(preferences);
  const saved = settings.status === "ready" ? settings.values : null;
  const picker = useChoice(styles);
  const { choice } = picker;
  const [worktreePicked, setWorktree] = useState<boolean | null>(null);
  const [continueWork, setContinue] = useState(true);
  const draft = `start:${props.server}#${ticket.id}:`;
  const [instructions, setInstructions] = useKept(draft, "");
  // The same for every try from this dialog: when only the answer got lost, trying again finds the session.
  const [requestId] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2)}`);

  // The ticket goes on being read behind this dialog: the user has seen it as it was when they opened it.
  const [read] = useState(() => (ticket.status === "triage" ? lastRead(ticket) : null));

  const worktree = worktreePicked ?? saved?.startInWorktree ?? true;
  const run = useRpc(startTicket);
  const start = useMutation({
    mutationFn: async () => {
      if (!choice) throw new Error("no_model");
      return run({ server: props.server, id: ticket.id, requestId, choiceId: choice.id, worktree, continueWork, instructions, read });
    },
    onSuccess: ({ agentId }) => {
      picker.remember();
      forget(draft);
      props.onStarted(agentId);
    },
  });
  const submit = () => (choice ? start.mutate() : picker.need());
  return (
    <Modal title={t("start.title", { id: ticket.id })} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        <Text style={styles.text}>{ticket.title}</Text>
        {picker.fields}
        <View style={{ gap: 4 }}>
          <Options
            styles={styles}
            label={t("start.where")}
            value={worktree ? "worktree" : "folder"}
            options={[
              { value: "worktree", label: t("start.worktree") },
              { value: "folder", label: t("start.folder") },
            ]}
            onChange={(value) => setWorktree(value === "worktree")}
          />
          <Text style={styles.muted}>{t(worktree ? "start.worktreeOf" : "start.in", { path: props.localPath })}</Text>
        </View>
        {worktree && ticket.branch ? <Switch styles={styles} label={t("start.continue")} hint={t("start.continueHint", { branch: ticket.branch })} value={continueWork} onChange={setContinue} /> : null}
        <Field styles={styles} label={t("start.instructions")} value={instructions} onChange={setInstructions} hint={t("start.instructionsHint")} />
        <Problem styles={styles} text={picker.missing ? t("start.noChoice") : start.error ? problem(start.error) : null} />
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={start.isPending ? t("start.starting") : choice ? t("start.goWith", { name: choice.label }) : t("start.go")} disabled={start.isPending || picker.none} onPress={submit} />
          <Button
            styles={styles}
            label={t("cancel")}
            onPress={() => {
              forget(draft);
              props.onClose();
            }}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}
