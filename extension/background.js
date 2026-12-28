// Clicking the toolbar icon opens the side panel.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });

// The relay helper (relay.exe, registered with Chrome by install.bat) runs while this port is open:
// the panel asks for it, it serves the inspector, keeps `adb reverse` up, and reports its status every
// few seconds into chrome.storage.session for the panel. It stops when Chrome closes.
let host = null;
chrome.runtime.onMessage.addListener(req => {
  if (req.kind !== 'start-relay' || host) return;
  host = chrome.runtime.connectNative('com.iimjobs.uba_relay');
  host.onMessage.addListener(relay => chrome.storage.session.set({ relay }));
  host.onDisconnect.addListener(() => {
    chrome.storage.session.set({ relay: { error: chrome.runtime.lastError?.message ?? 'stopped' } });
    host = null;
  });
});
