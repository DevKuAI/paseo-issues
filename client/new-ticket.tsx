import type { RpcOutput } from "@getpaseo/plugin";
import { useAgent, useRpc } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Text, type TextInput, View } from "react-native";
import { type Confirmed, MADE, type Made, PRIORITIES, TYPES, createTicket, dropDraft, getDraft, made as madeSchema, listProjects, writeDraft } from "../shared/contracts";
import { useConfirmation } from "./confirmation";
import { openDraft } from "./drafts";
import { useFiles } from "./files";
import { forget, share, useKept } from "./kept";
import { Button, Field, Options, Problem, type Styles, Switch, Waiting } from "./kit";
import { useWords } from "./messages";
import { useSession } from "./session";

const MAX_TITLE = 255;

/** Where the first text comes from: a session that writes it, or what `give` was called with. */
export type Origin = { agentId?: string; given?: string };

type ProjectList = RpcOutput<typeof listProjects>;
type Created = Made & { contextAdded: boolean };
type Props = {
  styles: Styles;
  origin: Origin;
  onClose(): void;
  onCreated(ticket: { server: string; id: number }): void;
  /** Above a session the dialog stays, to say what was made and lead to it. */
  openTicket?: (ticket: { server: string; id: number }) => void;
};

/** The server that a session writes a new ticket for, for as long as the user has not dealt with it: its pill tells how far it is. */
export const draftingKey = (agentId: string): string => `drafting:${agentId}`;
/** The dialog and the pill share what they read. */
export function useDraft(server: string | null, agentId: string | null) {
  const readDraft = useRpc(getDraft);
  return useQuery({
    queryKey: ["paseo-issues", "draft", server, agentId],
    queryFn: () => readDraft({ server: server ?? "", agentId: agentId ?? "" }),
    enabled: server !== null && agentId !== null,
    refetchInterval: ({ state }) => (state.data?.state === "writing" ? 2_000 : false),
    gcTime: 0,
    retry: false,
  });
}
/** The ticket that was made of a session last. */
export function useMade(agentId: string): Made | null {
  const noted = useAgent(agentId, (agent) => agent.metadata?.[MADE]);
  return madeSchema.safeParse(noted).data ?? null;
}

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
          <Body {...props} {...opened} />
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

/** Says that a ticket was made, now or before, since one is easily made twice of a session. Else the form. */
function Body(props: Props & ProjectList) {
  const { styles, server, origin, openTicket } = props;
  const { t } = useWords();
  const agentId = origin.agentId ?? "";
  const [created, setCreated] = useState<Created | null>(null);
  const before = useMade(agentId);
  // Forgotten with the draft that comes of it.
  const [another, setAnother] = useKept(`new:${server}:${agentId}:another`, false);
  const made = created ?? (agentId && before?.server === server && !another ? before : null);
  if (!made || !openTicket) return <Form {...props} onMade={setCreated} />;
  return (
    <>
      <Text role="status" style={styles.title}>
        {t(created ? "done.created" : "create.before", { id: made.id })}
      </Text>
      <Text style={styles.text}>{made.title}</Text>
      {created?.contextAdded === false ? <Text style={styles.danger}>{t("create.contextLost", { id: made.id })}</Text> : null}
      <View style={styles.row}>
        <Button
          styles={styles}
          kind="primary"
          label={t("create.open")}
          onPress={() => {
            props.onClose();
            openTicket(made);
          }}
        />
        {created ? null : <Button styles={styles} label={t("create.another")} onPress={() => setAnother(true)} />}
        <Button styles={styles} label={t("close")} onPress={props.onClose} />
      </View>
    </>
  );
}

type Texts = { title: string; content: string; context: string };

/** Its drafts belong to the server: what one team's client agreed to is not for another's. */
function Form(props: Props & ProjectList & { onMade(ticket: Created): void }) {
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

  const draft = useDraft(server, agentId);
  const drop = useRpc(dropDraft);
  const ask = useRpc(writeDraft);
  const write = useMutation({
    mutationFn: () => ask({ server, agentId: agentId ?? "", language: t("create.language") }),
    onSuccess: () => draft.refetch(),
  });
  const empty = !title && !content && !context;
  const session = useSession(agentId ?? "");
  // While the session is at something else, the user may rather write it than wait.
  const [byHand, setByHand] = useKept(`${draftKey}byHand`, false);
  // The first time, nothing is there yet: the user came here to have it written.
  const { state = undefined } = draft.data ?? {};
  const { mutate: writeNow, isIdle } = write;
  const wanted = state === null && isIdle && empty && !byHand;
  useEffect(() => {
    if (wanted && session === "free") writeNow();
  }, [wanted, session, writeNow]);
  // What was written fills the fields once, for the user to correct.
  const [used, setUsed] = useKept(`${draftKey}used`, 0);
  // What stood there before, which the user may have worked on.
  const [previous, setPrevious] = useKept<Texts | null>(`${draftKey}previous`, null);
  const fill = (texts: Texts) => {
    if (!empty) setPrevious({ title, content, context });
    setTitle(texts.title);
    setContent(texts.content);
    setContext(texts.context);
  };
  const fillNow = useRef(fill);
  fillNow.current = fill;
  const written = draft.data?.state === "written" ? draft.data : null;
  useEffect(() => {
    if (!written || written.at === used) return;
    setUsed(written.at);
    fillNow.current(written);
    if (written.type) setType(written.type);
    setProject((chosen) => chosen ?? written.project);
  }, [written, used, setUsed, setType, setProject]);
  // One read that fails does not end the writing: the next may tell more.
  const writing = agentId !== null && !(draft.isError && !draft.data) && !write.isError && (draft.isPending || write.isPending || state === "writing" || (wanted && session === "free"));
  const held = agentId !== null && wanted && session !== "free";
  useEffect(() => {
    if (agentId && writing) share(draftingKey(agentId), server);
  }, [agentId, writing, server]);
  const finish = () => {
    forget(draftKey);
    if (agentId) share(draftingKey(agentId), null);
  };
  // After a restart of the daemon nothing is being written any more.
  const failed = !writing && (state === "failed" || (state === null && write.isSuccess));

  const cancel = () => {
    finish();
    // Else it would be there the next time, when the conversation may be about something else.
    if (agentId) void drop({ server, agentId }).catch(() => undefined);
    props.onClose();
  };

  const make = useRpc(createTicket);
  const send = useMutation({
    mutationFn: async ({ chosen, confirmed }: { chosen: string; confirmed: Confirmed | null }) => {
      const said = withContext && context.trim() ? `**${t("create.context")}**\n\n${context.trim()}` : "";
      const { id, contextAdded } = await make({ server, project: chosen, type, priority, title: title.trim(), content: content.trim(), confirmation: confirmed, files: files.ids, context: said, agentId });
      return { server, id, title: title.trim(), contextAdded };
    },
    onSuccess: (made) => {
      finish();
      if (props.openTicket) return props.onMade(made);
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
  const stopped = session === "permission" ? t("create.permission") : null;
  // Nothing to correct yet, and the session fills in most of the form: empty fields would look like its answer.
  if ((writing && empty) || held) {
    return (
      <>
        <Waiting styles={styles} text={t(held ? "create.held" : "create.writing")} hint={stopped ?? t(held ? "create.heldHint" : "create.writingHint")} />
        <Problem styles={styles} text={draft.isError ? problem(draft.error) : null} />
        <View style={styles.row}>
          <Button styles={styles} label={t("later")} onPress={props.onClose} />
          {held ? <Button styles={styles} label={t("create.byHand")} onPress={() => setByHand(true)} /> : null}
        </View>
      </>
    );
  }
  const trouble = write.error ? problem(write.error) : draft.error ? problem(draft.error) : failed ? t("create.failed") : null;
  if (agentId && trouble && empty && !byHand) {
    return (
      <>
        <Problem styles={styles} text={trouble} />
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={t("create.write")} disabled={session !== "free"} onPress={() => writeNow()} />
          <Button styles={styles} label={t("create.byHand")} onPress={() => setByHand(true)} />
          <Button styles={styles} label={t("cancel")} onPress={cancel} />
        </View>
      </>
    );
  }
  return (
    <>
      <Problem styles={styles} text={trouble} />
      {written?.outdated && !writing ? <Text style={styles.warning}>{t("create.outdated")}</Text> : null}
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
        markdown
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
          {withContext ? <Field markdown styles={styles} label={t("create.context")} value={context} onChange={setContext} disabled={writing} /> : null}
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
      {writing ? <Waiting styles={styles} text={t("create.writing")} hint={stopped ?? t("create.rewritingHint")} /> : null}
      <View style={styles.row}>
        <Button styles={styles} kind="primary" label={send.isPending ? t("sending") : t("create.submit")} disabled={send.isPending || writing || files.busy} onPress={submit} />
        {agentId && !writing ? <Button styles={styles} label={t(written ? "create.again" : "create.write")} disabled={session !== "free" || send.isPending} onPress={() => writeNow()} /> : null}
        {previous && !writing ? <Button styles={styles} label={t("create.previous")} disabled={send.isPending} onPress={() => fill(previous)} /> : null}
        <Button
          styles={styles}
          label={t("cancel")}
          onPress={cancel}
        />
      </View>
    </>
  );
}
