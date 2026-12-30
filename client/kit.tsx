import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, Markdown, TextInput } from "@getpaseo/plugin/client/ui";
import { type ReactNode, type Ref, useEffect, useId, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, type LayoutChangeEvent, Pressable, Text, type TextInput as NativeTextInput, View } from "react-native";

import { useWords } from "./messages";
import { demote } from "./text";

type Theme = PluginScreenProps["theme"];

const STATUS_WIDTH = 64;
const GAP = 12;
/** Of the web alone: native ignores it and changes at once. */
const MOVES = { transitionProperty: "transform", transitionDuration: "150ms", transitionTimingFunction: "ease-out" } as object;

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
      // Stays at the top of a page. In line with it, the icon's own padding lies outside, and the page's gap within.
      pageBar: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: pad, marginHorizontal: -6, marginBottom: -20, backgroundColor: c.surface0 },
      grow: { flex: 1, minWidth: 0 },
      // Beside its buttons as long as there is room, else above them.
      reason: { flexGrow: 1, flexShrink: 1, flexBasis: 240 },
      page: { paddingHorizontal: pad, paddingBottom: 32, gap: 20, maxWidth: 860, width: "100%", alignSelf: "center" },
      section: { gap: 8 },
      row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 },
      card: { borderWidth: 1, borderColor: c.border, borderRadius: 10, padding: 12, gap: 8 },
      option: { borderWidth: 1, borderColor: c.border, borderRadius: 8, padding: 10, gap: 2 },
      optionActive: { borderColor: c.foreground, backgroundColor: c.surface2 },
      attachments: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
      attachment: { width: 120, gap: 2 },
      preview: { height: 88, borderWidth: 1, borderColor: c.border, borderRadius: 8, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: c.surface1 },
      picture: { width: "100%", height: "100%" },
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
      colUpdated: column(100),
      colActions: { ...column(104), flexDirection: "row", gap: 4 },
      /** Where an action would be that this row does not have, so that each keeps its place. */
      noAction: { width: 30 },
      welcome: { paddingHorizontal: pad, paddingTop: 48, gap: 12, maxWidth: 480, width: "100%", alignSelf: "center" },
      waiting: { flexDirection: "row", alignItems: "flex-start", gap: 12, padding: 12, borderRadius: 8, backgroundColor: c.surface2 },
      nothing: { alignItems: "center", gap: 12, padding: 40 },

      heading: { color: c.foreground, fontSize: theme.fontSize?.xl ?? 20, fontWeight: "600" },
      code: { color: c.foreground, fontSize: theme.fontSize?.["3xl"] ?? 28, fontWeight: "600", letterSpacing: 2, fontVariant: ["tabular-nums"] as Array<"tabular-nums"> },
      title: { ...text, fontWeight: "500" },
      text,
      small: { color: c.foreground, ...small },
      muted: { color: c.foregroundMuted, ...small },
      number: { color: c.foregroundMuted, fontSize: sm, fontVariant: ["tabular-nums"] as Array<"tabular-nums"> },
      warning: { color: c.statusWarning, ...small },
      danger: { color: c.statusDanger, ...small },
      empty: { color: c.foregroundMuted, fontSize: base, textAlign: "center", padding: 32 },

      chip: { ...MOVES, paddingHorizontal: 10, paddingVertical: compact ? 9 : 6, borderRadius: 999, borderWidth: 1, borderColor: c.border },
      chipActive: { backgroundColor: c.surface2, borderColor: c.foregroundMuted },
      chipActiveText: { color: c.foreground, fontWeight: "600" },
      // Actions share one shape and height; pills are for choices. The primary one is in the page's colors
      // the other way round, as Paseo's own.
      action: { ...MOVES, minHeight: compact ? 44 : 36, justifyContent: "center", paddingHorizontal: 14, borderRadius: 8, borderWidth: 1, borderColor: c.border },
      actionText: { color: c.foreground, fontSize: base, textAlign: "center" },
      primary: { backgroundColor: c.foreground, borderColor: c.foreground },
      primaryText: { color: c.surface0, fontWeight: "500" },
      dangerText: { color: c.statusDanger },
      switchRow: { flexDirection: "row", alignItems: "center", gap: 16, minHeight: compact ? 44 : 36 },
      track: { width: 36, height: 20, borderRadius: 10, padding: 2, backgroundColor: c.surface2, borderWidth: 1, borderColor: c.foregroundMuted },
      trackOn: { backgroundColor: c.foreground, borderColor: c.foreground },
      thumb: { width: 14, height: 14, borderRadius: 7, backgroundColor: c.foregroundMuted },
      thumbMoves: MOVES,
      thumbOn: { backgroundColor: c.surface0, transform: [{ translateX: 16 }] },
      icon: { ...MOVES, minWidth: compact ? 40 : 30, height: compact ? 40 : 30, paddingHorizontal: 6, borderRadius: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
      tooltip: { position: "absolute", bottom: "100%", right: 0, marginBottom: 4, paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6, backgroundColor: c.foreground, zIndex: 10 },
      tooltipText: { color: c.surface0, fontSize: sm },
      hover: { backgroundColor: c.surface2 },
      pressed: { transform: [{ scale: 0.96 }] },
      disabled: { opacity: 0.5 },
      line: field,
      // As high as its text, within limits: native does so by itself, a browser with fieldSizing.
      input: { ...field, ...({ fieldSizing: "content" } as object), minHeight: 120, maxHeight: 420, textAlignVertical: "top" },
      seen: { minHeight: 120, borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8 },
      labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
      invalid: { borderColor: c.statusDanger, outlineColor: c.statusDanger },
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

/** Props that the web renders and React Native's types do not list. Native reads accessibilityState. */
export const webOnly = (props: Record<string, unknown>) => props as object;

/** Why nothing, or nothing new, could be read, with the two ways out. */
export function Trouble(props: { styles: Styles; text: string; busy: boolean; onRetry(): void; openSettings(): void }) {
  const { styles } = props;
  const { t } = useWords();
  return (
    <View style={styles.row}>
      <Text role="alert" style={[styles.danger, styles.reason]}>
        {props.text}
      </Text>
      <Button styles={styles} label={t("retry")} disabled={props.busy} onPress={props.onRetry} />
      <Button styles={styles} label={t("openSettings")} onPress={props.openSettings} />
    </View>
  );
}

/** For what the keyboard and readers should go on from: it takes the focus once `when` holds. */
export function useFocus<Element extends { focus(): void }>(when: boolean): Ref<Element> {
  const ref = useRef<Element>(null);
  useEffect(() => {
    if (when) ref.current?.focus();
  }, [when]);
  return ref;
}

/** A heading for readers too. The one of a page takes the focus when the page opens, or with `later` once that is over. */
export function Heading({ styles, level, later = false, children }: { styles: Styles; level: 1 | 2; later?: boolean; children: ReactNode }) {
  const ref = useFocus<Text>(level === 1 && !later);
  return (
    <Text ref={ref} role="heading" {...webOnly({ "aria-level": level, tabIndex: level === 1 ? -1 : undefined })} style={level === 1 ? styles.heading : styles.title}>
      {children}
    </Text>
  );
}

/** What went wrong, read out at once, and there until the next try: often it says what to do. */
export function Problem({ styles, text }: { styles: Styles; text: string | null }) {
  return text ? (
    <Text role="alert" style={styles.danger}>
      {text}
    </Text>
  ) : null;
}

/** A text is on its way: in the place of the empty field it will fill, which would look like nothing came. */
export function Waiting({ styles, text, hint }: { styles: Styles; text: string; hint?: string }) {
  return (
    <View role="status" style={styles.waiting}>
      <ActivityIndicator size="small" color={styles.colors.foreground} />
      <View style={[styles.grow, { gap: 2 }]}>
        <Text style={styles.title}>{text}</Text>
        {hint ? <Text style={styles.muted}>{hint}</Text> : null}
      </View>
    </View>
  );
}

type Press = { pressed: boolean; hovered?: boolean };

/** With `active` it is one option of a group, a pill that is pressed or not; else an action. */
export function Button(props: { styles: Styles; label: string; onPress(): void; kind?: "primary" | "danger"; active?: boolean; disabled?: boolean; expanded?: boolean; pressRef?: Ref<View> }) {
  const { styles, kind, active, disabled, expanded } = props;
  const primary = kind === "primary";
  const option = active !== undefined;
  return (
    <Pressable
      ref={props.pressRef}
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ disabled, selected: active, expanded }}
      {...webOnly({ "aria-pressed": active, "aria-expanded": expanded })}
      disabled={disabled}
      onPress={props.onPress}
      style={({ pressed, hovered }: Press) => [option ? styles.chip : styles.action, primary && styles.primary, hovered && !disabled && !primary && styles.hover, active && styles.chipActive, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Text style={option ? [styles.muted, active && styles.chipActiveText] : [styles.actionText, primary && styles.primaryText, kind === "danger" && styles.dangerText]}>{props.label}</Text>
    </Pressable>
  );
}

/** The views of a page, underlined like a book's. Buttons for the keyboard and readers, each with what it counts. */
export function Tabs<Value extends string>(props: { styles: Styles; label: string; value: Value; tabs: readonly { value: Value; label: string; icon: string; count?: number }[]; onChange(value: Value): void; takeFocus?: boolean }) {
  const { styles } = props;
  const chosen = useFocus<View>(props.takeFocus ?? false);
  return (
    <View role="navigation" aria-label={props.label} style={styles.tabs}>
      {props.tabs.map(({ value, label, icon, count }) => {
        const active = value === props.value;
        return (
          <Pressable
            key={value}
            ref={active ? chosen : undefined}
            accessibilityRole="button"
            accessibilityLabel={count ? `${label} ${count}` : label}
            accessibilityState={{ selected: active }}
            {...webOnly({ "aria-current": active ? "page" : undefined })}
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
export function Switch(props: { styles: Styles; label: string; hint?: string; value: boolean; onChange(value: boolean): void; disabled?: boolean }) {
  const { styles, value, disabled } = props;
  const still = useStill();
  // On the web a Pressable takes the space key only as a button.
  const onKeyDown = (event: { key: string; repeat?: boolean; preventDefault(): void }) => {
    if (event.key !== " " || disabled) return;
    event.preventDefault();
    if (!event.repeat) props.onChange(!value);
  };
  return (
    <View {...webOnly({ onKeyDown })}>
      <Pressable accessibilityRole="switch" accessibilityLabel={props.label} accessibilityState={{ checked: value, disabled }} aria-checked={value} disabled={disabled} onPress={() => props.onChange(!value)} style={[styles.switchRow, disabled && styles.disabled]}>
        <View style={styles.grow}>
          <Text style={styles.text}>{props.label}</Text>
          {props.hint ? <Text style={styles.muted}>{props.hint}</Text> : null}
        </View>
        <View style={[styles.track, value && styles.trackOn]}>
          <View style={[styles.thumb, !still && styles.thumbMoves, value && styles.thumbOn]} />
        </View>
      </Pressable>
    </View>
  );
}

/** Whether the user asked their system for less motion. */
function useStill(): boolean {
  const [still, setStill] = useState(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", setStill);
    return () => listener.remove();
  }, []);
  return still;
}

/** An icon whose name shows on hover and focus, or beside it with `showLabel`, where there is no hover. `about` tells readers which of many it is. */
export function IconButton(props: { styles: Styles; icon: string; label: string; about?: string; onPress(): void; showLabel?: boolean; disabled?: boolean }) {
  const { styles } = props;
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const named = hovered || focused;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.about ? `${props.label} ${props.about}` : props.label}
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
export function Options<Value extends string>(props: { styles: Styles; label: string; value: Value | null; options: readonly { value: Value; label: string }[]; onChange(value: Value): void; hideLabel?: boolean; disabled?: boolean; hint?: string; error?: string | null; firstRef?: Ref<View> }) {
  const { styles } = props;
  const errorId = useId();
  return (
    <View style={{ gap: 4 }}>
      {props.hideLabel ? null : <Text style={styles.muted}>{props.label}</Text>}
      <View style={styles.row} role="group" aria-label={props.label} {...webOnly({ "aria-describedby": props.error ? errorId : undefined })}>
        {props.options.map(({ value, label }, index) => (
          <Button key={value} pressRef={index ? undefined : props.firstRef} styles={styles} label={label} active={value === props.value} disabled={props.disabled} onPress={() => props.onChange(value)} />
        ))}
      </View>
      {props.hint ? <Text style={styles.muted}>{props.hint}</Text> : null}
      {props.error ? (
        <Text id={errorId} role="alert" style={styles.danger}>
          {props.error}
        </Text>
      ) : null}
    </View>
  );
}

/** With `markdown` the user can look at the text as others will see it. */
export function Field(props: { markdown?: boolean; styles: Styles; label: string; value: string; onChange(value: string): void; placeholder?: string; hint?: ReactNode; error?: string | null; autoFocus?: boolean; disabled?: boolean; single?: boolean; maxLength?: number; inputRef?: Ref<NativeTextInput> }) {
  const { styles, error } = props;
  const { t } = useWords();
  const errorId = useId();
  const [looking, setLooking] = useState(false);
  const written = props.markdown === true && Boolean(props.value.trim());
  const label = <Text style={styles.muted}>{props.label}</Text>;
  if (written && looking) {
    return (
      <View style={{ gap: 4 }}>
        <View style={styles.labelRow}>
          {label}
          <IconButton styles={styles} showLabel icon="Pencil" label={t("field.edit")} about={props.label} onPress={() => setLooking(false)} />
        </View>
        <View style={styles.seen}>
          <Markdown>{demote(props.value)}</Markdown>
        </View>
        {props.hint ? <Text style={styles.muted}>{props.hint}</Text> : null}
      </View>
    );
  }
  return (
    <View style={{ gap: 4 }}>
      {written ? (
        <View style={styles.labelRow}>
          {label}
          <IconButton styles={styles} showLabel icon="Eye" label={t("field.preview")} about={props.label} onPress={() => setLooking(true)} />
        </View>
      ) : (
        label
      )}
      <TextInput
        ref={props.inputRef}
        accessibilityLabel={props.label}
        {...webOnly({ "aria-invalid": error ? true : undefined, "aria-describedby": error ? errorId : undefined })}
        style={[props.single ? styles.line : styles.input, error ? styles.invalid : null]}
        value={props.value}
        onChangeText={props.onChange}
        placeholder={props.placeholder}
        placeholderTextColor={styles.colors.muted}
        multiline={!props.single}
        maxLength={props.maxLength}
        autoFocus={props.autoFocus}
        editable={!props.disabled}
      />
      {error ? (
        <Text id={errorId} role="alert" style={styles.danger}>
          {error}
        </Text>
      ) : null}
      {props.hint ? <Text style={styles.muted}>{props.hint}</Text> : null}
    </View>
  );
}
