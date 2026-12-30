import { type PluginSidebarItemProps, useRpc, useSettings, useSubscription } from "@getpaseo/plugin/client";
import { Icon, SidebarRow } from "@getpaseo/plugin/client/ui";
import { useCallback, useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { type Scope, type Status, countTickets, preferences, watchTickets } from "../shared/contracts";
import { MARK } from "./icon";
import { fontSizes } from "./kit";
import { useWords } from "./messages";

const EVERY_MS = 60_000;
/** Each is one view of the list: what is free to take, then the user's own by status. */
const CELLS: readonly { scope: Scope; status?: Status; alert?: boolean }[] = [
  { scope: "free", alert: true },
  { scope: "mine", status: "ready" },
  { scope: "mine", status: "working" },
  { scope: "mine", status: "review", alert: true },
  { scope: "mine", status: "accepted" },
];
type Counts = { free: number; mine: Readonly<Record<string, number>> };
/** What waits for the user, not what is under way or waits for the reporter. */
const waiting = ({ free, mine }: Counts): number => free + (["triage", "ready", "review", "accepted"] as const).reduce((sum, status) => sum + (mine[status] ?? 0), 0);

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
  const total = counts ? waiting(counts) : 0;
  const name = total ? t("waiting", { count: total }) : t("tickets");
  if (settings.status === "ready" && settings.values.sidebarOverview) return <Overview {...props} counts={counts} total={total} name={name} />;
  const { theme, currentScreen, openScreen } = props;
  return (
    <SidebarRow
      icon={MARK}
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

/** A card with the total, and cells that each open the list on what they count. Without a server it keeps its shape, and the list says what to do. */
function Overview(props: PluginSidebarItemProps & { counts: Counts | null; total: number; name: string }) {
  const { theme, layout, currentScreen, openScreen, counts, total } = props;
  const { t, word } = useWords();
  const c = theme.colors;
  const { base, sm } = fontSizes(theme);
  const shown = currentScreen?.screenId === "tickets" ? (currentScreen.params ?? {}) : null;
  const height = layout.compact ? 44 : 32;
  return (
    <View style={{ marginHorizontal: layout.compact ? 2 : 8, marginVertical: 4, paddingVertical: 8, paddingHorizontal: 4, gap: 4, borderRadius: 12, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface1 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.name}
        accessibilityState={{ selected: shown !== null }}
        onPress={() => openScreen({ screenId: "tickets" })}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => ({ flexDirection: "row", alignItems: "center", gap: 8, minHeight: height, paddingHorizontal: 10, borderRadius: 8, backgroundColor: hovered ? c.surface2 : undefined })}
      >
        <Icon icon={MARK} size={15} color={shown ? c.foreground : c.foregroundMuted} />
        <Text style={{ flex: 1, color: c.foreground, fontSize: base, fontWeight: shown ? "600" : "500" }}>{t("tickets")}</Text>
        {total ? <Text style={{ color: c.foregroundMuted, fontSize: sm, fontVariant: ["tabular-nums"] }}>{total}</Text> : null}
      </Pressable>
      <View role="group" aria-label={t("tickets")} style={{ flexDirection: "row" }}>
        {CELLS.map(({ scope, status, alert }) => {
          const count = !counts ? null : status ? (counts.mine[status] ?? 0) : counts.free;
          const active = shown?.scope === scope && shown.status === status;
          const label = status ? word("status", status) : t("scope.free");
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={count === null ? label : `${label} ${count}`}
              accessibilityState={{ selected: active }}
              // A new `at` sets the filter again even when the list is already open.
              onPress={() => openScreen({ screenId: "tickets", params: { scope, ...(status ? { status } : {}), at: String(Date.now()) } })}
              style={({ hovered }: { pressed: boolean; hovered?: boolean }) => ({ flexBasis: 0, flexGrow: 1, minHeight: 44, paddingVertical: 4, alignItems: "center", gap: 2, borderRadius: 8, backgroundColor: active || hovered ? c.surface2 : undefined })}
            >
              <Text style={{ color: !count ? c.foregroundMuted : alert ? c.statusWarning : c.foreground, fontSize: base, fontWeight: "600", fontVariant: ["tabular-nums"] }}>{count ?? "–"}</Text>
              <Text numberOfLines={2} style={{ color: c.foregroundMuted, fontSize: sm, textAlign: "center" }}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
