// Lynx port of upstream's `chatRecaps/chatRecapsStore.ts` (v2.0.0).
//
// Upstream's store follows the Inbox chat's recaps and reads the account plan
// from `components/settings/BillingSettingsPanel`, a DOM component. Upstream's
// settings search index imports one function from it, which pulls that
// component into the Lynx bundle.
//
// Lynx has no Inbox chat, so the setting that controls its recaps is not
// offered in settings search.

/** Whether the Inbox opens on its chat. Never on Lynx: the Inbox chat is not ported. */
export function inboxChatOpens(): boolean {
  return false;
}
