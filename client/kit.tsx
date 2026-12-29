import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { type ReactNode, useMemo, useState } from "react";
import { type LayoutChangeEvent, Pressable, Text, View } from "react-native";

type Theme = PluginScreenProps["theme"];

const STATUS_WIDTH = 64;
const GAP = 12;

/** Paseo's text sizes, which follow the user's font size setting. */
export const fontSizes = (theme: Theme) => ({ base: theme.fontSize?.base ?? 14, sm: theme.fontSize?.sm ?? 12 });

/** `compact` also stands for a wide window whose screen is too narrow for columns, see `useStacked`. */
export function useStyles(theme: Theme, compact: boolean) {
  return useMemo(() => {
    const c = theme.colors;
    const { base, sm } = fontSizes(theme);
    const text = { color: c.foreground, fontSize: base, lineHeight: Math.round(base * 1.5) } as const;
    const small = { fontSize: sm, lineHeight: Math.round(sm * 1.5) } as const;
    const pad = compact ? 12 : 16;
    // The plain border is too faint to show where a field is. The focus ring lies on it, not around it.
    const field = { color: c.foreground, fontSize: base, borderWidth: 1, borderColor: c.foregroundMuted, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, backgroundColor: c.surface1, outlineOffset: -1 } as const;
    const column = (width: number) => ({ width: compact ? undefined : width });
    return {
      screen: { flex: 1, backgroundColor: c.surface0 },
      toolbar: { flexDirection: compact ? "column" : "row", alignItems: compact ? "stretch" : "center", gap: 8, padding: pad },
      bar: { flexDirection: "row", alignItems: "center", gap: 8, padding: pad },
      grow: { flex: 1, minWidth: 0 },
      page: { paddingHorizontal: pad, paddingBottom: 32, gap: 20, maxWidth: 860, width: "100%", alignSelf: "center" },
      section: { gap: 8 },
      row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
      card: { borderWidth: 1, borderColor: c.border, borderRadius: 10, padding: 12, gap: 8 },
      option: { borderWidth: 1, borderColor: c.border, borderRadius: 8, padding: 10, gap: 2 },
      optionActive: { borderColor: c.foreground, backgroundColor: c.surface2 },
      event: { gap: 4, paddingVertical: 10, borderTopWidth: 1, borderTopColor: c.border },

      // The table is drawn row by row in a virtualized list: sides on each row, a cap on the first and the last.
      list: { paddingHorizontal: pad, paddingBottom: 24 },
      tabs: { flexDirection: "row", flexWrap: "wrap", columnGap: 20, paddingHorizontal: pad, borderBottomWidth: 1, borderBottomColor: c.border },
      // Over the line under all tabs, so that the chosen one's covers it.
      tab: { flexDirection: "row", alignItems: "center", gap: 6, paddingTop: 12, paddingBottom: 10, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: "transparent" },
      tabHover: { borderBottomColor: c.border },
      tabActive: { borderBottomColor: c.foreground },
      tabText: { color: c.foregroundMuted, fontSize: base },
      tabActiveText: { color: c.foreground, fontWeight: "600" },
      filters: { gap: 8, paddingBottom: 12 },
      sides: { borderLeftWidth: 1, borderRightWidth: 1, borderColor: c.border },
      topCap: { borderTopWidth: 1, borderTopLeftRadius: 10, borderTopRightRadius: 10 },
      bottomCap: { borderBottomWidth: 1, borderBottomLeftRadius: 10, borderBottomRightRadius: 10 },
      head: { backgroundColor: c.surface1 },
      tableRow: {
        flexDirection: compact ? "column" : "row",
        alignItems: compact ? "stretch" : "center",
        gap: compact ? 6 : GAP,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderTopWidth: 1,
        borderTopColor: c.border,
      },
      firstRow: { borderTopWidth: 0 },
      colStatus: { ...column(STATUS_WIDTH), flexDirection: compact ? "row" : "column", gap: compact ? 8 : 0 },
      colTicket: { flex: compact ? undefined : 1, minWidth: 0, gap: 2 },
      colPlace: { ...column(150), flexDirection: compact ? "row" : "column", gap: compact ? 8 : 0 },
      colUpdated: column(86),
      colActions: { ...column(104), flexDirection: "row", gap: 4 },
      nothing: { alignItems: "center", gap: 12, padding: 40 },

      heading: { color: c.foreground, fontSize: theme.fontSize?.xl ?? 20, fontWeight: "600" },
      title: { ...text, fontWeight: "500" },
      text,
      small: { color: c.foreground, ...small },
      muted: { color: c.foregroundMuted, ...small },
      number: { color: c.foregroundMuted, fontSize: sm, fontVariant: ["tabular-nums"] as Array<"tabular-nums"> },
      warning: { color: c.statusWarning, ...small },
      danger: { color: c.statusDanger, ...small },
      empty: { color: c.foregroundMuted, fontSize: base, textAlign: "center", padding: 32 },

      chip: { paddingHorizontal: 10, paddingVertical: compact ? 9 : 6, borderRadius: 999, borderWidth: 1, borderColor: c.border },
      chipActive: { backgroundColor: c.surface2, borderColor: c.foregroundMuted },
      chipActiveText: { color: c.foreground, fontWeight: "600" },
      // Actions share one shape and height; pills are for choices. The primary one is in the page's colors
      // the other way round, as Paseo's own.
      action: { minHeight: compact ? 44 : 36, justifyContent: "center", paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor: c.border },
      actionText: { color: c.foreground, fontSize: base, textAlign: "center" },
      primary: { backgroundColor: c.foreground, borderColor: c.foreground },
      primaryText: { color: c.surface0, fontWeight: "500" },
      dangerText: { color: c.statusDanger },
      switchRow: { flexDirection: "row", alignItems: "center", gap: 16, minHeight: compact ? 44 : 36 },
      track: { width: 36, height: 20, borderRadius: 10, padding: 2, backgroundColor: c.surface2, borderWidth: 1, borderColor: c.foregroundMuted },
      trackOn: { backgroundColor: c.foreground, borderColor: c.foreground },
      thumb: { width: 14, height: 14, borderRadius: 7, backgroundColor: c.foregroundMuted },
      thumbOn: { backgroundColor: c.surface0, transform: [{ translateX: 16 }] },
      icon: { minWidth: compact ? 40 : 30, height: compact ? 40 : 30, paddingHorizontal: 6, borderRadius: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
      tooltip: { position: "absolute", bottom: "100%", right: 0, marginBottom: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6, backgroundColor: c.foreground, zIndex: 10 },
      tooltipText: { color: c.surface0, fontSize: sm },
      hover: { backgroundColor: c.surface2 },
      pressed: { transform: [{ scale: 0.96 }] },
      disabled: { opacity: 0.5 },
      line: field,
      input: { ...field, minHeight: 120, textAlignVertical: "top" },
      colors: { muted: c.foregroundMuted, foreground: c.foreground },
    } as const;
  }, [theme, compact]);
}
export type Styles = ReturnType<typeof useStyles>;

/** Whether columns have to be stacked: `layout.compact` does not know of a narrow screen in a wide window. */
export function useStacked(compact: boolean) {
  const [width, setWidth] = useState(0);
  return { stacked: compact || (width > 0 && width < 680), onLayout: (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width) };
}

/** ARIA props that the web renders and React Native's types do not list. Native reads accessibilityState. */
export const webAria = (props: Record<string, string | boolean | undefined>) => props as object;

type Press = { pressed: boolean; hovered?: boolean };

/** With `active` it is one option of a group, a pill that is pressed or not; else an action. */
export function Button(props: { styles: Styles; label: string; onPress(): void; kind?: "primary" | "danger"; active?: boolean; disabled?: boolean }) {
  const { styles, kind, active, disabled } = props;
  const primary = kind === "primary";
  const option = active !== undefined;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled, selected: active }}
      {...webAria({ "aria-pressed": active })}
      disabled={disabled}
      onPress={props.onPress}
      style={({ pressed, hovered }: Press) => [option ? styles.chip : styles.action, primary && styles.primary, hovered && !disabled && !primary && styles.hover, active && styles.chipActive, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Text style={option ? [styles.muted, active && styles.chipActiveText] : [styles.actionText, primary && styles.primaryText, kind === "danger" && styles.dangerText]}>{props.label}</Text>
    </Pressable>
  );
}

/** The views of a page, underlined like a book's. Buttons for the keyboard and readers, each with what it counts. */
export function Tabs<Value extends string>(props: { styles: Styles; label: string; value: Value; tabs: readonly { value: Value; label: string; icon: string; count?: number }[]; onChange(value: Value): void }) {
  const { styles } = props;
  return (
    <View role="navigation" aria-label={props.label} style={styles.tabs}>
      {props.tabs.map(({ value, label, icon, count }) => {
        const active = value === props.value;
        return (
          <Pressable
            key={value}
            accessibilityRole="button"
            accessibilityLabel={count ? `${label} ${count}` : label}
            accessibilityState={{ selected: active }}
            {...webAria({ "aria-current": active ? "page" : undefined })}
            onPress={() => props.onChange(value)}
            style={({ hovered }: Press) => [styles.tab, hovered && styles.tabHover, active && styles.tabActive]}
          >
            <Icon name={icon} size={15} color={active ? styles.colors.foreground : styles.colors.muted} />
            <Text style={[styles.tabText, active && styles.tabActiveText]}>{label}</Text>
            {count ? <Text style={styles.number}>{count}</Text> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** A switch in a dialog, in line with its fields: the one of Paseo's settings brings the padding of a settings card. */
export function Switch(props: { styles: Styles; label: string; hint?: string; value: boolean; onChange(value: boolean): void }) {
  const { styles, value } = props;
  return (
    <Pressable accessibilityRole="switch" accessibilityLabel={props.label} accessibilityState={{ checked: value }} aria-checked={value} onPress={() => props.onChange(!value)} style={styles.switchRow}>
      <View style={styles.grow}>
        <Text style={styles.text}>{props.label}</Text>
        {props.hint ? <Text style={styles.muted}>{props.hint}</Text> : null}
      </View>
      <View style={[styles.track, value && styles.trackOn]}>
        <View style={[styles.thumb, value && styles.thumbOn]} />
      </View>
    </Pressable>
  );
}

/** An icon whose name shows on hover and focus, or beside it with `showLabel`, where there is no hover. */
export function IconButton(props: { styles: Styles; icon: string; label: string; onPress(): void; showLabel?: boolean; disabled?: boolean }) {
  const { styles } = props;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const named = hovered || focused;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled: props.disabled }}
      disabled={props.disabled}
      onPress={props.onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => [styles.icon, named && styles.hover, pressed && styles.pressed, props.disabled && styles.disabled]}
    >
      <Icon name={props.icon} size={16} color={styles.colors.muted} />
      {props.showLabel ? <Text style={styles.muted}>{props.label}</Text> : null}
      {named && !props.showLabel ? (
        <View style={styles.tooltip} pointerEvents="none">
          <Text style={styles.tooltipText} numberOfLines={1}>
            {props.label}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

/** Options to pick one of, as buttons with a name for the group. */
export function Options<Value extends string>(props: { styles: Styles; label: string; value: Value | null; options: readonly { value: Value; label: string }[]; onChange(value: Value): void; hideLabel?: boolean }) {
  const { styles } = props;
  return (
    <View style={{ gap: 4 }}>
      {props.hideLabel ? null : <Text style={styles.muted}>{props.label}</Text>}
      <View style={styles.row} role="group" aria-label={props.label}>
        {props.options.map(({ value, label }) => (
          <Button key={value} styles={styles} label={label} active={value === props.value} onPress={() => props.onChange(value)} />
        ))}
      </View>
    </View>
  );
}

export function NoteInput(props: { styles: Styles; label: string; value: string; onChange(value: string): void; placeholder?: string; hint?: ReactNode; autoFocus?: boolean; disabled?: boolean }) {
  const { styles } = props;
  return (
    <View style={{ gap: 4 }}>
      <Text style={styles.muted}>{props.label}</Text>
      <TextInput
        accessibilityLabel={props.label}
        style={styles.input}
        value={props.value}
        onChangeText={props.onChange}
        placeholder={props.placeholder}
        placeholderTextColor={styles.colors.muted}
        multiline
        autoFocus={props.autoFocus}
        editable={!props.disabled}
      />
      {props.hint ? <Text style={styles.muted}>{props.hint}</Text> : null}
    </View>
  );
}

/** "12-29 09:05" in the device's time zone. */
export function shortTime(iso: string): string {
  const date = new Date(iso);
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}
