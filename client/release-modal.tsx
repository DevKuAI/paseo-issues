import { useRpc } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Text, View } from "react-native";
import { type Ticket, releaseTicket, reports } from "../shared/contracts";
import { useKept } from "./kept";
import { Button, Heading, Problem, type Styles, Switch } from "./kit";
import { useWords } from "./messages";
import { OutcomeField } from "./outcome";
import { type Kept, byProject, release, textOf, without } from "./release";

/** Marks what one release brought live, each ticket with its own words for its submitter. */
export function ReleaseModal(props: { styles: Styles; server: string; tickets: readonly Ticket[]; onClose(): void; onChanged(): void }) {
  const { styles } = props;
  const { t, problem } = useWords();
  const toast = useToast();
  // As they were when the dialog opened: the list goes on refreshing behind it, even from another server.
  const [server] = useState(props.server);
  const [tickets, setTickets] = useState(props.tickets);
  const groups = byProject(tickets);
  const [failed, setFailed] = useState<Record<number, string>>({});
  /** By ticket, what the user picked, and what they made of the text it had. */
  const [kept, setKept] = useKept<Kept>(`release:${server}:`, {});
  const change = (ids: readonly number[], part: Kept[number]) => setKept((now) => ({ ...now, ...Object.fromEntries(ids.map((id) => [id, { ...now[id], ...part }])) }));
  // Projects are rarely released together, so with several the user says which, also once only one is left.
  const [all] = useState(groups.length === 1);
  const picked = ({ id }: Ticket) => kept[id]?.on ?? all;
  const said = ({ id, outcome }: Ticket) => textOf(kept[id], outcome ?? "");
  const chosen = tickets.filter(picked);
  const close = () => {
    setKept((now) => without(now, tickets));
    props.onClose();
  };
  const send = useRpc(releaseTicket);
  const run = useMutation({
    mutationFn: () => release(chosen, (ticket) => send({ server, id: ticket.id, updatedAt: ticket.updated_at, ...(reports(ticket) ? { outcome: said(ticket).trim() } : {}) })),
    onSuccess: (errors) => {
      const done = chosen.filter(({ id }) => !(id in errors));
      if (done.length) toast.show(t("release.done", { count: done.length }), { variant: "success" });
      // What is left stays as it was picked, also when the dialog is closed and opened again.
      const left = tickets.filter((ticket) => !done.includes(ticket));
      setKept((now) => ({ ...without(now, done), ...Object.fromEntries(left.map((ticket) => [ticket.id, { ...now[ticket.id], on: chosen.includes(ticket) }])) }));
      props.onChanged();
      if (done.length === chosen.length) return props.onClose();
      setTickets(left);
      setFailed(Object.fromEntries(Object.entries(errors).map(([id, error]) => [id, problem(error)])));
    },
  });
  return (
    <Modal title={t("release.title")} open onOpenChange={(open) => !open && !run.isPending && props.onClose()}>
      <Modal.Content>
        <Text style={styles.muted}>{t("release.hint")}</Text>
        {groups.map(({ project, tickets }) => {
          const ids = tickets.map(({ id }) => id);
          return (
            <View key={project.id} style={styles.section}>
              <Heading styles={styles} level={2}>
                {project.name}
              </Heading>
              {tickets.length > 1 ? <Switch styles={styles} label={t("release.all", { count: tickets.length })} value={tickets.every(picked)} onChange={(on) => change(ids, { on })} disabled={run.isPending} /> : null}
              {tickets.map((ticket) => {
                const on = picked(ticket);
                const silent = reports(ticket) && !said(ticket).trim();
                return (
                  <View key={ticket.id} style={{ gap: 8 }}>
                    <Switch styles={styles} label={`#${ticket.id} ${ticket.title}`} hint={silent ? t("release.silent") : undefined} value={on} onChange={(on) => change([ticket.id], { on })} disabled={run.isPending} />
                    {on && reports(ticket) ? <OutcomeField styles={styles} value={said(ticket)} onChange={(text) => change([ticket.id], { text, of: ticket.outcome ?? "" })} disabled={run.isPending} /> : null}
                    <Problem styles={styles} text={failed[ticket.id] ?? null} />
                  </View>
                );
              })}
            </View>
          );
        })}
        <Problem styles={styles} text={run.error ? problem(run.error) : null} />
        <View style={styles.row}>
          <Button styles={styles} kind="primary" label={run.isPending ? t("sending") : t("release.go", { count: chosen.length })} disabled={run.isPending || !chosen.length} onPress={() => run.mutate()} />
          <Button styles={styles} label={t("cancel")} disabled={run.isPending} onPress={close} />
        </View>
      </Modal.Content>
    </Modal>
  );
}
