const CHANNEL_ID = "UCt30jJgChL8qeT9VPadidSw";
const YOUTUBE_FEED = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`;
const STATE_KEY = "uiDashboardState";
const CHECK_ALARM = "ui-dashboard-check";

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create(CHECK_ALARM, { periodInMinutes: 30 });
  checkForUpdates();
});

chrome.runtime.onStartup.addListener(() => {
  chrome.alarms.create(CHECK_ALARM, { periodInMinutes: 30 });
  checkForUpdates();
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === CHECK_ALARM) checkForUpdates();
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "CLEAR_BADGE") {
    chrome.action.setBadgeText({ text: "" });
    sendResponse({ ok: true });
  }
});

async function checkForUpdates() {
  try {
    const response = await fetch(YOUTUBE_FEED);
    if (!response.ok) return;

    const xml = await response.text();
    const ids = [...xml.matchAll(/<yt:videoId>([^<]+)<\/yt:videoId>/g)]
      .map((match) => match[1])
      .slice(0, 8);
    if (!ids.length) return;

    const { [STATE_KEY]: state = {} } = await chrome.storage.local.get(STATE_KEY);
    const seenIds = Array.isArray(state.seenIds) ? state.seenIds : [];
    const unread = ids.filter((id) => !seenIds.includes(id)).length;

    chrome.action.setBadgeBackgroundColor({ color: "#f39ab6" });
    chrome.action.setBadgeText({ text: unread > 0 ? String(Math.min(unread, 9)) : "" });
  } catch {
    chrome.action.setBadgeText({ text: "" });
  }
}
