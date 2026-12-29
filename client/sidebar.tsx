import { type PluginSidebarItemProps, useRpc, useSettings, useSubscription } from "@getpaseo/plugin/client";
import { Icon, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type Status, countTickets, preferences, watchTickets } from "../shared/contracts";
import { fontSizes } from "./kit";
import { useWords } from "./messages";

const EVERY_MS = 60_000;
/** What waits for the user. Work under way is shown, and does not count. */
const CELLS: readonly { status: Status; waits: boolean; alert?: boolean }[] = [
  { status: "triage", waits: true, alert: true },
  { status: "ready", waits: true },
  { status: "working", waits: false },
  { status: "review", waits: true, alert: true },
  { status: "accepted", waits: true },
];
type Counts = Readonly<Record<string, number>>;

/** Read at once when this host changes a ticket, and now and then for what others do. A failed read shows none; the screen says why. */
function useCounts(): Counts | null {
  const read = useRpc(countTickets);
  const [counts, setCounts] = useState<Counts | null>(null);
  const load = useCallback(
    () =>
      void read({}).then(
        (result) => setCounts(result.counts),
        () => setCounts(null),
      ),
    [read],
  );
  useSubscription(watchTickets, {}, load);
  useEffect(() => {
    load();
    const timer = setInterval(load, EVERY_MS);
    return () => clearInterval(timer);
  }, [load]);
  return counts;
}

export function TicketsSidebar(props: PluginSidebarItemProps) {
  const { t } = useWords();
  const settings = useSettings(preferences);
  const counts = useCounts();
  const total = counts ? CELLS.reduce((sum, { status, waits }) => sum + (waits ? (counts[status] ?? 0) : 0), 0) : 0;
  const name = total ? t("waiting", { count: total }) : t("tickets");
  if (counts && settings.status === "ready" && settings.values.sidebarOverview) return <Overview {...props} counts={counts} total={total} name={name} />;
  const { theme, currentScreen, openScreen } = props;
  return (
    <SidebarRow
      icon="Ticket"
      active={currentScreen?.screenId === "tickets"}
      trailing={
        total ? (
          <Text accessibilityLabel={name} style={{ color: theme.colors.foregroundMuted, fontSize: fontSizes(theme).sm, fontVariant: ["tabular-nums"] }}>
            {total}
          </Text>
        ) : undefined
      }
      onPress={() => openScreen({ screenId: "tickets" })}
    />
  );
}

/** A card with the total, and a cell for each status that opens the list on it. */
function Overview(props: PluginSidebarItemProps & { counts: Counts; total: number; name: string }) {
  const { theme, layout, currentScreen, openScreen, counts, total } = props;
  const { t, word } = useWords();
  const c = theme.colors;
  const { base, sm } = fontSizes(theme);
  const shown = currentScreen?.screenId === "tickets" ? (currentScreen.params ?? {}) : null;
  const height = layout.compact ? 44 : 32;
  return (
    <View style={{ marginHorizontal: layout.compact ? 2 : 8, marginVertical: 4, padding: 8, gap: 4, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.name}
        accessibilityState={{ selected: shown !== null }}
        onPress={() => openScreen({ screenId: "tickets" })}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => ({ flexDirection: "row", alignItems: "center", gap: 8, minHeight: height, paddingHorizontal: 6, borderRadius: 8, backgroundColor: hovered ? c.surface2 : undefined })}
      >
        <Icon name="Ticket" size={15} color={shown ? c.foreground : c.foregroundMuted} />
        <Text style={{ flex: 1, color: c.foreground, fontSize: base, fontWeight: shown ? "600" : "500" }}>{t("tickets")}</Text>
        {total ? <Text style={{ color: c.foregroundMuted, fontSize: sm, fontVariant: ["tabular-nums"] }}>{total}</Text> : null}
      </Pressable>
      <View role="group" aria-label={t("tickets")} style={{ flexDirection: "row", gap: 2 }}>
        {CELLS.map(({ status, alert }) => {
          const count = counts[status] ?? 0;
          const active = shown?.status === status;
          return (
            <Pressable
              key={status}
              accessibilityRole="button"
              accessibilityLabel={`${word("status", status)} ${count}`}
              accessibilityState={{ selected: active }}
              // A new `at` sets the filter again even when the list is already open.
              onPress={() => openScreen({ screenId: "tickets", params: { status, at: String(Date.now()) } })}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => ({ flexBasis: 0, flexGrow: 1, minHeight: 44, alignItems: "center", justifyContent: "center", gap: 2, borderRadius: 8, backgroundColor: active || hovered ? c.surface2 : undefined })}
            >
              <Text style={{ color: !count ? c.foregroundMuted : alert ? c.statusWarning : c.foreground, fontSize: base, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{count}</Text>
              <Text numberOfLines={1} style={{ color: c.foregroundMuted, fontSize: sm }}>
                {word("status", status)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
