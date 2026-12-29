import { useRpc } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Text, type TextInput, View } from "react-native";
import { PRIORITIES, TYPES, createTicket, getDraft, listProjects, writeDraft } from "../shared/contracts";
import { forget, keep, useKept } from "./kept";
import { Button, Field, Options, Problem, type Styles } from "./kit";
import { useWords } from "./messages";

const MAX_TITLE = 255;

/** The draft that is not a session's. */
const OWN = "new:own:";

/** Starts a draft with the text typed after /ticket, or without one goes on with the last. Returns what tells the screen to open it. */
export function give(text: string, projectPath: string | null): string {
  if (text.trim()) {
    const { title, content } = split(text);
    forget(OWN);
    keep(`${OWN}title`, title);
    keep(`${OWN}content`, content);
    keep(`${OWN}path`, projectPath);
  }
  return String(Date.now());
}

/** With a session, that one writes the first text. */
export type Origin = { agentId?: string };

function split(text: string): { title: string; content: string } {
  const [first = "", ...rest] = text.trim().split("\n");
  const title = first.trim();
  // A first line too long for a title stays whole in the content.
  return title.length > MAX_TITLE ? { title: `${title.slice(0, MAX_TITLE - 1)}…`, content: text.trim() } : { title, content: rest.join("\n").trim() };
}

export function NewTicketModal(props: { styles: Styles; origin: Origin; onClose(): void; onCreated(ticket: { server: string; id: number }): void }) {
  const { styles } = props;
  const agentId = props.origin.agentId ?? null;
  const draftKey = agentId ? `new:${agentId}:` : OWN;
  const { t, word, problem } = useWords();
  const toast = useToast();
  const loadProjects = useRpc(listProjects);
  const projects = useQuery({ queryKey: ["paseo-issues", "projects"], queryFn: () => loadProjects({}), retry: false });
  // The server this form was opened for: with another connected by now, the daemon refuses it.
  const [server, setServer] = useState<string | null>(null);
  if (server === null && projects.data) setServer(projects.data.server);
  const all = projects.data?.projects ?? [];
  const [picked, setProject] = useKept<string | null>(`${draftKey}project`, null);
  const [path] = useKept<string | null>(`${draftKey}path`, null);
  const here = path ? all.find(({ matchedPath }) => matchedPath === path)?.key : undefined;
  // A draft may be from before another server was connected, which has other projects.
  const project = all.find(({ key }) => key === picked)?.key ?? here ?? (all.length === 1 ? all[0]?.key : undefined) ?? null;
  const [type, setType] = useKept<(typeof TYPES)[number]>(`${draftKey}type`, "feature");
  const [priority, setPriority] = useKept<(typeof PRIORITIES)[number]>(`${draftKey}priority`, "normal");
  const [title, setTitle] = useKept(`${draftKey}title`, "");
  const [content, setContent] = useKept(`${draftKey}content`, "");
  const titleRef = useRef<TextInput>(null);
  const contentRef = useRef<TextInput>(null);
  const projectRef = useRef<View>(null);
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
  });
  // The first time, nothing is there yet: the user came here to have it written.
  const { state = undefined } = draft.data ?? {};
  const { mutate: writeNow, isIdle } = write;
  useEffect(() => {
    if (state === null && isIdle) writeNow();
  }, [state, isIdle, writeNow]);
  // What was written fills the fields once, for the user to correct.
  const [used, setUsed] = useKept(`${draftKey}used`, "");
  const written = draft.data?.state === "written" ? draft.data : null;
  useEffect(() => {
    const text = written && JSON.stringify([written.title, written.content]);
    if (!written || !text || text === used) return;
    setUsed(text);
    setTitle(written.title);
    setContent(written.content);
    setProject((chosen) => chosen ?? written.project);
  }, [written, used, setUsed, setTitle, setContent, setProject]);
  const writing = agentId !== null && !draft.isError && !write.isError && (draft.isPending || write.isPending || state === "writing" || (state === null && isIdle));

  const make = useRpc(createTicket);
  const send = useMutation({
    mutationFn: async (chosen: string) => {
      const at = server ?? "";
      const { id } = await make({ server: at, project: chosen, type, priority, title: title.trim(), content: content.trim(), agentId });
      return { server: at, id };
    },
    onSuccess: (made) => {
      forget(draftKey);
      toast.show(t("done.created", { id: made.id }), { variant: "success" });
      props.onCreated(made);
    },
  });
  // Checked on press, so that the button never sits dead without saying why.
  const submit = () => {
    if (project && title.trim() && content.trim()) return send.mutate(project);
    setChecked(true);
    (!title.trim() ? titleRef : !content.trim() ? contentRef : projectRef).current?.focus();
  };
  const missing = (text: string, lacks: boolean) => (checked && lacks ? text : null);
  return (
    <Modal title={t("action.create")} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        {writing ? <Text style={styles.muted}>{t("create.writing")}</Text> : null}
        {state === "failed" ? <Text style={styles.danger}>{t("create.failed")}</Text> : null}
        {draft.isError ? <Text style={styles.danger}>{problem(draft.error)}</Text> : null}
        <Problem styles={styles} text={write.error ? problem(write.error) : null} />
        {projects.isError ? <Text style={styles.danger}>{problem(projects.error)}</Text> : null}
        <Field
          styles={styles}
          single
          inputRef={titleRef}
          label={t("create.name")}
          value={title}
          onChange={setTitle}
          placeholder={t("create.nameHint")}
          error={missing(t("create.needName"), !title.trim())}
          maxLength={MAX_TITLE}
          disabled={writing}
          autoFocus={!agentId}
        />
        <Field
          styles={styles}
          inputRef={contentRef}
          label={t("create.content")}
          value={content}
          onChange={setContent}
          placeholder={t("create.contentHint")}
          error={missing(t("create.needContent"), !content.trim())}
          disabled={writing}
          hint={written ? t("create.check") : undefined}
        />
        <View style={{ gap: 4 }}>
          <Options styles={styles} firstRef={projectRef} error={missing(t("create.needProject"), !project)} label={t("create.project")} value={project} options={all.map(({ key, name }) => ({ value: key, label: name }))} onChange={setProject} />
          {projects.isPending ? <Text style={styles.muted}>{t("loading")}</Text> : null}
          {projects.data && !all.length ? <Text style={styles.muted}>{t("settings.noProjects")}</Text> : null}
        </View>
        <Options<(typeof TYPES)[number]> styles={styles} label={t("create.type")} value={type} options={TYPES.map((value) => ({ value, label: word("type", value) }))} onChange={setType} />
        <Options<(typeof PRIORITIES)[number]> styles={styles} label={t("create.priority")} value={priority} options={PRIORITIES.map((value) => ({ value, label: word("priority", value) }))} onChange={setPriority} />
        <Problem styles={styles} text={send.error ? problem(send.error) : null} />
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={send.isPending ? t("sending") : t("create.submit")} disabled={send.isPending || writing} onPress={submit} />
          {agentId && !writing ? <Button styles={styles} label={t("create.again")} onPress={() => writeNow()} /> : null}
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
