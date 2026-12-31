import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { AgentChat, ExternalLink, Markdown, Modal, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Text, type TextInput, View } from "react-native";
import { type Result, type Ticket, type TicketEvent, carryOnTicket, commentTicket, dropReply, getReply, getTicket, getWork, isWorkOf, lastRead, mergeWork, moveTicket, reports, takeTicket, unconfirmed, writeReply } from "../shared/contracts";
import { type Action, actionsFor, canStart, canTake, readFirst } from "./actions";
import { AssignModal } from "./assign-modal";
import { ConfirmModal } from "./confirm-modal";
import { Files, useFiles } from "./files";
import { forget, useKept } from "./kept";
import { Button, Field, Heading, IconButton, Problem, type Styles, Switch, Trouble, Waiting } from "./kit";
import { answer, useWords } from "./messages";
import { OutcomeField } from "./outcome";
import { useSession } from "./session";
import { SortModal } from "./sort-modal";
import { StartModal } from "./start-modal";
import { demote } from "./text";
import { WorkSection } from "./work-section";

const QUERY_KEY = ["paseo-issues"];

/** `beside` is the session that the ticket is shown next to: it needs no way to that session, nor back to the list. */
export function TicketDetail(props: Pick<PluginScreenProps, "params" | "navigation" | "openScreen"> & { openSettings(): void; server: string; id: number; styles: Styles; beside?: string; /** For a session that was linked by hand. */ unlink?: () => void }) {
  const { styles, server, id } = props;
  const { t, word, time, when, problem } = useWords();
  const toast = useToast();
  const load = useRpc(getTicket);
  const query = useQuery({ queryKey: [...QUERY_KEY, "ticket", server, id], queryFn: () => answer(() => load({ server, id })), refetchInterval: 30_000, retry: false });
  const queries = useQueryClient();
  const readWork = useRpc(getWork);
  const withWork = Boolean(query.data?.value?.sessions.length && isWorkOf(query.data.value.ticket, query.data.value.me) && ["working", "review", "accepted", "done"].includes(query.data.value.ticket.status));
  const found = useQuery({
    queryKey: [...QUERY_KEY, "work", server, id],
    queryFn: () => readWork({ server, id }),
    enabled: withWork,
    refetchInterval: ({ state }) => (state.data?.work?.push?.state === "running" ? 3_000 : 30_000),
    retry: false,
  });
  const work = withWork ? (found.data?.work ?? null) : null;
  const tell = useRpc(carryOnTicket);
  const carryOn = useMutation({ mutationFn: () => tell({ server, id }), onSuccess: () => toast.show(t("work.told"), { variant: "success" }) });
  const take = useRpc(takeTicket);
  const byHand = useMutation({
    mutationFn: () => take({ server, id }),
    onSuccess: () => {
      toast.show(t("done.moved", { id, status: word("status", "working") }), { variant: "success" });
      changed();
    },
  });
  const [acting, setActing] = useState<Action | null>(null);
  const [starting, setStarting] = useState(props.params.start === "1");
  /** Whether that dialog came with the page, with nothing behind it that had the focus. */
  const [startFirst, setStartFirst] = useState(starting);
  /** The session shown in place of the ticket. */
  const [chat, setChat] = useState<{ agentId: string; title: string } | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [sorting, setSorting] = useState(false);
  const begin = () => {
    setStartFirst(false);
    setStarting(true);
  };
  /** Only for a refresh the user asked for: those by themselves must not make the button flicker. */
  const [refreshing, setRefreshing] = useState(false);
  const refresh = () => {
    setRefreshing(true);
    void query.refetch().finally(() => setRefreshing(false));
  };
  const changed = () => {
    setActing(null);
    setAssigning(false);
    setConfirming(false);
    setSorting(false);
    void queries.invalidateQueries({ queryKey: QUERY_KEY });
  };

  const shown = query.data?.value;
  const ready = Boolean(shown && canStart(shown.ticket, shown.me) && !unconfirmed(shown.ticket));
  // A dialog that came with the page is only for a ticket that can be started as it is, and does not come up later.
  useEffect(() => {
    if (!shown || !startFirst || ready) return;
    setStarting(false);
    setStartFirst(false);
  }, [shown, startFirst, ready]);

  const back = (
    <View style={styles.pageBar}>
      {props.unlink ? <IconButton styles={styles} showLabel icon="Unlink" label={t("link.undo")} onPress={props.unlink} /> : null}
      {props.beside ? null : <IconButton styles={styles} showLabel icon="ArrowLeft" label={t("back")} onPress={() => props.openScreen({ screenId: "tickets" })} />}
      <View style={styles.grow} />
      <IconButton styles={styles} icon="RefreshCw" label={t("refresh")} disabled={refreshing} onPress={refresh} />
    </View>
  );
  const trouble = query.error ?? query.data?.refused;
  if (!query.data?.value) {
    return (
      <View style={styles.page}>
        {back}
        {trouble ? <Trouble styles={styles} text={problem(trouble)} busy={refreshing} onRetry={refresh} openSettings={props.openSettings} /> : <Text style={styles.empty}>{t("loading")}</Text>}
      </View>
    );
  }
  if (chat) {
    return (
      <>
        <View style={styles.bar}>
          <IconButton styles={styles} showLabel icon="ArrowLeft" label={t("backToTicket")} onPress={() => setChat(null)} />
          <View style={styles.grow}>
            <Heading styles={styles} level={1}>
              {chat.title}
            </Heading>
          </View>
          <IconButton styles={styles} showLabel icon="MessageSquare" label={t("openSession")} onPress={() => props.navigation?.openAgent({ agentId: chat.agentId })} />
        </View>
        <View style={{ flex: 1 }}>
          <AgentChat agentId={chat.agentId} />
        </View>
      </>
    );
  }

  const { ticket, me, localPath, sessions } = query.data.value;
  // Until the client agrees, that is the next step in place of starting.
  const waits = unconfirmed(ticket);
  const others = sessions.filter(({ agentId }) => agentId !== props.beside);
  const actions = actionsFor(ticket);
  const moves = actions.filter(({ to, name }) => to && !(waits && name === "accept"));
  const comment = actions.find(({ to }) => !to);
  const takeable = canTake(ticket, me) && !waits;
  const startable = ready || takeable;
  // Whoever asked the reporter goes on with the answer; what nobody has yet is sorted out first.
  const leads = startable && (!takeable || ticket.assignee?.id === me.id);
  const { confirmation } = ticket;
  const minutes = ticket.closed_at ? (Date.parse(ticket.closed_at) - Date.parse(ticket.created_at)) / 60_000 : null;
  const times = [ticket.worked_minutes === null ? null : t("times.worked", { time: time(ticket.worked_minutes) }), minutes === null ? null : t("times.total", { time: time(minutes) })];
  const again = ticket.status === "working" && sessions.length > 0;
  const canTell = sentBack(ticket) && ticket.assignee?.id === me.id && sessions.length > 0 && sessions[0]?.status !== "running";
  return (
    <>
      <ScrollView style={styles.grow} contentContainerStyle={styles.page} stickyHeaderIndices={[0]}>
        {back}
        <View style={styles.section}>
          <Heading styles={styles} level={1} later={startFirst && Boolean(localPath)}>
            #{ticket.id} {ticket.title}
          </Heading>
          <Text style={styles.muted}>
            {[word("status", ticket.status), ticket.project.name, word("type", ticket.type), word("priority", ticket.priority), ticket.assignee ? t("assignee", { name: ticket.assignee.name }) : t("unassigned")].join(" · ")}
          </Text>
          <View style={styles.row}>
            <Text style={styles.muted}>{t("reportedBy", { name: ticket.submitter ? `${ticket.submitter} (${ticket.creator?.name ?? ""})` : (ticket.creator?.name ?? "") })}</Text>
            {times.some(Boolean) ? <Text style={styles.muted}>{times.filter(Boolean).join(" · ")}</Text> : null}
            {ticket.external_url ? <ExternalLink href={ticket.external_url}>{t("openOriginal")}</ExternalLink> : null}
          </View>
        </View>

        {confirmation ? (
          <View style={styles.row}>
            <Text style={styles.muted}>{t("confirm.done", { name: confirmation.by, time: when(confirmation.at), version: confirmation.version })}</Text>
            {confirmation.evidence && /^https?:\/\/\S+$/u.test(confirmation.evidence) ? <ExternalLink href={confirmation.evidence}>{t("confirm.open")}</ExternalLink> : confirmation.evidence ? <Text style={styles.muted}>{confirmation.evidence}</Text> : null}
            {ticket.from_service ? <Text style={styles.muted}>{t("confirm.bySystem", { name: ticket.creator?.name ?? "" })}</Text> : null}
          </View>
        ) : null}
        {waits ? (
          <Text style={styles.warning}>
            {t(ticket.from_service ? "confirm.waitsForSystem" : "confirm.waits", { name: ticket.creator?.name ?? "" })}
            {ticket.from_service && actions.some(({ name }) => name === "needs_info") ? ` ${t("confirm.askSystem")}` : ""}
          </Text>
        ) : null}
        {ticket.withdrawn_at && ticket.status !== "rejected" ? (
          <Text style={styles.warning}>
            {t("withdrawn", { name: ticket.creator?.name ?? "", time: when(ticket.withdrawn_at) })}
            {actions.some(({ name }) => name === "end") ? ` ${t("withdrawnChoose")}` : ""}
          </Text>
        ) : null}
        {ticket.branch ? <Text style={styles.muted}>{t("workBranch", { branch: ticket.branch })}</Text> : null}
        {trouble ? <Text style={styles.danger}>{problem(trouble)}</Text> : null}
        <View style={styles.row}>
          {waits && !ticket.from_service ? <Button styles={styles} kind="primary" label={t("confirm.record")} onPress={() => setConfirming(true)} /> : null}
          {canTell ? <Button styles={styles} kind="primary" label={t("action.carryOn")} disabled={carryOn.isPending} onPress={() => carryOn.mutate()} /> : null}
          {startable ? <Button styles={styles} kind={again || !leads ? undefined : "primary"} label={t(takeable ? "action.take" : again ? "action.startAgain" : "action.start")} disabled={!localPath} onPress={begin} /> : null}
          {startable && ticket.status === "ready" ? <Button styles={styles} label={t("action.byHand")} disabled={byHand.isPending} onPress={() => byHand.mutate()} /> : null}
          {moves.map((action) => (
            <Button
              key={action.name}
              styles={styles}
              label={t(`action.${action.name}`)}
              disabled={action.merges && withWork && found.isPending}
              kind={action.name === "reject" ? "danger" : action.main && !leads && !waits ? "primary" : undefined}
              onPress={() => setActing(action)}
            />
          ))}
          {/* These leave the ticket's status alone, so they are quieter than what moves it. */}
          {comment ? <IconButton styles={styles} showLabel icon="MessageSquarePlus" label={t("action.comment")} onPress={() => setActing(comment)} /> : null}
          {confirmation && !ticket.from_service && !["done", "rejected"].includes(ticket.status) ? <IconButton styles={styles} showLabel icon="FileCheck" label={t("confirm.again")} onPress={() => setConfirming(true)} /> : null}
          <IconButton styles={styles} showLabel icon="Tag" label={t("sort.title")} onPress={() => setSorting(true)} />
          <IconButton styles={styles} showLabel icon="UserPlus" label={t("action.assign")} onPress={() => setAssigning(true)} />
        </View>
        <Problem styles={styles} text={carryOn.error ? problem(carryOn.error) : byHand.error ? problem(byHand.error) : null} />
        {startable && !localPath ? (
          <View style={styles.row}>
            <Text style={styles.muted}>{t("startDisabled", { project: ticket.project.name })}</Text>
            <Button styles={styles} label={t("openSettings")} onPress={props.openSettings} />
          </View>
        ) : null}

        {others.length ? (
          <View style={styles.card}>
            <Heading styles={styles} level={2}>
              {t("sessions")}
            </Heading>
            {others.map((session) => (
              <View key={session.agentId} style={styles.row}>
                <Text style={[styles.text, styles.grow]} numberOfLines={1}>
                  {session.title ?? session.agentId} <Text style={styles.muted}>{word("agent", session.status)}</Text>
                </Text>
                <Button styles={styles} label={t("chatHere")} onPress={() => setChat({ agentId: session.agentId, title: session.title ?? session.agentId })} />
                <IconButton styles={styles} icon="MessageSquare" label={t("openSession")} onPress={() => props.navigation?.openAgent({ agentId: session.agentId })} />
              </View>
            ))}
          </View>
        ) : null}

        {withWork && found.error ? <Text style={styles.danger}>{problem(found.error)}</Text> : null}
        {work ? <WorkSection styles={styles} target={{ server, id }} work={work} accepted={ticket.status === "accepted"} onChanged={changed} /> : null}

        <View style={styles.card}>
          <Markdown>{demote(ticket.content)}</Markdown>
          <Files styles={styles} server={server} files={ticket.files} />
        </View>

        <View style={styles.section}>
          <Heading styles={styles} level={2}>
            {t("history")}
          </Heading>
          {[...(ticket.events ?? [])].reverse().map((event) => (
            <EventRow key={event.id} styles={styles} server={server} event={event} />
          ))}
        </View>
      </ScrollView>
      {acting ? (
        <ActionModal
          styles={styles}
          server={server}
          ticket={ticket}
          action={acting}
          work={work}
          canTell={sessions.length > 0 && ticket.assignee?.id === me.id}
          writer={props.beside ?? sessions[0]?.agentId}
          beside={props.beside}
          onClose={() => setActing(null)}
          onDone={changed}
        />
      ) : null}
      {confirming ? <ConfirmModal styles={styles} server={server} ticket={ticket} onClose={() => setConfirming(false)} onDone={changed} /> : null}
      {sorting ? <SortModal styles={styles} server={server} ticket={ticket} onClose={() => setSorting(false)} onDone={changed} /> : null}
      {assigning ? <AssignModal styles={styles} server={server} ticket={ticket} me={me} onClose={() => setAssigning(false)} onDone={changed} /> : null}
      {starting && localPath && (ready || !startFirst) ? (
        <StartModal
          styles={styles}
          server={server}
          ticket={ticket}
          localPath={localPath}
          onClose={() => {
            setStarting(false);
            setStartFirst(false);
          }}
          onStarted={(agentId) => {
            setStarting(false);
            changed();
            props.navigation?.openAgent({ agentId });
          }}
        />
      ) : null}
    </>
  );
}

/** Whether the review sent it back, and nothing has happened to it since. */
const sentBack = (ticket: Ticket): boolean => {
  const last = ticket.events?.findLast(({ kind }) => kind === "status");
  return ticket.status === "working" && last?.new === "working" && last.old !== "ready";
};

function EventRow({ styles, server, event }: { styles: Styles; server: string; event: TicketEvent }) {
  const { t, word, when } = useWords();
  const what = (): string => {
    switch (event.kind) {
      case "created":
        return t("event.created");
      case "assigned":
        return event.new ? t("event.assigned", { name: event.new }) : t("event.unassigned");
      case "status":
        return t("event.status", { old: word("status", event.old ?? ""), new: word("status", event.new ?? "") });
      case "comment":
        return t("event.comment");
      case "confirmed":
        return t("event.confirmed", { version: event.new ?? "" });
      default:
        return event.kind;
    }
  };
  return (
    <View style={styles.event}>
      <Text style={styles.muted}>
        {[event.user?.name, what(), when(event.created_at), ...(event.public && (event.body || event.files.length) ? [t("visibleOutside")] : [])].filter(Boolean).join(" · ")}
      </Text>
      {event.body ? <Markdown>{demote(event.body)}</Markdown> : null}
      <Files styles={styles} server={server} files={event.files} />
    </View>
  );
}

/** What a session may write the text for: what was done, and what there is to say. */
const WRITTEN: readonly Action["name"][] = ["submit", "comment", "approve", "close", "done"];

/**
 * A text that a session of the ticket writes. It is used once: opened again, the dialog shows what the user
 * made of it, or goes on waiting. `auto` asks for it when the dialog opens with nothing in it.
 */
function useWriter(target: { server: string; id: number; agentId: string }, auto: boolean, draftKey: string, note: string, setNote: (text: string) => void) {
  const { t, problem } = useWords();
  const enabled = Boolean(target.agentId);
  const ask = useRpc(writeReply);
  const read = useRpc(getReply);
  const drop = useRpc(dropReply);
  const [used, setUsed] = useKept(`${draftKey}used`, "");
  const reply = useQuery({
    queryKey: [...QUERY_KEY, "reply", target.server, target.id, target.agentId],
    queryFn: () => read(target),
    enabled,
    refetchInterval: ({ state }) => (state.data?.draft?.state === "writing" ? 2_000 : false),
    gcTime: 0,
    retry: false,
  });
  const { mutate, isPending, isIdle, error } = useMutation({ mutationFn: () => ask(target), onSuccess: () => reply.refetch() });
  const draft = reply.data?.draft;
  const session = useSession(target.agentId);
  const coming = auto && enabled && draft === null && isIdle && !note.trim();
  const wanted = coming && session === "free";
  useEffect(() => {
    if (wanted) mutate();
  }, [wanted, mutate]);
  const text = draft?.state === "written" ? draft.text : "";
  useEffect(() => {
    if (!text || text === used) return;
    setUsed(text);
    // Written anew, it takes the place of what it wrote before, and stands below what the user typed.
    setNote(!note.trim() || note === used ? text : `${note.trim()}\n\n${text}`);
  }, [text, used, note, setUsed, setNote]);
  // After a restart of the daemon nothing is being written any more.
  const lost = !isIdle && !isPending && !error && draft === null;
  return {
    /** It writes once the session is done with what it is at, unless the user does before. */
    held: coming && !wanted,
    stopped: session === "permission",
    writing: enabled && !(reply.isError && !reply.data) && (isPending || wanted || draft?.state === "writing" || (auto && reply.isPending)),
    write: () => mutate(),
    done: () => void (enabled && drop(target).catch(() => undefined)),
    error: reply.error ? problem(reply.error) : error ? problem(error) : lost || draft?.state === "failed" ? t("reply.failed") : null,
  };
}

export function ActionModal(props: { styles: Styles; server: string; ticket: Ticket; action: Action; work: Result | null; canTell: boolean; /** The session that can write the text, and does right away with `auto`. */ writer?: string; auto?: boolean; /** The session that the dialog stands above or beside. */ beside?: string; onClose(): void; onDone(): void }) {
  const { styles, action } = props;
  const { t, word, problem } = useWords();
  const toast = useToast();
  const draft = `act:${props.server}#${props.ticket.id}:${action.name}:${props.writer ?? ""}:`;
  const [note, setNote] = useKept(`${draft}note`, "");
  const input = useRef<TextInput>(null);
  const outside = reports(props.ticket) && ["review", "accepted", "done"].includes(action.to ?? "");
  // What the user made of one proposal does not hide the next.
  const proposed = props.ticket.outcome ?? "";
  const [outcome, setOutcome] = useKept(`${draft}outcome:${proposed}`, proposed);
  const [silent, setSilent] = useState(false);
  const outcomeInput = useRef<TextInput>(null);
  const [isPublic, setPublic] = useState(false);
  const [missing, setMissing] = useState(false);
  const writes = WRITTEN.includes(action.name) ? (props.writer ?? "") : "";
  const writer = useWriter({ server: props.server, id: props.ticket.id, agentId: writes }, props.auto ?? false, draft, note, setNote);
  // An empty field would look like the session's answer.
  const waiting = writer.writing && !note;
  const move = useRpc(moveTicket);
  const comment = useRpc(commentTicket);
  const merge = useRpc(mergeWork);
  const tell = useRpc(carryOnTicket);
  // The work as it was when this dialog opened: that is what the user accepts.
  const [work] = useState(props.work);
  const [seen] = useState(() => lastRead(props.ticket));
  // Once it is merged, trying again only changes the ticket.
  const [merged, setMerged] = useState(false);
  const mergeable = action.merges && work && !work.merged && !merged ? work : null;
  const [merging, setMerging] = useState(true);
  const tellable = action.name === "return" && props.canTell;
  const [telling, setTelling] = useState(true);
  const send = useMutation({
    /** Answers what the user should still know when it went through. */
    mutationFn: async (): Promise<string | null> => {
      const target = { server: props.server, id: props.ticket.id };
      const told = isPublic || action.note === "public";
      if (!action.to) {
        await comment({ ...target, body: note.trim(), public: told, files: files.ids });
        return null;
      }
      // The merge comes first: work that does not merge is not accepted.
      const { branch, head, base } = mergeable ?? { branch: "", head: "", base: "" };
      const merges = mergeable !== null && merging;
      if (merges) {
        await merge({ ...target, branch, head, base, seen });
        setMerged(true);
      }
      await move({ ...target, status: action.to, note: note.trim(), public: told, files: files.ids, agentId: props.beside, ...(readFirst(action) ? { seen } : {}), ...(outside ? { outcome: outcome.trim() } : {}) }).catch((error) => {
        throw merges || merged ? new Error(t("work.mergedOnly", { reason: problem(error) })) : error;
      });
      // The ticket has moved by now, so a session that cannot be told does not undo it.
      if (tellable && telling) return tell(target).then(() => null, (error) => t("work.notTold", { reason: problem(error) }));
      return null;
    },
    onSuccess: (warning) => {
      forget(draft);
      writer.done();
      const { id } = props.ticket;
      if (warning) toast.show(warning, { variant: "warning", durationMs: 15_000 });
      else toast.show(action.to ? t("done.moved", { id, status: word("status", action.to) }) : t("done.commented", { id }), { variant: "success" });
      props.onDone();
    },
  });
  const files = useFiles(styles, props.server, draft, { locked: send.isPending });
  const submit = () => {
    if (outside && (action.name === "approve" || action.name === "close") && !outcome.trim()) {
      setSilent(true);
      outcomeInput.current?.focus();
      return;
    }
    // Files may be a comment by themselves; a move that needs a reason needs words.
    if (action.note === "optional" || note.trim() || (!action.to && files.ids.length)) return send.mutate();
    setMissing(true);
    input.current?.focus();
  };
  return (
    <Modal title={`${t(`action.${action.name}`)} · #${props.ticket.id}`} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        {writer.writing ? <Waiting styles={styles} text={t("reply.writing")} hint={t(writer.stopped ? "create.permission" : "reply.writingHint")} /> : null}
        {writer.held ? <Waiting styles={styles} text={t("create.held")} hint={t(writer.stopped ? "create.permission" : "reply.heldHint")} /> : null}
        {waiting ? null : (
          <Field
            styles={styles}
            inputRef={input}
            markdown
            error={missing ? t("note.required") : null}
            label={t(action.name === "comment" ? "note.comment" : action.note === "optional" ? "note.optional" : "note.label")}
            value={note}
            autoFocus
            onChange={(value) => {
              setNote(value);
              setMissing(false);
            }}
            hint={action.note === "public" && props.ticket.from_service ? t("note.alwaysPublic") : undefined}
            disabled={writer.writing}
          />
        )}
        {writes && !writer.writing ? (
          <View style={styles.row}>
            <Button styles={styles} label={t("reply.write")} disabled={writer.held} onPress={() => writer.write()} />
          </View>
        ) : null}
        <Problem styles={styles} text={writer.error} />
        {files.field}
        {outside ? (
          <OutcomeField
            styles={styles}
            inputRef={outcomeInput}
            value={outcome}
            error={silent ? t("outcome.required") : null}
            onChange={(value) => {
              setOutcome(value);
              setSilent(false);
            }}
          />
        ) : null}
        {mergeable ? <Switch styles={styles} label={t("work.merge", { base: mergeable.base })} hint={t("work.mergeHint")} value={merging} onChange={setMerging} /> : null}
        {mergeable && merging && mergeable.uncommitted.length ? <Text style={styles.danger}>{t("work.uncommitted", { count: mergeable.uncommitted.length })}</Text> : null}
        {tellable ? <Switch styles={styles} label={t("work.tell")} hint={t("work.tellHint")} value={telling} onChange={setTelling} /> : null}
        {action.note === "public" || !props.ticket.from_service ? null : <Switch styles={styles} label={t("note.public")} hint={t("note.publicHint")} value={isPublic} onChange={setPublic} />}
        <Problem styles={styles} text={send.error ? problem(send.error) : null} />
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={send.isPending ? t("sending") : t(`action.${action.name}`)} disabled={send.isPending || writer.writing || files.busy} onPress={submit} />
          <Button
            styles={styles}
            label={t(waiting ? "later" : "cancel")}
            onPress={() => {
              if (waiting) return props.onClose();
              forget(draft);
              writer.done();
              props.onClose();
            }}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}
