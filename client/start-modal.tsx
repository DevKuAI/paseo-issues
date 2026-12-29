import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type Ticket, listChoices, preferences, startTicket } from "../shared/contracts";
import { Button, NoteInput, Options, type Styles, Switch, webAria } from "./kit";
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
  /** The list of models is long: it is open only while the user picks from it. */
  const [listing, setListing] = useState(false);
  // The same for every try from this dialog: when only the answer got lost, trying again finds the session.
  const [requestId] = useState(() => `${Date.now()}-${Math.random().toString(36).slice(2)}`);

  const { profiles = [], models = [] } = choices.data ?? {};
  const all = [...profiles, ...models];
  const choice = all.find((item) => item.id === (picked ?? saved?.lastChoice));
  const model = models.find((item) => item.id === choice?.id);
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
        {profiles.length ? (
          <View role="group" aria-label={t("start.profile")} style={{ gap: 8 }}>
            <Text style={styles.muted}>{t("start.profile")}</Text>
            {profiles.map((item) => {
              const active = item.id === choice?.id;
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityLabel={item.label}
                  accessibilityState={{ selected: active }}
                  {...webAria({ "aria-pressed": active })}
                  onPress={() => setPicked(item.id)}
                  style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.option, hovered && styles.hover, active && styles.optionActive]}
                >
                  <Text style={[styles.title, active && styles.chipActiveText]}>{item.label}</Text>
                  {item.notes ? (
                    <Text style={styles.muted} numberOfLines={2}>
                      {item.notes}
                    </Text>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        ) : null}
        {models.length ? (
          <View style={{ gap: 8 }}>
            {profiles.length || model ? (
              <View style={styles.row}>
                <Button styles={styles} label={listing ? t("start.hideModels") : model ? t("start.modelIs", { name: model.label }) : t("start.otherModel")} onPress={() => setListing(!listing)} />
              </View>
            ) : null}
            {listing || (!profiles.length && !model) ? (
              <Options
                styles={styles}
                label={t("start.model")}
                value={choice?.id ?? null}
                options={models.map(({ id, label }) => ({ value: id, label }))}
                onChange={(id) => {
                  setPicked(id);
                  setListing(false);
                }}
              />
            ) : null}
          </View>
        ) : null}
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
        <NoteInput styles={styles} label={t("start.instructions")} value={instructions} onChange={setInstructions} hint={t("start.instructionsHint")} />
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={start.isPending ? t("start.starting") : choice ? t("start.goWith", { name: choice.label }) : t("start.noChoice")} disabled={start.isPending || !choice} onPress={() => start.mutate()} />
          <Button styles={styles} label={t("cancel")} onPress={props.onClose} />
        </View>
      </Modal.Content>
    </Modal>
  );
}
