import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { Modal, SettingsSelect, SettingsSwitch, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { type Ticket, listChoices, preferences, startTicket } from "../shared/contracts";
import { Button, NoteInput, type Styles } from "./kit";
import { useWords } from "./messages";

export function StartModal(props: { styles: Styles; server: string; ticket: Ticket; localPath: string; onClose(): void; onStarted(agentId: string): void }) {
  const { styles, ticket } = props;
  const { t, problem } = useWords();
  const toast = useToast();
  const settings = useSettings(preferences);
  const saved = settings.status === "ready" ? settings.values : null;
  const load = useRpc(listChoices);
  const choices = useQuery({ queryKey: ["paseo-issues", "choices"], queryFn: () => load({}), staleTime: 60_000, retry: false });
  const [picked, setPicked] = useState<string | null>(null);
  const [worktreePicked, setWorktree] = useState<boolean | null>(null);
  const [continueWork, setContinue] = useState(true);
  const [instructions, setInstructions] = useState("");
  // The same for every try from this dialog: when only the answer got lost, trying again finds the session.
  const [requestId] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2)}`);

  const all = [...(choices.data?.profiles ?? []), ...(choices.data?.models ?? [])];
  const choice = all.find((item) => item.id === (picked ?? saved?.lastChoice));
  const worktree = worktreePicked ?? saved?.startInWorktree ?? true;
  const run = useRpc(startTicket);
  const start = useMutation({
    mutationFn: async () => {
      if (!choice) throw new Error(t("start.noChoice"));
      return run({ server: props.server, id: ticket.id, requestId, choiceId: choice.id, worktree, continueWork, instructions });
    },
    onSuccess: ({ agentId }) => {
      if (settings.status === "ready" && choice && choice.id !== settings.values.lastChoice) {
        void settings.save({ ...settings.values, lastChoice: choice.id }, settings.revision);
      }
      props.onStarted(agentId);
    },
    onError: (error) => toast.error(problem(error)),
  });
  const select = (label: string, items: typeof all) =>
    items.length ? (
      <SettingsSelect
        label={label}
        value={items.some((item) => item.id === choice?.id) ? (choice?.id ?? "") : ""}
        options={[{ label: t("start.none"), value: "" }, ...items.map((item) => ({ label: item.label, value: item.id }))]}
        onValueChange={(value) => value && setPicked(value)}
      />
    ) : null;

  return (
    <Modal title={t("start.title", { id: ticket.id })} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        <Text style={styles.text}>{ticket.title}</Text>
        {choices.isPending ? <Text style={styles.muted}>{t("loading")}</Text> : null}
        {choices.isError || (choices.data && !all.length) ? (
          <View style={styles.row}>
            <Text style={[styles.danger, styles.grow]}>{choices.isError ? problem(choices.error) : t("start.nothing")}</Text>
            <Button styles={styles} label={t("retry")} disabled={choices.isFetching} onPress={() => void choices.refetch()} />
          </View>
        ) : null}
        {select(t("start.profile"), choices.data?.profiles ?? [])}
        {select(t("start.model"), choices.data?.models ?? [])}
        <SettingsSwitch label={t("start.worktree")} hint={t("start.in", { path: props.localPath })} value={worktree} onValueChange={setWorktree} />
        {worktree && ticket.branch ? <SettingsSwitch label={t("start.continue")} hint={t("start.continueHint", { branch: ticket.branch })} value={continueWork} onValueChange={setContinue} /> : null}
        <NoteInput styles={styles} label={t("start.instructions")} value={instructions} onChange={setInstructions} hint={t("start.instructionsHint")} />
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={start.isPending ? t("start.starting") : t("start.go")} disabled={start.isPending || !choice} onPress={() => start.mutate()} />
          <Button styles={styles} label={t("cancel")} onPress={props.onClose} />
        </View>
      </Modal.Content>
    </Modal>
  );
}
