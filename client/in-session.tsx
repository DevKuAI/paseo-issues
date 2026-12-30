import { type PluginAgentPanelProps, type PluginComposerPillItemProps, useAgent, useRpc, useSubscription } from "@getpaseo/plugin/client";
import { ComposerPill, Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { LINKED_LABEL, TICKET_LABEL, getTicket, inScope, linkSession, listTickets, unconfirmed, unlinkSession, watchTickets } from "../shared/contracts";
import { type Action, actionsFor } from "./actions";
import { MARK } from "./icon";
import { useShared } from "./kept";
import { Button, Problem, type Styles, Trouble, useStacked, useStyles } from "./kit";
import { answer, useWords } from "./messages";
import { NewTicketModal, type Origin, draftingKey, useDraft, useMade } from "./new-ticket";
import { ActionModal, TicketDetail } from "./ticket-detail";

/** The ticket that a session was started for, by the label the plugin gave it. */
function useTicketOf(agentId: string): { server: string; id: number } | null {
  const label = useAgent(agentId, (agent) => agent.labels[TICKET_LABEL]);
  if (!label) return null;
  const at = label.lastIndexOf("#");
  return { server: label.slice(0, at), id: Number(label.slice(at + 1)) };
}

/** What a new ticket is being made from above a session: /ticket opens the same dialog as the pill. */
export const makingKey = (agentId: string): string => `making:${agentId}`;

/** Shows the ticket beside its session, where all that can be done with it is at hand, or makes one of a session without. */
export function TicketPill({ agentId, theme, layout, showTicket, openScreen }: PluginComposerPillItemProps & { showTicket(): void }) {
  const { t } = useWords();
  const ticket = useTicketOf(agentId);
  const styles = useStyles(theme, layout.compact);
  const [origin, setOrigin] = useShared<Origin | null>(makingKey(agentId), null);
  const [drafting] = useShared<string | null>(draftingKey(agentId), null);
  const state = useDraft(drafting, ticket ? null : agentId).data?.state;
  const made = useMade(agentId);
  const label = state === "writing" ? t("create.pillWriting") : state === "written" ? t("create.pillWritten") : made ? t("create.pillMade", { id: made.id }) : t("create.pill");
  return (
    <>
      {ticket ? <ComposerPill icon={MARK} label={t("ticketNumber", { id: ticket.id })} onPress={showTicket} /> : <ComposerPill icon="TicketPlus" label={label} onPress={() => setOrigin({ agentId })} />}
      {origin ? <NewTicketModal styles={styles} origin={origin} onClose={() => setOrigin(null)} onCreated={() => setOrigin(null)} openTicket={({ server, id }) => openScreen({ screenId: "tickets", params: { server, id: String(id) } })} /> : null}
    </>
  );
}

/** Gives a session that was not started for a ticket one of the user's, or one that nobody has yet. */
function LinkModal({ styles, agentId, onClose, onLinked, openSettings }: { styles: Styles; agentId: string; onClose(): void; onLinked(): void; openSettings(): void }) {
  const { t, word, problem } = useWords();
  const toast = useToast();
  const load = useRpc(listTickets);
  const query = useQuery({ queryKey: ["paseo-issues", "list", null], queryFn: () => answer(() => load({ closed: null })), retry: false });
  const { value, refused } = query.data ?? {};
  const trouble = query.error ?? refused;
  const mine = value?.tickets.filter((ticket) => inScope(ticket, "mine", value.me) && !["triage", "needs_info"].includes(ticket.status) && !unconfirmed(ticket)) ?? [];
  const free = value?.tickets.filter((ticket) => !ticket.assignee && ticket.status === "ready" && !unconfirmed(ticket)) ?? [];
  const run = useRpc(linkSession);
  const link = useMutation({
    mutationFn: (id: number) => run({ server: value?.server ?? "", id, agentId }),
    onSuccess: (_, id) => {
      toast.show(t("link.done", { id }), { variant: "success" });
      onLinked();
    },
  });
  return (
    <Modal title={t("link.title")} open onOpenChange={(open) => !open && onClose()}>
      <Modal.Content>
        {trouble ? <Trouble styles={styles} text={problem(trouble)} busy={query.isFetching} onRetry={() => void query.refetch()} openSettings={openSettings} /> : null}
        {!value && !trouble ? <Text style={styles.muted}>{t("loading")}</Text> : null}
        {value ? <Text style={styles.muted}>{t(mine.length || free.length ? "link.hint" : "link.none")}</Text> : null}
        <Problem styles={styles} text={link.error ? problem(link.error) : null} />
        {[...mine, ...free].map((ticket) => (
          <Pressable
            key={ticket.id}
            accessibilityRole="button"
            accessibilityLabel={`#${ticket.id} ${ticket.title}`}
            disabled={link.isPending}
            onPress={() => link.mutate(ticket.id)}
            style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.option, hovered && styles.hover]}
          >
            <Text style={styles.title} numberOfLines={2}>
              #{ticket.id} {ticket.title}
            </Text>
            <Text style={styles.muted}>{[ticket.project.name, word("status", ticket.status), ticket.assignee ? null : t("unassigned")].filter(Boolean).join(" · ")}</Text>
          </Pressable>
        ))}
      </Modal.Content>
    </Modal>
  );
}

/** Beside `TicketPill`: gives a session without a ticket one that is there, or has the session of a ticket answer on it. */
export function ReplyPill(props: PluginComposerPillItemProps & { openSettings(): void; showTicket(): void }) {
  const { agentId, openSettings } = props;
  const { t } = useWords();
  const ticket = useTicketOf(agentId);
  const styles = useStyles(props.theme, props.layout.compact);
  const [linking, setLinking] = useState(false);
  if (ticket) return <Reply {...props} ticket={ticket} styles={styles} />;
  return (
    <>
      <ComposerPill icon="Link" label={t("link.pill")} onPress={() => setLinking(true)} />
      {linking ? (
        <LinkModal
          styles={styles}
          agentId={agentId}
          openSettings={openSettings}
          onClose={() => setLinking(false)}
          onLinked={() => {
            setLinking(false);
            props.showTicket();
          }}
        />
      ) : null}
    </>
  );
}

/** Has the session of a ticket answer on it: with the work for the review, any other time as a comment. */
function Reply({ agentId, openSettings, ticket, styles }: { agentId: string; openSettings(): void; ticket: { server: string; id: number }; styles: Styles }) {
  const { t, problem } = useWords();
  const [open, setOpen] = useShared(`replying:${agentId}`, false);
  const load = useRpc(getTicket);
  const queries = useQueryClient();
  const query = useQuery({ queryKey: ["paseo-issues", "ticket", ticket.server, ticket.id], queryFn: () => answer(() => load(ticket)), enabled: open, retry: false });
  const close = () => setOpen(false);
  const { value, refused } = query.data ?? {};
  const trouble = query.error ?? refused;
  const actions: readonly Action[] = value ? actionsFor(value.ticket) : [];
  const action = actions.find(({ name }) => name === "submit") ?? actions.find(({ name }) => name === "comment");
  return (
    <>
      <ComposerPill icon="MessageSquareReply" label={t("reply.pill")} onPress={() => setOpen(true)} />
      {open && value && action ? (
        <ActionModal
          styles={styles}
          server={ticket.server}
          ticket={value.ticket}
          action={action}
          work={null}
          canTell={false}
          writer={agentId}
          auto
          beside={agentId}
          onClose={close}
          onDone={() => {
            close();
            void queries.invalidateQueries({ queryKey: ["paseo-issues"] });
          }}
        />
      ) : open ? (
        <Modal title={t("reply.pill")} open onOpenChange={(shown) => !shown && close()}>
          <Modal.Content>{trouble ? <Trouble styles={styles} text={problem(trouble)} busy={query.isFetching} onRetry={() => void query.refetch()} openSettings={openSettings} /> : <Text style={styles.muted}>{t("loading")}</Text>}</Modal.Content>
        </Modal>
      ) : null}
    </>
  );
}

/** The ticket of a session, beside it. */
export function TicketPanel(props: PluginAgentPanelProps & { openSettings(): void }) {
  const { t, problem } = useWords();
  const { agentId } = props.params;
  const { stacked, onLayout } = useStacked(props.layout.compact);
  const styles = useStyles(props.theme, stacked);
  const ticket = useTicketOf(agentId);
  const queries = useQueryClient();
  useSubscription(watchTickets, {}, () => void queries.invalidateQueries({ queryKey: ["paseo-issues"] }));
  const [, setOrigin] = useShared<Origin | null>(makingKey(agentId), null);
  const linked = Boolean(useAgent(agentId, (agent) => agent.labels[LINKED_LABEL]));
  const undo = useRpc(unlinkSession);
  const unlink = useMutation({ mutationFn: () => undo({ agentId }) });
  return (
    <View style={styles.screen} onLayout={onLayout}>
      <Problem styles={styles} text={unlink.error ? problem(unlink.error) : null} />
      {ticket ? (
        <TicketDetail {...props} params={{}} key={`${ticket.server}#${ticket.id}`} server={ticket.server} id={ticket.id} styles={styles} beside={agentId} unlink={linked ? () => unlink.mutate() : undefined} />
      ) : (
        <View style={styles.page}>
          <Text style={styles.muted}>{t("create.noTicket")}</Text>
          <View style={styles.row}>
            <Button styles={styles} kind="primary" label={t("create.pill")} onPress={() => setOrigin({ agentId })} />
          </View>
        </View>
      )}
    </View>
  );
}
