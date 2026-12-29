import { useRpc } from "@getpaseo/plugin/client";
import { Modal, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { PRIORITIES, TYPES, createTicket, getDraft, listProjects, writeDraft } from "../shared/contracts";
import { Button, NoteInput, Options, type Styles } from "./kit";
import { useWords } from "./messages";

const MAX_TITLE = 255;

/** Texts typed after /ticket, by the key that the screen gets: an address is no place for them. */
const given = new Map<string, { text: string; projectPath: string | null }>();
export function give(text: string, projectPath: string | null): string {
  const key = String(Date.now());
  given.clear();
  given.set(key, { text, projectPath });
  return key;
}

/** Where the first text comes from: a session that writes it, what the user typed after /ticket, or nowhere. */
export type Origin = { agentId?: string; given?: string };

function split(text: string): { title: string; content: string } {
  const [first = "", ...rest] = text.trim().split("\n");
  const title = first.trim();
  // A first line too long for a title stays whole in the content.
  return title.length > MAX_TITLE ? { title: `${title.slice(0, MAX_TITLE - 1)}…`, content: text.trim() } : { title, content: rest.join("\n").trim() };
}

export function NewTicketModal(props: { styles: Styles; origin: Origin; onClose(): void; onCreated(ticket: { server: string; id: number }): void }) {
  const { styles } = props;
  const agentId = props.origin.agentId ?? null;
  const [typed] = useState(() => given.get(props.origin.given ?? ""));
  const { t, word, problem } = useWords();
  const toast = useToast();
  const loadProjects = useRpc(listProjects);
  const projects = useQuery({ queryKey: ["paseo-issues", "projects"], queryFn: () => loadProjects({}), retry: false });
  // The server this form was opened for: with another connected by now, the daemon refuses it.
  const [server, setServer] = useState<string | null>(null);
  if (server === null && projects.data) setServer(projects.data.server);
  const all = projects.data?.projects ?? [];
  const [picked, setProject] = useState<string | null>(null);
  const here = typed?.projectPath ? all.find(({ matchedPath }) => matchedPath === typed.projectPath)?.key : undefined;
  const project = picked ?? here ?? (all.length === 1 ? all[0]?.key : undefined) ?? null;
  const [type, setType] = useState<(typeof TYPES)[number]>("feature");
  const [priority, setPriority] = useState<(typeof PRIORITIES)[number]>("normal");
  const [title, setTitle] = useState(() => split(typed?.text ?? "").title);
  const [content, setContent] = useState(() => split(typed?.text ?? "").content);
  const [checked, setChecked] = useState(false);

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
    setProject((chosen) => chosen ?? written.project);
  }, [written]);
  const writing = agentId !== null && !draft.isError && !write.isError && (draft.isPending || write.isPending || state === "writing" || (state === null && isIdle));

  const make = useRpc(createTicket);
  const send = useMutation({
    mutationFn: async (chosen: string) => {
      const at = server ?? "";
      const { id } = await make({ server: at, project: chosen, type, priority, title: title.trim(), content: content.trim(), agentId });
      return { server: at, id };
    },
    onSuccess: props.onCreated,
    onError: (error) => toast.error(problem(error)),
  });
  // Checked on press, so that the button never sits dead without saying why.
  const submit = () => (project && title.trim() && content.trim() ? send.mutate(project) : setChecked(true));
  const missing = (text: string, lacks: boolean) => (checked && lacks ? <Text style={styles.danger}>{text}</Text> : null);
  return (
    <Modal title={t("action.create")} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        {writing ? <Text style={styles.muted}>{t("create.writing")}</Text> : null}
        {state === "failed" ? <Text style={styles.danger}>{t("create.failed")}</Text> : null}
        {draft.isError ? <Text style={styles.danger}>{problem(draft.error)}</Text> : null}
        {projects.isError ? <Text style={styles.danger}>{problem(projects.error)}</Text> : null}
        <View style={{ gap: 4 }}>
          <Text style={styles.muted}>{t("create.name")}</Text>
          <TextInput
            accessibilityLabel={t("create.name")}
            style={styles.line}
            value={title}
            onChangeText={setTitle}
            placeholder={t("create.nameHint")}
            placeholderTextColor={styles.colors.muted}
            maxLength={MAX_TITLE}
            editable={!writing}
            autoFocus={!agentId && !typed}
          />
          {missing(t("create.needName"), !title.trim())}
        </View>
        <View style={{ gap: 4 }}>
          <NoteInput styles={styles} label={t("create.content")} value={content} onChange={setContent} placeholder={t("create.contentHint")} disabled={writing} hint={written ? t("create.check") : undefined} />
          {missing(t("create.needContent"), !content.trim())}
        </View>
        <View style={{ gap: 4 }}>
          <Options styles={styles} label={t("create.project")} value={project} options={all.map(({ key, name }) => ({ value: key, label: name }))} onChange={setProject} />
          {projects.isPending ? <Text style={styles.muted}>{t("loading")}</Text> : null}
          {projects.data && !all.length ? <Text style={styles.muted}>{t("settings.noProjects")}</Text> : null}
          {missing(t("create.needProject"), !project)}
        </View>
        <Options<(typeof TYPES)[number]> styles={styles} label={t("create.type")} value={type} options={TYPES.map((value) => ({ value, label: word("type", value) }))} onChange={setType} />
        <Options<(typeof PRIORITIES)[number]> styles={styles} label={t("create.priority")} value={priority} options={PRIORITIES.map((value) => ({ value, label: word("priority", value) }))} onChange={setPriority} />
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={send.isPending ? t("sending") : t("create.submit")} disabled={send.isPending || writing} onPress={submit} />
          {agentId && !writing ? <Button styles={styles} label={t("create.again")} onPress={() => writeNow()} /> : null}
          <Button styles={styles} label={t("cancel")} onPress={props.onClose} />
        </View>
      </Modal.Content>
    </Modal>
  );
}
