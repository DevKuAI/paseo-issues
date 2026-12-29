import { useRpc } from "@getpaseo/plugin/client";
import { Modal, SettingsSelect, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { PRIORITIES, TYPES, createTicket, getDraft, listProjects, writeDraft } from "../shared/contracts";
import { Button, NoteInput, type Styles } from "./kit";
import { useWords } from "./messages";

/** Creates a ticket. With `agentId`, that session writes the first draft of it. */
export function NewTicketModal(props: { styles: Styles; agentId: string | null; onClose(): void; onCreated(ticket: { server: string; id: number }): void }) {
  const { styles, agentId } = props;
  const { t, word, problem } = useWords();
  const toast = useToast();
  const loadProjects = useRpc(listProjects);
  const projects = useQuery({ queryKey: ["paseo-issues", "projects"], queryFn: () => loadProjects({}), retry: false });
  // The server this form was opened for: with another connected by now, the daemon refuses it.
  const [server, setServer] = useState<string | null>(null);
  if (server === null && projects.data) setServer(projects.data.server);
  const [project, setProject] = useState("");
  const [type, setType] = useState<(typeof TYPES)[number]>("feature");
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]>("normal");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [missing, setMissing] = useState(false);

  const readDraft = useRpc(getDraft);
  const draft = useQuery({
    queryKey: ["paseo-issues", "draft", agentId],
    queryFn: () => readDraft({ agentId: agentId ?? "" }),
    enabled: agentId !== null,
    refetchInterval: ({ state }) => (state.data?.state === "writing" ? 2_000 : false),
    gcTime: 0,
    retry: false,
  });
  const ask = useRpc(writeDraft);
  const write = useMutation({
    mutationFn: () => ask({ agentId: agentId ?? "", language: t("create.language") }),
    onSuccess: () => draft.refetch(),
    onError: (error) => toast.error(problem(error)),
  });
  // The first time, nothing is there yet: the user came here to have it written.
  const { state = undefined } = draft.data ?? {};
  const { mutate: writeNow, isIdle } = write;
  useEffect(() => {
    if (state === null && isIdle) writeNow();
  }, [state, isIdle, writeNow]);
  // What was written fills the fields, for the user to correct.
  const written = draft.data?.state === "written" ? draft.data : null;
  useEffect(() => {
    if (!written) return;
    setTitle(written.title);
    setContent(written.content);
    setProject((chosen) => chosen || written.project || "");
  }, [written]);
  const writing = agentId !== null && !draft.isError && !write.isError && (draft.isPending || write.isPending || state === "writing" || (state === null && isIdle));

  const make = useRpc(createTicket);
  const send = useMutation({
    mutationFn: async () => {
      const at = server ?? "";
      const { id } = await make({ server: at, project, type, priority, title: title.trim(), content: content.trim(), agentId });
      return { server: at, id };
    },
    onSuccess: props.onCreated,
    onError: (error) => toast.error(problem(error)),
  });
  const complete = project && title.trim() && content.trim();
  return (
    <Modal title={t("create.title")} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        {writing ? <Text style={styles.muted}>{t("create.writing")}</Text> : null}
        {state === "failed" ? <Text style={styles.danger}>{t("create.failed")}</Text> : null}
        {draft.isError ? <Text style={styles.danger}>{problem(draft.error)}</Text> : null}
        {projects.isError ? <Text style={styles.danger}>{problem(projects.error)}</Text> : null}
        <SettingsSelect
          label={t("create.project")}
          value={project}
          options={[{ label: projects.isPending ? t("loading") : t("start.none"), value: "" }, ...(projects.data?.projects ?? []).map(({ key, name }) => ({ label: name, value: key }))]}
          onValueChange={setProject}
        />
        <SettingsSelect<(typeof TYPES)[number]> label={t("create.type")} value={type} options={TYPES.map((value) => ({ label: word("type", value), value }))} onValueChange={setType} />
        <SettingsSelect<(typeof PRIORITIES)[number]> label={t("create.priority")} value={priority} options={PRIORITIES.map((value) => ({ label: word("priority", value), value }))} onValueChange={setPriority} />
        <View style={{ gap: 4 }}>
          <Text style={styles.muted}>{t("create.name")}</Text>
          <TextInput accessibilityLabel={t("create.name")} style={styles.line} value={title} onChangeText={setTitle} maxLength={255} editable={!writing} />
        </View>
        <NoteInput styles={styles} label={t("create.content")} value={content} onChange={setContent} disabled={writing} hint={written ? t("create.check") : undefined} />
        {missing && !complete ? <Text style={styles.danger}>{t("create.missing")}</Text> : null}
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={send.isPending ? t("sending") : t("send")} disabled={send.isPending || writing} onPress={() => (complete ? send.mutate() : setMissing(true))} />
          {agentId && !writing ? <Button styles={styles} label={t("create.again")} onPress={() => writeNow()} /> : null}
          <Button styles={styles} label={t("cancel")} onPress={props.onClose} />
        </View>
      </Modal.Content>
    </Modal>
  );
}
