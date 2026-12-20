// OpenKombai Page Bridge — background script (Chrome service worker / Firefox event page).
// Chrome: opens the side panel on toolbar click.
// Firefox: the toolbar click opens the sidebar_action automatically; nothing to do.

const api = typeof browser !== 'undefined' ? browser : chrome;

if (api.sidePanel && api.sidePanel.setPanelBehavior) {
  api.sidePanel
    .setPanelBehavior({ openPanelOnActionClick: true })
    .catch((err) => console.warn('[OpenKombai] sidePanel behavior failed:', err));
}

if (api.runtime && api.runtime.onInstalled) {
  api.runtime.onInstalled.addListener(() => {
    console.log('[OpenKombai] Page Bridge installed.');
  });
}
