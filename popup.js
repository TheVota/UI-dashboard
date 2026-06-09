const CHANNEL_ID = "UCt30jJgChL8qeT9VPadidSw";
const YOUTUBE_FEED = `https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`;
const YOUTUBE_STREAMS = "https://www.youtube.com/@ui_shig/streams";
const YOUTUBE_SHORTS = "https://www.youtube.com/@ui_shig/shorts";
const BOOTH_URL = "https://ui-shig.booth.pm/";
const CACHE_KEY = "uiDashboardCache";
const STATE_KEY = "uiDashboardState";
const WEATHER_CACHE_KEY = "uiWeatherCache";
const CACHE_TTL = 1000 * 60 * 20;
const WEATHER_CACHE_TTL = 1000 * 60 * 30;
const TOKYO_LOCATION = { latitude: 35.6812, longitude: 139.7671, label: "東京" };

const anniversaries = [
  { label: "デビュー記念日", month: 5, day: 18, note: "2019年5月18日" },
  { label: "誕生日", month: 5, day: 30, note: "5月30日" },
  { label: "活動開始から", month: 5, day: 18, note: "毎年5月18日", mode: "elapsed", startYear: 2019 },
  { label: "誕生日ライブ余韻", month: 6, day: 16, note: "2026年6月16日まで", year: 2026 }
];

const officialLinks = [
  { label: "公式サイト", url: "https://ui-shig.jp/ui_shig/" },
  { label: "YouTube", url: "https://www.youtube.com/@ui_shig" },
  { label: "配信予定", url: YOUTUBE_STREAMS },
  { label: "Shorts", url: YOUTUBE_SHORTS },
  { label: "X", url: "https://x.com/ui_shig" },
  { label: "BOOTH", url: BOOTH_URL },
  { label: "5周年サイト", url: "https://5th.uishigure.com/" },
  { label: "YouTube統計", url: "https://www.youtube.com/@ui_shig/about" }
];

const fanTags = [
  { label: "#どろういんぐ", url: "https://x.com/search?q=%23%E3%81%A9%E3%82%8D%E3%81%86%E3%81%84%E3%82%93%E3%81%90&src=typed_query&f=live" },
  { label: "#ういの校内放送", url: "https://x.com/search?q=%23%E3%81%86%E3%81%84%E3%81%AE%E6%A0%A1%E5%86%85%E6%94%BE%E9%80%81&src=typed_query&f=live" },
  { label: "#しぐれうい", url: "https://x.com/search?q=%23%E3%81%97%E3%81%90%E3%82%8C%E3%81%86%E3%81%84&src=typed_query&f=live" },
  { label: "from:ui_shig", url: "https://x.com/search?q=from%3Aui_shig&src=typed_query&f=live" }
];

const fallbackGoods = [
  {
    id: "booth-home",
    title: "しぐれどき - BOOTH",
    url: BOOTH_URL,
    meta: "公式ショップで最新の販売状況を確認",
    image: "icons/icon128.png"
  }
];

let state = {
  favorites: [],
  memo: "",
  seenIds: []
};

let latestItems = [];
let memoTimer = 0;

const $ = (selector) => document.querySelector(selector);

document.addEventListener("DOMContentLoaded", async () => {
  bindTabs();
  bindSavedInputs();
  renderStaticLinks();
  state = await readState();
  renderCountdowns();
  renderMood();
  loadWeather();
  renderFavorites();
  $("#memoInput").value = state.memo;
  $("#refreshButton").addEventListener("click", () => {
    loadWeather({ force: true });
    loadDashboard({ force: true });
  });
  await loadDashboard();
});

async function loadDashboard({ force = false } = {}) {
  setStatus("読み込み中");
  renderLoading("#scheduleList");
  renderLoading("#videoList");
  renderLoading("#shortsList");
  renderLoading("#goodsList");

  const cached = await readCache();
  if (!force && cached && Date.now() - cached.updatedAt < CACHE_TTL) {
    renderAllFeeds(cached);
    setStatus(`最終更新 ${formatTime(cached.updatedAt)}`);
    await markCurrentItemsSeen();
    return;
  }

  const [schedule, videos, shorts, goods] = await Promise.all([
    fetchSchedule().catch(() => cached?.schedule ?? []),
    fetchVideos().catch(() => cached?.videos ?? []),
    fetchShorts().catch(() => cached?.shorts ?? []),
    fetchGoods().catch(() => cached?.goods ?? fallbackGoods)
  ]);

  const nextCache = { schedule, videos, shorts, goods, updatedAt: Date.now() };
  await chrome.storage.local.set({ [CACHE_KEY]: nextCache });
  renderAllFeeds(nextCache);
  setStatus(`最終更新 ${formatTime(nextCache.updatedAt)}`);
  await markCurrentItemsSeen();
}

async function loadWeather({ force = false } = {}) {
  renderWeather({
    condition: "rain",
    place: "雨モード",
    score: 86,
    status: "雨の気配",
    text: "雨粒モード。しずくがガラスをつたる背景です。"
  });
  return;

  try {
    const cached = await readWeatherCache();
    if (!force && cached && Date.now() - cached.updatedAt < WEATHER_CACHE_TTL) {
      renderWeather(cached.weather);
      return;
    }

    const location = await getWeatherLocation();
    const weather = await fetchWeather(location);
    await chrome.storage.local.set({ [WEATHER_CACHE_KEY]: { weather, updatedAt: Date.now() } });
    renderWeather(weather);
  } catch {
    renderWeather({
      condition: "cloud",
      place: "東京",
      score: 30,
      status: "天気を取得できませんでした",
      text: "東京の空模様を基準にした雨ポイント表示へ戻します。"
    });
  }
}

async function getWeatherLocation() {
  if (!navigator.geolocation) return TOKYO_LOCATION;

  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
        label: "現在地"
      }),
      () => resolve(TOKYO_LOCATION),
      { enableHighAccuracy: false, maximumAge: WEATHER_CACHE_TTL, timeout: 2500 }
    );
  });
}

async function fetchWeather(location) {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: "temperature_2m,weather_code,precipitation,rain,showers,snowfall,is_day",
    timezone: "auto"
  }).toString();

  const response = await fetch(url);
  if (!response.ok) throw new Error("Weather request failed");

  const data = await response.json();
  const current = data.current ?? {};
  return weatherViewModel({
    place: location.label,
    code: Number(current.weather_code),
    temperature: Number(current.temperature_2m),
    precipitation: Number(current.precipitation ?? 0),
    rain: Number(current.rain ?? 0),
    showers: Number(current.showers ?? 0),
    snowfall: Number(current.snowfall ?? 0),
    isDay: current.is_day !== 0
  });
}

async function fetchSchedule() {
  const renderers = await fetchVideoRenderers(YOUTUBE_STREAMS);
  const seen = new Set();
  return renderers
    .map(normalizeStream)
    .filter(Boolean)
    .filter((item) => keepUnique(item, seen))
    .sort((a, b) => Number(b.status === "live") - Number(a.status === "live"))
    .slice(0, 4);
}

async function fetchShorts() {
  const seen = new Set();
  const renderers = await fetchVideoRenderers(YOUTUBE_SHORTS).catch(() => []);
  const pageItems = renderers
    .map(normalizeShortRenderer)
    .filter(Boolean)
    .filter((item) => keepUnique(item, seen))
    .slice(0, 4);
  if (pageItems.length) return pageItems;

  return fetchFeedVideos()
    .then((videos) => videos.filter((item) => isShortsLike(item)).map((item) => ({
      ...item,
      id: item.id.replace("video:", "short:"),
      url: item.url.replace("/watch?v=", "/shorts/"),
      meta: "Shorts候補"
    })).slice(0, 4));
}

async function fetchVideoRenderers(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("YouTube page request failed");

  const text = await response.text();
  const data = extractYtInitialData(text);
  const renderers = [];
  collectVideoRenderers(data, renderers);
  return renderers;
}

async function fetchVideos() {
  return fetchFeedVideos()
    .then((items) => items.filter((item) => !isShortsLike(item)).slice(0, 4));
}

async function fetchFeedVideos() {
  const response = await fetch(YOUTUBE_FEED);
  if (!response.ok) throw new Error("YouTube feed request failed");

  const text = await response.text();
  const doc = new DOMParser().parseFromString(text, "application/xml");
  return [...doc.querySelectorAll("entry")].map((entry) => {
    const videoId = getText(entry, "videoId");
    return {
      id: `video:${videoId}`,
      title: getText(entry, "title") || "YouTube",
      url: entry.querySelector("link")?.getAttribute("href") ?? `https://www.youtube.com/watch?v=${videoId}`,
      image: videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : "icons/icon128.png",
      meta: `公開 ${formatDate(getText(entry, "published"))}`
    };
  });
}

async function fetchGoods() {
  const response = await fetch(BOOTH_URL);
  if (!response.ok) throw new Error("BOOTH request failed");

  const text = await response.text();
  const doc = new DOMParser().parseFromString(text, "text/html");
  const anchors = [...doc.querySelectorAll("a[href*='/items/']")];
  const seen = new Set();
  const items = [];

  for (const anchor of anchors) {
    const href = new URL(anchor.getAttribute("href"), BOOTH_URL).toString();
    const title = anchor.textContent.replace(/\s+/g, " ").trim();
    if (!title || seen.has(href)) continue;

    const image = anchor.querySelector("img")?.src || "icons/icon128.png";
    items.push({
      id: `goods:${href}`,
      title,
      url: href,
      image,
      meta: "BOOTH"
    });
    seen.add(href);
    if (items.length >= 4) break;
  }

  return items.length ? items : fallbackGoods;
}

function normalizeStream(renderer) {
  const item = normalizeVideoRenderer(renderer);
  if (!item) return null;

  const statusStyle = renderer.thumbnailOverlays
    ?.map((overlay) => overlay.thumbnailOverlayTimeStatusRenderer?.style)
    ?.find(Boolean);
  const badgeTexts = [
    ...collectRendererTexts(renderer.badges),
    ...collectRendererTexts(renderer.thumbnailOverlays)
  ];
  const isLive = statusStyle === "LIVE"
    || badgeTexts.some((text) => /ライブ|配信中|LIVE/i.test(text));
  const isUpcoming = Boolean(renderer.upcomingEventData) || statusStyle === "UPCOMING";
  if (!isLive && !isUpcoming) return null;

  if (isLive) {
    item.meta = "配信中";
    item.id = `live:${renderer.videoId}`;
    item.status = "live";
    return item;
  }

  const startTime = Number(renderer.upcomingEventData?.startTime);
  item.meta = Number.isFinite(startTime) && startTime > 0
    ? `配信予定 ${formatDateTime(startTime * 1000)}`
    : rendererText(renderer.upcomingEventData?.startTimeText) || "配信予定";
  item.id = `schedule:${renderer.videoId}`;
  return item;
}

function normalizeVideoRenderer(renderer) {
  const videoId = renderer.videoId;
  const title = rendererText(renderer.title);
  if (!videoId || !title) return null;

  return {
    id: `video:${videoId}`,
    title,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    image: renderer.thumbnail?.thumbnails?.at(-1)?.url || `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    meta: rendererText(renderer.publishedTimeText)
      || rendererText(renderer.lengthText)
      || rendererText(renderer.viewCountText)
      || "YouTube"
  };
}

function normalizeShortRenderer(renderer) {
  const videoId = findReelVideoId(renderer);
  const title = rendererText(renderer.title)
    || rendererText(renderer.headline)
    || rendererText(renderer.accessibility?.accessibilityData?.label)
    || "Shorts";
  if (!videoId) return null;

  return {
    id: `short:${videoId}`,
    title,
    url: `https://www.youtube.com/shorts/${videoId}`,
    image: renderer.thumbnail?.thumbnails?.at(-1)?.url || `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
    meta: rendererText(renderer.viewCountText)
      || rendererText(renderer.lengthText)
      || "Shorts"
  };
}

function renderAllFeeds(data) {
  const schedule = data.schedule ?? [];
  const videos = data.videos ?? [];
  const shorts = data.shorts ?? [];
  const goods = data.goods ?? [];
  latestItems = [...schedule, ...videos, ...shorts, ...goods].filter((item) => item.id);

  renderFeed("#scheduleList", schedule, "YouTubeの予定枠はまだ見つかりませんでした");
  renderFeed("#videoList", videos, "動画情報を取得できませんでした");
  renderFeed("#shortsList", shorts, "Shorts情報を取得できませんでした");
  renderFeed("#goodsList", goods, "グッズ情報を取得できませんでした");
  renderUnreadLabel();
}

function renderCountdowns() {
  const today = new Date();
  $("#todayLabel").textContent = formatDate(today);
  $("#countdownList").innerHTML = anniversaries.map((item) => {
    if (item.mode === "elapsed") {
      const start = new Date(item.startYear, item.month - 1, item.day);
      const days = Math.max(0, Math.floor((startOfDay(today) - startOfDay(start)) / 86400000));
      return countdownCard(item.label, days, "日目", item.note);
    }

    const next = nextDate(item, today);
    const days = Math.max(0, Math.ceil((startOfDay(next) - startOfDay(today)) / 86400000));
    return countdownCard(item.label, days, "日", `${item.note} / ${formatDate(next)}`);
  }).join("");
}

function renderMood() {
  const today = new Date();
  const nearest = anniversaries
    .filter((item) => item.mode !== "elapsed")
    .map((item) => {
      const next = nextDate(item, today);
      return {
        ...item,
        days: Math.ceil((startOfDay(next) - startOfDay(today)) / 86400000)
      };
    })
    .sort((a, b) => a.days - b.days)[0];
  const score = Math.max(12, Math.min(100, 100 - nearest.days * 2));
  const weather = score > 80 ? "うい日和" : score > 45 ? "小雨まじり" : "雨待ち";

  $("#moodGauge").style.width = `${score}%`;
  $("#moodLabel").textContent = `${score}%`;
  $("#moodText").textContent = `${weather}。次は${nearest.label}まであと${nearest.days}日。`;
}

function renderWeather(weather) {
  document.body.dataset.weather = weather.condition;
  $("#weatherPlace").textContent = weather.place;
  $("#weatherStatus").textContent = weather.status;
  $("#weatherText").textContent = weather.text;
  $("#rainScore").textContent = String(weather.score);
}

function renderStaticLinks() {
  $("#linkList").innerHTML = officialLinks.map((link) => pillLink(link)).join("");
  $("#tagList").innerHTML = fanTags.map((link) => pillLink(link)).join("");
}

function renderFeed(selector, items, emptyText) {
  const target = $(selector);
  if (!items.length) {
    target.innerHTML = `<div class="empty">${emptyText}</div>`;
    return;
  }

  const seenIds = new Set(state.seenIds);
  target.innerHTML = items.map((item) => `
    <a class="feed-item ${seenIds.has(item.id) ? "is-seen" : ""} ${item.status === "live" ? "is-live" : ""}" href="${escapeAttribute(item.url)}" target="_blank" rel="noreferrer">
      <img class="feed-thumb" src="${escapeAttribute(item.image)}" alt="" loading="lazy">
      <span class="feed-body">
        <span class="feed-title">${escapeHtml(item.title)}</span>
        <span class="feed-meta">${escapeHtml(item.meta)}</span>
      </span>
    </a>
  `).join("");
}

function renderFavorites() {
  const target = $("#favoriteList");
  if (!state.favorites.length) {
    target.innerHTML = '<div class="empty">お気に入り動画はまだありません</div>';
    return;
  }

  target.innerHTML = state.favorites.map((favorite, index) => `
    <div class="compact-item">
      <a href="${escapeAttribute(favorite.url)}" target="_blank" rel="noreferrer">${escapeHtml(favorite.label)}</a>
      <button type="button" data-remove-favorite="${index}" title="削除" aria-label="削除">×</button>
    </div>
  `).join("");
}

function renderUnreadLabel() {
  const seenIds = new Set(state.seenIds);
  const unread = latestItems.filter((item) => !seenIds.has(item.id)).length;
  $("#unreadLabel").textContent = unread > 0 ? `新着 ${unread}件` : "新着なし";
}

function bindTabs() {
  document.querySelectorAll(".tab").forEach((button) => {
    button.addEventListener("click", () => {
      document.querySelectorAll(".tab").forEach((tab) => tab.classList.remove("is-active"));
      document.querySelectorAll(".tab-panel").forEach((panel) => panel.classList.remove("is-active"));
      button.classList.add("is-active");
      $(`#${button.dataset.tab}`).classList.add("is-active");
    });
  });
}

function bindSavedInputs() {
  $("#favoriteForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = $("#favoriteInput");
    const url = input.value.trim();
    if (!url) return;

    state.favorites = [
      { url, label: labelForUrl(url) },
      ...state.favorites.filter((favorite) => favorite.url !== url)
    ].slice(0, 8);
    input.value = "";
    await saveState();
    renderFavorites();
  });

  $("#favoriteList").addEventListener("click", async (event) => {
    const index = event.target?.dataset?.removeFavorite;
    if (index === undefined) return;
    state.favorites.splice(Number(index), 1);
    await saveState();
    renderFavorites();
  });

  $("#memoInput").addEventListener("input", () => {
    window.clearTimeout(memoTimer);
    $("#memoStatus").textContent = "保存中";
    memoTimer = window.setTimeout(async () => {
      state.memo = $("#memoInput").value;
      await saveState();
      $("#memoStatus").textContent = "保存済み";
    }, 350);
  });
}

async function markCurrentItemsSeen() {
  const ids = latestItems.map((item) => item.id).filter(Boolean);
  if (!ids.length) return;
  state.seenIds = [...new Set([...ids, ...state.seenIds])].slice(0, 80);
  await saveState();
  renderUnreadLabel();
  chrome.runtime?.sendMessage?.({ type: "CLEAR_BADGE" });
}

async function readCache() {
  const result = await chrome.storage.local.get(CACHE_KEY);
  return result[CACHE_KEY];
}

async function readWeatherCache() {
  const result = await chrome.storage.local.get(WEATHER_CACHE_KEY);
  return result[WEATHER_CACHE_KEY];
}

async function readState() {
  const result = await chrome.storage.local.get(STATE_KEY);
  return {
    favorites: result[STATE_KEY]?.favorites ?? [],
    memo: result[STATE_KEY]?.memo ?? "",
    seenIds: result[STATE_KEY]?.seenIds ?? []
  };
}

async function saveState() {
  await chrome.storage.local.set({ [STATE_KEY]: state });
}

function renderLoading(selector) {
  $(selector).innerHTML = '<div class="loading">読み込み中</div>';
}

function countdownCard(label, value, unit, note) {
  return `
    <article class="countdown-card">
      <strong>${escapeHtml(label)}</strong>
      <div class="days"><span>${value}</span><span>${escapeHtml(unit)}</span></div>
      <small>${escapeHtml(note)}</small>
    </article>
  `;
}

function pillLink(link) {
  return `<a href="${escapeAttribute(link.url)}" target="_blank" rel="noreferrer">${escapeHtml(link.label)}</a>`;
}

function keepUnique(item, seen) {
  if (seen.has(item.url)) return false;
  seen.add(item.url);
  return true;
}

function getText(root, localName) {
  return [...root.getElementsByTagName("*")]
    .find((node) => node.localName === localName)
    ?.textContent
    ?.trim() ?? "";
}

function extractYtInitialData(html) {
  const marker = "ytInitialData";
  const markerIndex = html.indexOf(marker);
  if (markerIndex < 0) throw new Error("ytInitialData not found");

  const start = html.indexOf("{", markerIndex);
  if (start < 0) throw new Error("ytInitialData object not found");

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < html.length; index += 1) {
    const char = html[index];
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (char === "\\") {
        escaped = true;
        continue;
      }
      if (char === '"') inString = false;
      continue;
    }

    if (char === '"') {
      inString = true;
      continue;
    }

    if (char === "{") depth += 1;
    if (char === "}") depth -= 1;
    if (depth === 0) return JSON.parse(html.slice(start, index + 1));
  }

  throw new Error("ytInitialData object is incomplete");
}

function collectVideoRenderers(value, results) {
  if (!value || typeof value !== "object") return;
  if (value.videoRenderer) results.push(value.videoRenderer);
  if (value.gridVideoRenderer) results.push(value.gridVideoRenderer);
  if (value.reelItemRenderer) results.push(value.reelItemRenderer);

  for (const child of Object.values(value)) {
    if (Array.isArray(child)) {
      child.forEach((item) => collectVideoRenderers(item, results));
    } else {
      collectVideoRenderers(child, results);
    }
  }
}

function rendererText(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (value.simpleText) return value.simpleText;
  if (Array.isArray(value.runs)) return value.runs.map((run) => run.text ?? "").join("");
  return "";
}

function collectRendererTexts(value) {
  const texts = [];
  collectTexts(value, texts);
  return texts;
}

function weatherViewModel({ place, code, temperature, precipitation, rain, showers, snowfall, isDay }) {
  const amount = Math.max(0, precipitation, rain, showers, snowfall);
  const rainy = isRainCode(code) || amount > 0;
  const snowy = isSnowCode(code) || snowfall > 0;
  const cloudy = isCloudCode(code) || !isDay;
  const score = rainy
    ? Math.min(100, 68 + Math.round(amount * 12))
    : snowy
      ? 58
      : cloudy
        ? 38
        : 18;
  const tempText = Number.isFinite(temperature) ? `${Math.round(temperature)}℃` : "--℃";

  if (rainy) {
    return {
      condition: "rain",
      place,
      score,
      status: `雨の気配 ${tempText}`,
      text: "雨粒モード。ういダッシュボードにいちばん似合う空です。"
    };
  }

  if (snowy) {
    return {
      condition: "snow",
      place,
      score,
      status: `雪まじり ${tempText}`,
      text: "白い雨モード。背景はしっとり強めにしています。"
    };
  }

  if (cloudy) {
    return {
      condition: "cloud",
      place,
      score,
      status: `くもり空 ${tempText}`,
      text: "雨待ちモード。淡い雲で静かな画面にしています。"
    };
  }

  return {
    condition: "sun",
    place,
    score,
    status: `晴れ ${tempText}`,
    text: "晴れの日モード。雨ポイントは控えめです。"
  };
}

function isRainCode(code) {
  return [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(code);
}

function isSnowCode(code) {
  return [71, 73, 75, 77, 85, 86].includes(code);
}

function isCloudCode(code) {
  return [2, 3, 45, 48].includes(code);
}

function findReelVideoId(value) {
  if (!value || typeof value !== "object") return "";
  if (value.reelWatchEndpoint?.videoId) return value.reelWatchEndpoint.videoId;
  if (value.commandMetadata?.webCommandMetadata?.url?.includes("/shorts/")) {
    return value.videoId ?? value.commandMetadata.webCommandMetadata.url.split("/shorts/").at(-1)?.split(/[?&]/)[0] ?? "";
  }

  for (const child of Object.values(value)) {
    if (Array.isArray(child)) {
      for (const item of child) {
        const videoId = findReelVideoId(item);
        if (videoId) return videoId;
      }
    } else {
      const videoId = findReelVideoId(child);
      if (videoId) return videoId;
    }
  }

  return "";
}

function collectTexts(value, texts) {
  if (!value || typeof value !== "object") return;
  const text = rendererText(value);
  if (text) texts.push(text);

  for (const child of Object.values(value)) {
    if (Array.isArray(child)) {
      child.forEach((item) => collectTexts(item, texts));
    } else {
      collectTexts(child, texts);
    }
  }
}

function nextDate(item, baseDate) {
  const year = item.year ?? baseDate.getFullYear();
  const candidate = new Date(year, item.month - 1, item.day);
  if (item.year || startOfDay(candidate) >= startOfDay(baseDate)) return candidate;
  return new Date(year + 1, item.month - 1, item.day);
}

function startOfDay(date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function formatDate(value) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("ja-JP", {
    month: "numeric",
    day: "numeric"
  }).format(date);
}

function formatTime(value) {
  return new Intl.DateTimeFormat("ja-JP", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function formatDateTime(value) {
  return new Intl.DateTimeFormat("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(new Date(value));
}

function labelForUrl(value) {
  try {
    const url = new URL(value);
    const id = url.searchParams.get("v") || url.pathname.split("/").filter(Boolean).at(-1);
    return id ? `YouTube: ${id}` : url.hostname;
  } catch {
    return value;
  }
}

function isShortsLike(item) {
  return /\/shorts\//.test(item.url) || /#shorts|shorts/i.test(item.title);
}

function setStatus(text) {
  $("#statusText").textContent = text;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value);
}
