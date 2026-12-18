// FILE: adapters/ExecutionFolderPicker.lynx.ts
// Purpose: Lynx stand-in for upstream's `apps/web/src/lib/hosts/ExecutionFolderPicker.tsx`,
//   a DOM dialog (rendered with `react-dom`) that browses folders on another computer.
//   `wsNativeApi.ts` loads it lazily inside `dialogs.pickFolder`, and `nativeApi.lynx.ts`
//   replaces `dialogs` with the host's folder dialog, so nothing calls this. It exists so
//   the bundle does not carry the DOM dialog and `react-dom`.
// Layer: Lynx adapter (replaces the upstream module, see `lynxResourceReplacements`)

export async function showExecutionFolderPicker(_options: unknown): Promise<string | null> {
  return null;
}
