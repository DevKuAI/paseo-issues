import type { RpcOutput } from "@getpaseo/plugin";
import { useRpc } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Text, type TextInput, View } from "react-native";
import { type Confirmed, PRIORITIES, TYPES, createTicket, getDraft, listProjects, writeDraft } from "../shared/contracts";
import { useConfirmation } from "./confirmation";
import { openDraft } from "./drafts";
import { useFiles } from "./files";
import { forget, useKept } from "./kept";
import { Button, Field, Options, Problem, type Styles, Switch, Waiting } from "./kit";
import { useWords } from "./messages";

const MAX_TITLE = 255;

/** Where the first text comes from: a session that writes it, or what `give` was called with. */
export type Origin = { agentId?: string; given?: string };

type ProjectList = RpcOutput<typeof listProjects>;
type Props = { styles: Styles; origin: Origin; onClose(): void; onCreated(ticket: { server: string; id: number }): void };

export function NewTicketModal(props: Props) {
  const { styles } = props;
  const { t, problem } = useWords();
  const loadProjects = useRpc(listProjects);
  const projects = useQuery({ queryKey: ["paseo-issues", "projects"], queryFn: () => loadProjects({}), retry: false });
  // The server this form was opened for: with another connected by now, the daemon refuses it.
  const [first, setFirst] = useState<ProjectList | null>(null);
  if (first === null && projects.data) setFirst(projects.data);
  // What was read last of that server: a project's settings may have changed.
  const opened = first && projects.data?.server === first.server ? projects.data : first;
  return (
    <Modal title={t("action.create")} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        {opened ? (
          <Form {...props} {...opened} />
        ) : projects.isError ? (
          <>
            <Problem styles={styles} text={problem(projects.error)} />
            <View style={styles.row}>
              <Button styles={styles} label={t("retry")} disabled={projects.isFetching} onPress={() => void projects.refetch()} />
            </View>
          </>
        ) : (
          <Text style={styles.muted}>{t("loading")}</Text>
        )}
      </Modal.Content>
    </Modal>
  );
}

/** Its drafts belong to the server: what one team's client agreed to is not for another's. */
function Form(props: Props & ProjectList) {
  const { styles, server, projects: all } = props;
  const agentId = props.origin.agentId ?? null;
  const [draftKey] = useState(() => openDraft(server, props.origin));
  const { t, word, problem } = useWords();
  const toast = useToast();
  const [picked, setProject] = useKept<string | null>(`${draftKey}project`, null);
  const [path] = useKept<string | null>(`${draftKey}path`, null);
  const here = path ? all.find(({ matchedPath }) => matchedPath === path)?.key : undefined;
  const project = all.find(({ key }) => key === picked)?.key ?? here ?? (all.length === 1 ? all[0]?.key : undefined) ?? null;
  const [type, setType] = useKept<(typeof TYPES)[number]>(`${draftKey}type`, "feature");
  const [priority, setPriority] = useKept<(typeof PRIORITIES)[number]>(`${draftKey}priority`, "normal");
  const [title, setTitle] = useKept(`${draftKey}title`, "");
  const [content, setContent] = useKept(`${draftKey}content`, "");
  const [context, setContext] = useKept(`${draftKey}context`, "");
  const [withContext, setWithContext] = useKept(`${draftKey}withContext`, true);
  const titleRef = useRef<TextInput>(null);
  const contentRef = useRef<TextInput>(null);
  const projectRef = useRef<View>(null);
  const [checked, setChecked] = useState(false);
  const asks = type === "feature" && all.find(({ key }) => key === project)?.needs_confirmation === true;
  const confirmation = useConfirmation(styles, `${draftKey}${project}:`, asks);

  const readDraft = useRpc(getDraft);
  const draft = useQuery({
    queryKey: ["paseo-issues", "draft", server, agentId],
    queryFn: () => readDraft({ server, agentId: agentId ?? "" }),
    enabled: agentId !== null,
    refetchInterval: ({ state }) => (state.data?.state === "writing" ? 2_000 : false),
    gcTime: 0,
    retry: false,
  });
  const ask = useRpc(writeDraft);
  const write = useMutation({
    mutationFn: () => ask({ server, agentId: agentId ?? "", language: t("create.language") }),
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
    const text = written && JSON.stringify([written.title, written.content, written.context]);
    if (!written || !text || text === used) return;
    setUsed(text);
    setTitle(written.title);
    setContent(written.content);
    setContext(written.context);
    if (written.type) setType(written.type);
    setProject((chosen) => chosen ?? written.project);
  }, [written, used, setUsed, setTitle, setContent, setContext, setType, setProject]);
  const writing = agentId !== null && !draft.isError && !write.isError && (draft.isPending || write.isPending || state === "writing" || (state === null && isIdle));
  // After a restart of the daemon nothing is being written any more.
  const failed = !writing && (state === "failed" || (state === null && write.isSuccess));

  const make = useRpc(createTicket);
  const send = useMutation({
    mutationFn: async ({ chosen, confirmed }: { chosen: string; confirmed: Confirmed | null }) => {
      const said = withContext && context.trim() ? `**${t("create.context")}**\n\n${context.trim()}` : "";
      const { id, contextAdded } = await make({ server, project: chosen, type, priority, title: title.trim(), content: content.trim(), confirmation: confirmed, files: files.ids, context: said, agentId });
      return { server, id, contextAdded };
    },
    onSuccess: (made) => {
      forget(draftKey);
      if (made.contextAdded) toast.show(t("done.created", { id: made.id }), { variant: "success" });
      else toast.show(t("create.contextLost", { id: made.id }), { variant: "error" });
      props.onCreated({ server: made.server, id: made.id });
    },
  });
  const files = useFiles(styles, server, draftKey, { session: agentId ?? undefined, locked: send.isPending });
  // Checked on press, so that the button never sits dead without saying why.
  const submit = () => {
    const ready = project !== null && Boolean(title.trim() && content.trim());
    const confirmed = asks ? confirmation.read(ready) : null;
    if (ready && (confirmed || !asks)) return send.mutate({ chosen: project, confirmed });
    setChecked(true);
    if (ready) return;
    (!title.trim() ? titleRef : !content.trim() ? contentRef : projectRef).current?.focus();
  };
  const missing = (text: string, lacks: boolean) => (checked && lacks ? text : null);
  // Nothing to correct yet, and the session fills in most of the form: empty fields would look like its answer.
  if (writing && !title && !content && !context) {
    return (
      <>
        <Waiting styles={styles} text={t("create.writing")} hint={t("create.writingHint")} />
        <View style={styles.row}>
          <Button styles={styles} label={t("later")} onPress={props.onClose} />
        </View>
      </>
    );
  }
  return (
    <>
      {failed ? <Text style={styles.danger}>{t("create.failed")}</Text> : null}
      {draft.isError ? <Text style={styles.danger}>{problem(draft.error)}</Text> : null}
      <Problem styles={styles} text={write.error ? problem(write.error) : null} />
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
      {files.field}
      {written?.context || context ? (
        <>
          <Switch styles={styles} label={t("create.withContext")} hint={t("create.contextHint")} value={withContext} onChange={setWithContext} />
          {withContext ? <Field styles={styles} label={t("create.context")} value={context} onChange={setContext} disabled={writing} /> : null}
        </>
      ) : null}
      <View style={{ gap: 4 }}>
        <Options styles={styles} firstRef={projectRef} error={missing(t("create.needProject"), !project)} label={t("create.project")} value={project} options={all.map(({ key, name, category }) => ({ value: key, label: category ? `${name} · ${t(`category.${category}`)}` : name }))} onChange={setProject} />
        {!all.length ? <Text style={styles.muted}>{t("settings.noProjects")}</Text> : null}
      </View>
      <Options<(typeof TYPES)[number]> styles={styles} label={t("create.type")} value={type} options={TYPES.map((value) => ({ value, label: word("type", value) }))} onChange={setType} />
      <Options<(typeof PRIORITIES)[number]> styles={styles} label={t("create.priority")} value={priority} options={PRIORITIES.map((value) => ({ value, label: word("priority", value) }))} onChange={setPriority} />
      {asks ? (
        <>
          <Text style={styles.muted}>{t("confirm.needed")}</Text>
          {confirmation.fields}
        </>
      ) : null}
      <Problem styles={styles} text={send.error ? problem(send.error) : null} />
      {/* Where the user asked for it, and where the main button waits for it. */}
      {writing ? <Waiting styles={styles} text={t("create.writing")} hint={t("create.rewritingHint")} /> : null}
      <View style={styles.row}>
        <Button styles={styles} kind="primary" label={send.isPending ? t("sending") : t("create.submit")} disabled={send.isPending || writing || files.busy} onPress={submit} />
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
    </>
  );
}
