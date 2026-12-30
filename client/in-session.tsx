import { type PluginAgentPanelProps, type PluginComposerPillItemProps, useAgent, useRpc, useSubscription } from "@getpaseo/plugin/client";
import { ComposerPill, Modal } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Text, View } from "react-native";
import { TICKET_LABEL, getTicket, watchTickets } from "../shared/contracts";
import { type Action, actionsFor } from "./actions";
import { useShared } from "./kept";
import { Button, Trouble, useStacked, useStyles } from "./kit";
import { answer, useWords } from "./messages";
import { NewTicketModal, type Origin } from "./new-ticket";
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
export function TicketPill({ agentId, theme, layout, showTicket }: PluginComposerPillItemProps & { showTicket(): void }) {
  const { t } = useWords();
  const ticket = useTicketOf(agentId);
  const styles = useStyles(theme, layout.compact);
  const [origin, setOrigin] = useShared<Origin | null>(makingKey(agentId), null);
  return (
    <>
      {ticket ? <ComposerPill icon="Ticket" label={t("ticketNumber", { id: ticket.id })} onPress={showTicket} /> : <ComposerPill icon="TicketPlus" label={t("create.pill")} onPress={() => setOrigin({ agentId })} />}
      {origin ? <NewTicketModal styles={styles} origin={origin} onClose={() => setOrigin(null)} onCreated={() => setOrigin(null)} /> : null}
    </>
  );
}

/** Has the session of a ticket answer on it: with the work for the review, any other time as a comment. */
export function ReplyPill({ agentId, theme, layout, openSettings }: PluginComposerPillItemProps & { openSettings(): void }) {
  const { t, problem } = useWords();
  const ticket = useTicketOf(agentId);
  const styles = useStyles(theme, layout.compact);
  const [open, setOpen] = useShared(`replying:${agentId}`, false);
  const load = useRpc(getTicket);
  const queries = useQueryClient();
  const query = useQuery({ queryKey: ["paseo-issues", "ticket", ticket?.server, ticket?.id], queryFn: () => answer(() => load(ticket ?? { server: "", id: 0 })), enabled: open && ticket !== null, retry: false });
  if (!ticket) return null;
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
          canWrite
          writer={agentId}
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
  const { t } = useWords();
  const { agentId } = props.params;
  const { stacked, onLayout } = useStacked(props.layout.compact);
  const styles = useStyles(props.theme, stacked);
  const ticket = useTicketOf(agentId);
  const queries = useQueryClient();
  useSubscription(watchTickets, {}, () => void queries.invalidateQueries({ queryKey: ["paseo-issues"] }));
  const [, setOrigin] = useShared<Origin | null>(makingKey(agentId), null);
  return (
    <View style={styles.screen} onLayout={onLayout}>
      {ticket ? (
        <TicketDetail {...props} params={{}} key={`${ticket.server}#${ticket.id}`} server={ticket.server} id={ticket.id} styles={styles} beside={agentId} />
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
