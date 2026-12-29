import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { ExternalLink, Markdown, Modal, ScrollView, SettingsSwitch, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { type Me, type Status, type Ticket, type TicketEvent, commentTicket, getTicket, moveTicket } from "../shared/contracts";
import { type Action, actionsFor, mayMove } from "./actions";
import { AssignModal } from "./assign-modal";
import { Button, NoteInput, type Styles, shortTime } from "./kit";
import { answer, useWords } from "./messages";
import { StartModal } from "./start-modal";

const QUERY_KEY = ["paseo-issues"];

export function TicketDetail(props: PluginScreenProps & { openSettings(): void; server: string; id: number; styles: Styles }) {
  const { styles, server, id } = props;
  const { t, word, problem } = useWords();
  const load = useRpc(getTicket);
  const query = useQuery({ queryKey: [...QUERY_KEY, "ticket", server, id], queryFn: () => answer(() => load({ server, id })), refetchInterval: 30_000, retry: false });
  const queries = useQueryClient();
  const [acting, setActing] = useState<Action | null>(null);
  const [starting, setStarting] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const changed = () => {
    setActing(null);
    setAssigning(false);
    void queries.invalidateQueries({ queryKey: QUERY_KEY });
  };

  const back = (
    <View style={styles.bar}>
      <Button styles={styles} label={t("back")} onPress={() => props.openScreen({ screenId: "tickets" })} />
      <View style={styles.grow} />
      <Button styles={styles} label={t("refresh")} disabled={query.isFetching} onPress={() => void query.refetch()} />
    </View>
  );
  const trouble = query.error ?? query.data?.refused;
  if (!query.data?.value) {
    return (
      <View style={styles.screen}>
        {back}
        <Text style={trouble ? [styles.danger, styles.bar] : styles.empty}>{trouble ? problem(trouble) : t("loading")}</Text>
      </View>
    );
  }

  const { ticket, me, localPath, sessions } = query.data.value;
  const actions = actionsFor(ticket, me);
  const startable = canStart(ticket, me);
  return (
    <View style={styles.screen}>
      {back}
      <ScrollView style={styles.grow} contentContainerStyle={styles.page}>
        <View style={styles.section}>
          <Text style={styles.heading}>
            #{ticket.id} {ticket.title}
          </Text>
          <Text style={styles.muted}>
            {[word("status", ticket.status), ticket.project.name, word("type", ticket.type), word("priority", ticket.priority), ticket.assignee ? t("assignee", { name: ticket.assignee.name }) : t("unassigned")].join(" · ")}
          </Text>
          <View style={styles.row}>
            <Text style={styles.muted}>{t("reportedBy", { name: ticket.submitter ? `${ticket.submitter} (${ticket.creator?.name ?? ""})` : (ticket.creator?.name ?? "") })}</Text>
            {ticket.external_url ? <ExternalLink href={ticket.external_url}>{t("openOriginal")}</ExternalLink> : null}
          </View>
        </View>

        {ticket.branch ? <Text style={styles.muted}>{t("workBranch", { branch: ticket.branch })}</Text> : null}
        {trouble ? <Text style={styles.danger}>{problem(trouble)}</Text> : null}
        <View style={styles.row}>
          {startable ? <Button styles={styles} kind="primary" label={t("action.start")} disabled={!localPath} onPress={() => setStarting(true)} /> : null}
          {actions.map((action) => (
            <Button
              key={action.name}
              styles={styles}
              label={t(`action.${action.name}`)}
              kind={action.name === "reject" ? "danger" : action.main && !startable ? "primary" : undefined}
              onPress={() => setActing(action)}
            />
          ))}
          {mayMove(ticket, me) ? <Button styles={styles} label={t("action.assign")} onPress={() => setAssigning(true)} /> : null}
        </View>
        {startable && !localPath ? (
          <View style={styles.row}>
            <Text style={styles.muted}>{t("startDisabled", { project: ticket.project.name })}</Text>
            <Button styles={styles} label={t("openSettings")} onPress={props.openSettings} />
          </View>
        ) : null}

        {sessions.length ? (
          <View style={styles.section}>
            <Text style={styles.title}>{t("sessions")}</Text>
            {sessions.map((session) => (
              <View key={session.agentId} style={styles.row}>
                <Text style={[styles.text, styles.grow]} numberOfLines={1}>
                  {session.title ?? session.agentId} · {word("agent", session.status)}
                </Text>
                <Button styles={styles} label={t("openSession")} onPress={() => props.navigation?.openAgent({ agentId: session.agentId })} />
              </View>
            ))}
          </View>
        ) : null}

        <Markdown>{ticket.content}</Markdown>

        <View style={styles.section}>
          <Text style={styles.title}>{t("history")}</Text>
          {[...(ticket.events ?? [])].reverse().map((event) => (
            <EventRow key={event.id} styles={styles} event={event} />
          ))}
        </View>
      </ScrollView>
      {acting ? <ActionModal styles={styles} server={server} ticket={ticket} action={acting} onClose={() => setActing(null)} onDone={changed} /> : null}
      {assigning ? <AssignModal styles={styles} server={server} ticket={ticket} me={me} onClose={() => setAssigning(false)} onDone={changed} /> : null}
      {starting && localPath ? (
        <StartModal
          styles={styles}
          server={server}
          ticket={ticket}
          localPath={localPath}
          onClose={() => setStarting(false)}
          onStarted={(agentId) => {
            setStarting(false);
            changed();
            props.navigation?.openAgent({ agentId });
          }}
        />
      ) : null}
    </View>
  );
}

const canStart = (ticket: Ticket, me: Me): boolean =>
  ticket.assignee?.id === me.id ? ticket.status === "ready" || ticket.status === "working" : !ticket.assignee && ticket.status === "ready";

function EventRow({ styles, event }: { styles: Styles; event: TicketEvent }) {
  const { t, word } = useWords();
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
      default:
        return event.kind;
    }
  };
  return (
    <View style={styles.event}>
      <Text style={styles.muted}>
        {[event.user?.name, what(), shortTime(event.created_at), ...(event.public && event.body ? [t("visibleOutside")] : [])].filter(Boolean).join(" · ")}
      </Text>
      {event.body ? <Markdown>{event.body}</Markdown> : null}
    </View>
  );
}

function ActionModal(props: { styles: Styles; server: string; ticket: Ticket; action: Action; onClose(): void; onDone(): void }) {
  const { styles, action } = props;
  const { t, problem } = useWords();
  const toast = useToast();
  const [note, setNote] = useState("");
  const [isPublic, setPublic] = useState(false);
  const [missing, setMissing] = useState(false);
  const move = useRpc(moveTicket);
  const comment = useRpc(commentTicket);
  const send = useMutation({
    mutationFn: (): Promise<unknown> => {
      const target = { server: props.server, id: props.ticket.id };
      const told = isPublic || action.note === "public";
      return action.to ? move({ ...target, status: action.to as Status, note: note.trim(), public: told }) : comment({ ...target, body: note.trim(), public: told });
    },
    onSuccess: props.onDone,
    onError: (error) => toast.error(problem(error)),
  });
  const submit = () => (action.note !== "optional" && !note.trim() ? setMissing(true) : send.mutate());
  return (
    <Modal title={`${t(`action.${action.name}`)} · #${props.ticket.id}`} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        <NoteInput
          styles={styles}
          label={t("note.label")}
          value={note}
          autoFocus
          onChange={(value) => {
            setNote(value);
            setMissing(false);
          }}
          hint={action.note === "public" ? t("note.alwaysPublic") : undefined}
        />
        {missing ? <Text style={styles.danger}>{t("note.required")}</Text> : null}
        {action.note === "public" ? null : <SettingsSwitch label={t("note.public")} value={isPublic} onValueChange={setPublic} />}
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={send.isPending ? t("sending") : t("send")} disabled={send.isPending} onPress={submit} />
          <Button styles={styles} label={t("cancel")} onPress={props.onClose} />
        </View>
      </Modal.Content>
    </Modal>
  );
}
