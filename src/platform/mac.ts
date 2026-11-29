// Integration with the native Mac app (mac/). The Swift shell injects a script message handler
// named "groundworkNative"; in a normal browser none of this is active.

interface NativeHandler {
  postMessage(msg: unknown): Promise<unknown>;
}

function handler(): NativeHandler | null {
  return (window as any).webkit?.messageHandlers?.groundworkNative ?? null;
}

export function isMacApp(): boolean {
  return handler() !== null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => {
      const s = r.result as string;
      res(s.slice(s.indexOf(',') + 1));
    };
    r.onerror = rej;
    r.readAsDataURL(blob);
  });
}

/** Shows the native Save panel and writes the file. Resolves false if the user cancels. */
export async function nativeSave(blob: Blob, filename: string): Promise<boolean> {
  const h = handler();
  if (!h) return false;
  const data = await blobToBase64(blob);
  return (await h.postMessage({ type: 'save', filename, mime: blob.type, data })) === true;
}

/** Opens the native print dialog for a PDF. */
export async function nativePrintPDF(blob: Blob, title: string): Promise<boolean> {
  const h = handler();
  if (!h) return false;
  const data = await blobToBase64(blob);
  return (await h.postMessage({ type: 'printPDF', title, data })) === true;
}

/** Commands sent from the native menu bar. Registered once the app has loaded. */
export function installMacMenu(commands: Record<string, () => unknown>) {
  if (!isMacApp()) return;
  (window as any).__groundworkMenu = async (cmd: string) => {
    const fn = commands[cmd];
    if (!fn) return false;
    await fn();
    return true;
  };
  document.documentElement.classList.add('mac-app');
  handler()!.postMessage({ type: 'ready' }).catch(() => {});
}
