const displayRoot = document.getElementById("displayRoot");
const emptyState = document.getElementById("emptyState");
const stage = document.getElementById("stage");

const TRANSITIONS = ["fade", "slide", "zoom", "none"];
const DISPLAY_ROTATIONS = ["0", "90", "180", "270"];

const state = {
  playlist: [],
  settings: null,
  currentIndex: 0,
  timerIds: [],
  pollId: null,
  currentRenderedId: null,
  currentItem: null,
  appVersion: null
};

function clearTimers() {
  for (const timerId of state.timerIds) {
    clearTimeout(timerId);
  }
  state.timerIds = [];
}

function clearStage() {
  stage.innerHTML = "";
}

// Per-display rotation for screens mounted sideways without OS rotation: /display?rotate=90
function applyDisplayRotation() {
  const rotate = new URLSearchParams(window.location.search).get("rotate") || "0";
  displayRoot.dataset.rotate = DISPLAY_ROTATIONS.includes(rotate) ? rotate : "0";
}

function applyBackground(background) {
  const value = background?.value || "linear-gradient(135deg, #020617 0%, #0f172a 45%, #111827 100%)";
  displayRoot.style.setProperty("--background", value);
}

function applyTransition(transition) {
  const transitionName = transition || "fade";
  for (const name of TRANSITIONS) {
    displayRoot.classList.toggle(`transition-${name}`, name === transitionName);
  }
}

function getMediaPadding() {
  const padding = Number(state.settings?.mediaPadding ?? 16);
  return Number.isFinite(padding) ? Math.max(0, padding) : 16;
}

function applyMediaPadding() {
  const padding = getMediaPadding();
  displayRoot.style.setProperty("--media-padding", `${padding}px`);
  displayRoot.classList.toggle("framed", padding > 0);
}

function getDocumentConfig(item) {
  const startPage = Math.max(1, Number(item.documentStartPage || 1));
  const endPage = Math.max(startPage, Number(item.documentEndPage || startPage));
  const pageAdvanceSeconds = Math.max(0, Number(item.documentPageAdvanceSeconds || 0));
  const durationSeconds = Math.max(1, Number(item.durationSeconds || state.settings?.imageDuration || 8));
  const view = item.documentView || "fit-width";
  return { startPage, endPage, pageAdvanceSeconds, durationSeconds, view };
}

function buildPdfUrl(item, page) {
  const config = getDocumentConfig(item);
  const zoom = config.view === "fit-page"
    ? "page-fit"
    : (config.view === "actual-size" ? "100" : "page-width");
  const params = new URLSearchParams({
    toolbar: "0",
    navpanes: "0",
    scrollbar: "0",
    page: String(page),
    zoom
  });
  return `${item.url}#${params.toString()}`;
}

function getDocumentTotalDurationMs(item) {
  const config = getDocumentConfig(item);
  if (config.pageAdvanceSeconds > 0) {
    return (config.endPage - config.startPage + 1) * config.pageAdvanceSeconds * 1000;
  }
  return config.durationSeconds * 1000;
}

// Positions the current image/video from its natural size, the stage size and the
// layout configured for this display's orientation. Safe to call repeatedly.
function updateLayout() {
  const visual = stage.querySelector(".media-visual");
  if (!visual || !state.currentItem) return;
  if (!VideoWallLayout.isMediaReady(visual)) return;

  const padding = getMediaPadding();
  const stageWidth = stage.clientWidth;
  const stageHeight = stage.clientHeight;
  const orientation = VideoWallLayout.getOrientation(stageWidth, stageHeight);
  const box = VideoWallLayout.computeLayout({
    areaWidth: Math.max(1, stageWidth - padding * 2),
    areaHeight: Math.max(1, stageHeight - padding * 2),
    ...VideoWallLayout.getMediaSize(visual),
    layout: VideoWallLayout.getLayout(state.currentItem, orientation)
  });
  VideoWallLayout.applyLayout(visual, box, padding);
  visual.classList.add("ready");
}

function setCurrentItem(item) {
  state.currentItem = item;
  updateLayout();
}

function createMediaNode(item) {
  const shell = document.createElement("div");
  shell.className = "media-shell";

  if (item.type === "image") {
    const image = document.createElement("img");
    image.className = "media-visual";
    image.addEventListener("load", updateLayout);
    image.src = item.url;
    image.alt = item.originalName || "Bild";
    shell.appendChild(image);
    return { shell, done: null };
  }

  if (item.type === "document") {
    const pdf = document.createElement("iframe");
    pdf.src = buildPdfUrl(item, getDocumentConfig(item).startPage);
    pdf.title = item.originalName || "PDF";
    pdf.loading = "eager";
    shell.appendChild(pdf);
    return { shell, done: null };
  }

  const video = document.createElement("video");
  video.className = "media-visual";
  video.addEventListener("loadedmetadata", updateLayout);
  video.src = item.url;
  video.autoplay = true;
  video.muted = true;
  video.playsInline = true;
  video.controls = false;
  shell.appendChild(video);

  const done = new Promise((resolve) => {
    video.addEventListener("ended", resolve, { once: true });
    video.addEventListener("error", resolve, { once: true });
  });

  return { shell, done };
}

function mountItem(item) {
  clearStage();
  const node = createMediaNode(item);
  stage.appendChild(node.shell);
  state.currentRenderedId = item.id;
  setCurrentItem(item);
  requestAnimationFrame(() => node.shell.classList.add("active"));
  return node;
}

async function showItem(item) {
  clearTimers();
  const { shell, done } = mountItem(item);

  if (item.type === "image") {
    const duration = Math.max(1, Number(state.settings?.imageDuration || 8)) * 1000;
    state.timerIds.push(window.setTimeout(() => {
      advanceIndependent();
    }, duration));
    return;
  }

  if (item.type === "document") {
    const config = getDocumentConfig(item);
    const pdf = shell.querySelector("iframe");

    if (config.pageAdvanceSeconds > 0 && config.endPage > config.startPage) {
      for (let page = config.startPage + 1; page <= config.endPage; page += 1) {
        const delay = (page - config.startPage) * config.pageAdvanceSeconds * 1000;
        state.timerIds.push(window.setTimeout(() => {
          if (state.currentRenderedId !== item.id || !pdf) return;
          pdf.src = buildPdfUrl(item, page);
        }, delay));
      }
    }

    state.timerIds.push(window.setTimeout(() => {
      advanceIndependent();
    }, getDocumentTotalDurationMs(item)));
    return;
  }

  const video = shell.querySelector("video");
  try {
    await video.play();
  } catch {
    // autoplay may be blocked; browser interaction can resume it later
  }
  if (item.videoShowComplete) {
    await done;
    advanceIndependent();
    return;
  }

  const configuredDurationMs = Math.max(1, Number(item.durationSeconds || 15)) * 1000;
  let advanced = false;
  const advanceOnce = () => {
    if (advanced) return;
    advanced = true;
    advanceIndependent();
  };

  state.timerIds.push(window.setTimeout(advanceOnce, configuredDurationMs));
  await done;
  advanceOnce();
}

async function advanceIndependent() {
  if (!state.playlist.length || state.settings?.syncMode !== "independent") return;
  state.currentIndex = (state.currentIndex + 1) % state.playlist.length;
  await showItem(state.playlist[state.currentIndex]);
}

async function renderSync(snapshot) {
  const item = snapshot.currentItem;
  if (!item) {
    clearStage();
    state.currentRenderedId = null;
    state.currentItem = null;
    emptyState.classList.remove("hidden");
    return;
  }

  emptyState.classList.add("hidden");
  clearTimers();

  if (state.currentRenderedId !== item.id || !stage.children.length) {
    mountItem(item);
  } else {
    // Same item still on screen: apply changed layout settings in place.
    setCurrentItem(item);
  }

  if (item.type === "video") {
    const video = stage.querySelector("video");
    if (!video) return;
    const offsetSeconds = Math.max(0, (Date.now() - snapshot.startedAt) / 1000);
    const driftSeconds = Math.abs(video.currentTime - offsetSeconds);
    if (driftSeconds > 0.75 && Number.isFinite(video.duration) && offsetSeconds < video.duration) {
      video.currentTime = offsetSeconds;
    }
    if (video.paused) {
      try {
        await video.play();
      } catch {
        // ignore autoplay failure
      }
    }
    return;
  }

  if (item.type === "document") {
    const pdf = stage.querySelector("iframe");
    if (!pdf) return;
    const config = getDocumentConfig(item);
    let currentPage = config.startPage;
    if (config.pageAdvanceSeconds > 0) {
      const elapsedSeconds = Math.max(0, (Date.now() - snapshot.startedAt) / 1000);
      const pageOffset = Math.min(
        config.endPage - config.startPage,
        Math.floor(elapsedSeconds / config.pageAdvanceSeconds)
      );
      currentPage = config.startPage + pageOffset;
    }
    const nextSrc = buildPdfUrl(item, currentPage);
    if (pdf.getAttribute("src") !== nextSrc) {
      pdf.src = nextSrc;
    }
  }
}

async function bootstrapIndependent(snapshot) {
  state.playlist = snapshot.playlist || [];
  if (!state.playlist.length) {
    clearStage();
    emptyState.classList.remove("hidden");
    return;
  }

  emptyState.classList.add("hidden");
  const startIndex = Number(snapshot.currentIndex || 0) % state.playlist.length;
  state.currentIndex = startIndex;
  await showItem(state.playlist[state.currentIndex]);
}

async function refresh() {
  // /display?playlist=<id> pins this display to one list instead of the active one.
  const playlistId = new URLSearchParams(window.location.search).get("playlist");
  const response = await fetch(playlistId ? `/api/playback?playlist=${encodeURIComponent(playlistId)}` : "/api/playback");
  const snapshot = await response.json();
  // Pick up new frontend code after a server update without touching the display.
  if (state.appVersion && snapshot.appVersion && snapshot.appVersion !== state.appVersion) {
    window.location.reload();
    return;
  }
  state.appVersion = snapshot.appVersion || state.appVersion;
  const previousMode = state.settings?.syncMode;
  state.settings = snapshot.settings;
  applyBackground(snapshot.settings.background);
  applyTransition(snapshot.settings.transition);
  applyMediaPadding();

  if (!snapshot.playlist.length) {
    state.playlist = [];
    clearTimers();
    clearStage();
    state.currentRenderedId = null;
    state.currentItem = null;
    emptyState.classList.remove("hidden");
    return;
  }

  if (snapshot.settings.syncMode === "sync") {
    await renderSync(snapshot);
    return;
  }

  const playlistChanged = JSON.stringify(snapshot.playlist.map((item) => item.id)) !== JSON.stringify(state.playlist.map((item) => item.id));
  const modeChanged = previousMode !== "independent";
  state.playlist = snapshot.playlist;
  if (playlistChanged || modeChanged || !stage.children.length) {
    await bootstrapIndependent(snapshot);
    return;
  }

  const current = state.playlist.find((item) => item.id === state.currentRenderedId);
  if (current) {
    setCurrentItem(current);
  }
}

async function main() {
  applyDisplayRotation();
  window.addEventListener("resize", updateLayout);
  await refresh();
  state.pollId = window.setInterval(() => {
    refresh().catch(() => {
      // retry on next poll
    });
  }, 3000);
}

main().catch(() => {
  emptyState.classList.remove("hidden");
});
