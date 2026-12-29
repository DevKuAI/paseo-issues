import { useRpc } from "@getpaseo/plugin/client";
import { Modal, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { type Me, type Ticket, assignTicket, prepareHandover, writeHandover } from "../shared/contracts";
import { Button, NoteInput, Options, type Styles, Switch } from "./kit";
import { useWords } from "./messages";

const NOBODY = "0";

/** Gives a ticket to someone else, with the work so far when there is some on this host. */
export function AssignModal(props: { styles: Styles; server: string; ticket: Ticket; me: Me; onClose(): void; onDone(): void }) {
  const { styles, server, ticket } = props;
  const { t, problem } = useWords();
  const toast = useToast();
  const target = { server, id: ticket.id };
  const load = useRpc(prepareHandover);
  const prepared = useQuery({
    queryKey: ["paseo-issues", "handover", server, ticket.id],
    queryFn: () => load(target),
    refetchInterval: ({ state }) => (state.data?.draft?.state === "writing" ? 2_000 : 15_000),
    gcTime: 0,
    retry: false,
  });
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [withWork, setWithWork] = useState(true);
  const [missing, setMissing] = useState(false);

  const { people = [], work = null, canWrite = false, draft = null } = prepared.data ?? {};
  const writing = draft?.state === "writing";
  // The note lands in the field once, for the user to correct; it is not put over what they typed since.
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked || writing || !draft) return;
    setAsked(false);
    if (draft.state === "written") setNote((typed) => (typed.trim() ? `${typed.trim()}\n\n${draft.text}` : draft.text));
    else toast.error(t("assign.writeFailed"));
  }, [asked, writing, draft, toast, t]);

  const ask = useRpc(writeHandover);
  const write = useMutation({
    mutationFn: () => ask(target),
    onSuccess: async () => {
      await prepared.refetch();
      setAsked(true);
    },
    onError: (error) => toast.error(problem(error)),
  });

  const toSomeone = to !== "" && to !== NOBODY;
  const push = toSomeone && work && withWork ? { branch: work.branch, head: work.head } : null;
  const blocked = push !== null && (work?.uncommitted ?? 0) > 0;
  const give = useRpc(assignTicket);
  const send = useMutation({
    mutationFn: () => give({ ...target, userId: to === NOBODY ? null : Number(to), note: note.trim(), push }),
    onSuccess: props.onDone,
    onError: (error) => {
      toast.error(problem(error));
      void prepared.refetch();
    },
  });
  const others = people.filter(({ id }) => id !== ticket.assignee?.id);
  return (
    <Modal title={t("assign.title", { id: ticket.id })} open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content>
        {prepared.isError ? <Text style={styles.danger}>{problem(prepared.error)}</Text> : null}
        {prepared.isPending ? <Text style={styles.muted}>{t("loading")}</Text> : null}
        <Options
          styles={styles}
          label={t("assign.to")}
          value={to}
          options={[
            ...others.map(({ id, name }) => ({ label: id === props.me.id ? t("assign.me", { name }) : name, value: String(id) })),
            ...(ticket.assignee && prepared.data ? [{ label: t("assign.nobody"), value: NOBODY }] : []),
          ]}
          onChange={(value) => {
            setTo(value);
            setMissing(false);
          }}
        />
        {missing ? <Text style={styles.danger}>{t("assign.choose")}</Text> : null}
        <NoteInput styles={styles} label={t("assign.note")} value={note} onChange={setNote} hint={t("assign.noteHint")} />
        {canWrite ? (
          <View style={styles.row}>
            <Button styles={styles} label={writing || write.isPending ? t("assign.writing") : t("assign.write")} disabled={writing || write.isPending} onPress={() => write.mutate()} />
          </View>
        ) : null}
        {work && toSomeone ? (
          <>
            <Switch
              styles={styles}
              label={t("assign.push", { branch: work.branch })}
              hint={work.pushed ? t("assign.pushed") : t("assign.pushHint")}
              value={withWork}
              onChange={setWithWork}
            />
            {blocked ? <Text style={styles.danger}>{t("assign.uncommitted", { count: work.uncommitted })}</Text> : null}
          </>
        ) : null}
        <View style={styles.row}>
          <Button
            styles={styles}
            kind="primary"
            label={send.isPending ? t("sending") : push ? t("assign.sendPush") : t("assign.send")}
            disabled={send.isPending || writing || blocked || prepared.isPending}
            onPress={() => (to ? send.mutate() : setMissing(true))}
          />
          <Button styles={styles} label={t("cancel")} onPress={props.onClose} />
        </View>
      </Modal.Content>
    </Modal>
  );
}
