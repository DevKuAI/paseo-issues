import { Platform } from "react-native";

// The one place with code of the browser, which the desktop app is too. It is typechecked without the
// DOM library: only what is used here is declared.
type WebFile = { name: string; size: number };
type WebEvent = { preventDefault(): void; clipboardData?: Transfer; dataTransfer?: Transfer };
type Transfer = { files: Iterable<WebFile>; types: Iterable<string>; getData(type: string): string };
type Element = {
  parentElement: Element | null;
  closest(selector: string): Element | null;
  addEventListener(name: string, listener: (event: WebEvent) => void): void;
  removeEventListener(name: string, listener: (event: WebEvent) => void): void;
};
declare const document: { createElement(tag: "input"): { type: string; multiple: boolean; accept: string; files: Iterable<WebFile>; onchange: () => void; click(): void }; createElement(tag: "a"): { href: string; download: string; click(): void } };
declare class FileReader {
  result: string;
  onload: () => void;
  onerror: () => void;
  readAsDataURL(file: WebFile): void;
}

/** Whether files can be picked and saved: Paseo offers plugins neither on a phone. */
export const hasFiles = Platform.OS === "web";

export type Picked = WebFile;

/** A file's bytes as base64. */
export const read = (file: Picked): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(",") + 1));
    reader.onerror = () => reject(new Error(file.name));
    reader.readAsDataURL(file);
  });

export function pick(accept: string, take: (files: Picked[]) => void): void {
  if (!hasFiles) return;
  const input = document.createElement("input");
  Object.assign(input, { type: "file", multiple: true, accept, onchange: () => take([...input.files]) });
  input.click();
}

/** Takes what is pasted into, or dropped on, the dialog that holds `view`. In a narrow window that is a sheet, which does not say so: there it is the form around `view`. */
export function listen(view: unknown, take: (files: Picked[]) => void): () => void {
  if (!hasFiles || !view) return () => {};
  const inner = view as Element;
  const dialog = inner.closest('[role="dialog"]') ?? inner.parentElement ?? inner;
  const paste = (event: WebEvent) => {
    const files = [...(event.clipboardData?.files ?? [])];
    // Copied from a spreadsheet, text comes with a picture of itself.
    if (!files.length || event.clipboardData?.getData("text/plain")) return;
    event.preventDefault();
    take(files);
  };
  const over = (event: WebEvent) => {
    if ([...(event.dataTransfer?.types ?? [])].includes("Files")) event.preventDefault();
  };
  const drop = (event: WebEvent) => {
    const files = [...(event.dataTransfer?.files ?? [])];
    if (!files.length) return;
    event.preventDefault();
    take(files);
  };
  const listeners = { paste, dragover: over, drop };
  for (const [name, listener] of Object.entries(listeners)) dialog.addEventListener(name, listener);
  return () => {
    for (const [name, listener] of Object.entries(listeners)) dialog.removeEventListener(name, listener);
  };
}

export function save(name: string, base64: string): void {
  if (!hasFiles) return;
  // The type is left out, so that the browser saves it whatever it is.
  Object.assign(document.createElement("a"), { href: `data:application/octet-stream;base64,${base64}`, download: name }).click();
}
