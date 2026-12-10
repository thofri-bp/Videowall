const state = {
  media: [],
  settings: null,
  playlistState: { activePlaylistId: null, playlists: [] },
  selectedPlaylistId: null,
  expanded: new Set(),
  drag: null,
  saveChain: Promise.resolve(),
  pendingSaves: 0
};

const loginCard = document.getElementById("loginCard");
const adminApp = document.getElementById("adminApp");
const loginForm = document.getElementById("loginForm");
const loginMessage = document.getElementById("loginMessage");
const uploadForm = document.getElementById("uploadForm");
const uploadMessage = document.getElementById("uploadMessage");
const uploadTargetName = document.getElementById("uploadTargetName");
const uploadOverlay = document.getElementById("uploadOverlay");
const uploadOverlayStatus = document.getElementById("uploadOverlayStatus");
const uploadProgressBar = document.getElementById("uploadProgressBar");
const settingsForm = document.getElementById("settingsForm");
const settingsMessage = document.getElementById("settingsMessage");
const passwordForm = document.getElementById("passwordForm");
const passwordMessage = document.getElementById("passwordMessage");
const playlistTabs = document.getElementById("playlistTabs");
const playlistNameInput = document.getElementById("playlistNameInput");
const playlistMessage = document.getElementById("playlistMessage");
const playlistLink = document.getElementById("playlistLink");
const activatePlaylistButton = document.getElementById("activatePlaylistButton");
const newPlaylistButton = document.getElementById("newPlaylistButton");
const duplicatePlaylistButton = document.getElementById("duplicatePlaylistButton");
const deletePlaylistButton = document.getElementById("deletePlaylistButton");
const mediaList = document.getElementById("mediaList");
const emptyState = document.getElementById("emptyState");
const libraryList = document.getElementById("libraryList");
const libraryEmptyState = document.getElementById("libraryEmptyState");
const clearAllButton = document.getElementById("clearAllButton");
const refreshButton = document.getElementById("refreshButton");
const logoutButton = document.getElementById("logoutButton");
const filesInput = document.getElementById("filesInput");

const UPLOAD_BATCH_SIZE = 10;
const AUTO_SCROLL_EDGE = 90;
const AUTO_SCROLL_MAX_SPEED = 18;

const TYPE_LABELS = { image: "Bild", video: "Video", document: "PDF" };
const ORIENTATION_LABELS = { landscape: "Querformat-Displays", portrait: "Hochformat-Displays" };
const ORIENTATION_SHORT = { landscape: "Querformat", portrait: "Hochformat" };
// Reference screens for the admin preview; "Originalgröße" is relative to these pixels.
const PREVIEW_SCREENS = { landscape: { width: 1920, height: 1080 }, portrait: { width: 1080, height: 1920 } };
const FIT_OPTIONS = [
  ["max", "Maximal ohne Rand"],
  ["cover", "Füllend (beschneidet)"],
  ["stretch", "Strecken"],
  ["original", "Originalgröße"]
];
const POSITION_OPTIONS = [
  ["center", "Mitte"],
  ["top", "Oben"],
  ["bottom", "Unten"],
  ["left", "Links"],
  ["right", "Rechts"],
  ["top-left", "Oben links"],
  ["top-right", "Oben rechts"],
  ["bottom-left", "Unten links"],
  ["bottom-right", "Unten rechts"]
];
const ROTATION_OPTIONS = [["0", "0°"], ["90", "90°"], ["180", "180°"], ["270", "270°"]];

function setMessage(element, message, isError = false) {
  element.textContent = message || "";
  element.classList.toggle("error", Boolean(isError));
}

function setUploadBusy(isBusy, status = "", progress = 0) {
  uploadOverlay.classList.toggle("hidden", !isBusy);
  uploadOverlay.setAttribute("aria-hidden", String(!isBusy));
  document.body.classList.toggle("overlay-active", isBusy);
  uploadOverlayStatus.textContent = status;
  uploadProgressBar.style.width = `${Math.max(0, Math.min(100, progress))}%`;
  filesInput.disabled = isBusy;

  const submitButton = uploadForm.querySelector('button[type="submit"]');
  if (submitButton) {
    submitButton.disabled = isBusy;
    submitButton.textContent = isBusy ? "Upload läuft..." : "Dateien hochladen";
  }
}

function splitIntoBatches(items, size) {
  const batches = [];
  for (let index = 0; index < items.length; index += size) {
    batches.push(items.slice(index, index + size));
  }
  return batches;
}

async function fetchJson(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!(options.body instanceof FormData) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  const response = await fetch(url, {
    headers,
    ...options
  });

  if (!response.ok) {
    let message = "Anfrage fehlgeschlagen";
    try {
      const payload = await response.json();
      message = payload.error || message;
    } catch {
      // ignore parse error
    }
    throw new Error(message);
  }

  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return response.json();
  }
  return null;
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[char]);
}

function renderOptions(options, selected) {
  return options
    .map(([value, label]) => `<option value="${value}" ${String(value) === String(selected) ? "selected" : ""}>${label}</option>`)
    .join("");
}

function applyAuthState(authenticated) {
  loginCard.classList.toggle("hidden", authenticated);
  adminApp.classList.toggle("hidden", !authenticated);
}

function renderSettings() {
  if (!state.settings) return;
  document.getElementById("imageDurationInput").value = state.settings.imageDuration;
  document.getElementById("transitionInput").value = state.settings.transition;
  document.getElementById("syncModeInput").value = state.settings.syncMode;
  document.getElementById("mediaPaddingInput").value = state.settings.mediaPadding ?? 16;
  document.getElementById("backgroundTypeInput").value = state.settings.background.type;
  document.getElementById("backgroundValueInput").value = state.settings.background.value;
}

/* ---------- Layout settings per display orientation ---------- */

function getFitHint(fit) {
  if (fit === "stretch") {
    return "Strecken zieht das Medium auf die volle Fläche, das Seitenverhältnis wird verzerrt. Skalierung ist gesperrt.";
  }
  if (fit === "cover") {
    return "Füllt die Fläche komplett, überstehende Ränder werden abgeschnitten. Die Position bestimmt den sichtbaren Ausschnitt.";
  }
  if (fit === "original") {
    return "Zeigt das Medium 1:1 in Pixeln. Was nicht passt, wird abgeschnitten.";
  }
  return "Größtmöglich, ohne etwas abzuschneiden. Die Position gilt für den freien Rand.";
}

function renderLayoutPanel(item, orientation) {
  const layout = VideoWallLayout.getLayout(item, orientation);
  const otherOrientation = orientation === "landscape" ? "portrait" : "landscape";
  const previewMedia = item.type === "image"
    ? `<img class="layout-preview-media" src="${escapeHtml(item.url)}" alt="">`
    : `<video class="layout-preview-media" src="${escapeHtml(item.url)}#t=0.1" muted playsinline preload="metadata"></video>`;

  return `
    <fieldset class="layout-panel" data-orientation="${orientation}">
      <legend>${ORIENTATION_LABELS[orientation]}</legend>
      <div class="layout-preview ${orientation}" title="Vorschau ${ORIENTATION_SHORT[orientation]}">${previewMedia}</div>
      <label>
        Anzeige
        <select class="mini" data-field="fit">${renderOptions(FIT_OPTIONS, layout.fit)}</select>
      </label>
      <label>
        Position
        <select class="mini" data-field="position">${renderOptions(POSITION_OPTIONS, layout.position)}</select>
      </label>
      <label>
        Skalierung %
        <input class="mini-input" data-field="scalePercent" type="number" min="10" max="400" value="${layout.scalePercent}">
      </label>
      <label>
        Drehung
        <select class="mini" data-field="rotation">${renderOptions(ROTATION_OPTIONS, layout.rotation)}</select>
      </label>
      <p class="hint layout-hint"></p>
      <button class="secondary copy-layout" type="button" data-target="${otherOrientation}">Auf ${ORIENTATION_SHORT[otherOrientation]} übernehmen</button>
    </fieldset>
  `;
}

function readLayoutPanel(panel) {
  return {
    fit: panel.querySelector('[data-field="fit"]').value,
    position: panel.querySelector('[data-field="position"]').value,
    scalePercent: Number(panel.querySelector('[data-field="scalePercent"]').value),
    rotation: Number(panel.querySelector('[data-field="rotation"]').value)
  };
}

function writeLayoutPanel(panel, layout) {
  panel.querySelector('[data-field="fit"]').value = layout.fit;
  panel.querySelector('[data-field="position"]').value = layout.position;
  panel.querySelector('[data-field="scalePercent"]').value = layout.scalePercent;
  panel.querySelector('[data-field="rotation"]').value = String(layout.rotation);
}

function renderLayoutPreview(panel) {
  const preview = panel.querySelector(".layout-preview");
  const media = preview.querySelector(".layout-preview-media");
  if (!preview.clientWidth || !VideoWallLayout.isMediaReady(media)) return;

  const screen = PREVIEW_SCREENS[panel.dataset.orientation];
  const factor = preview.clientWidth / screen.width;
  const padding = Number(state.settings?.mediaPadding ?? 16) * factor;
  const { mediaWidth, mediaHeight } = VideoWallLayout.getMediaSize(media);
  const box = VideoWallLayout.computeLayout({
    areaWidth: Math.max(1, preview.clientWidth - padding * 2),
    areaHeight: Math.max(1, preview.clientHeight - padding * 2),
    mediaWidth: mediaWidth * factor,
    mediaHeight: mediaHeight * factor,
    layout: readLayoutPanel(panel)
  });
  VideoWallLayout.applyLayout(media, box, padding);
  preview.style.background = state.settings?.background?.value || "#000";
  media.classList.add("ready");
}

function updateLayoutPanel(panel) {
  const layout = readLayoutPanel(panel);
  panel.querySelector('[data-field="scalePercent"]').disabled = layout.fit === "stretch";
  panel.querySelector(".layout-hint").textContent = getFitHint(layout.fit);
  renderLayoutPreview(panel);
}

function refreshLayoutPreviews() {
  document.querySelectorAll(".layout-panel").forEach(updateLayoutPanel);
}

function replaceMediaItem(updated) {
  const index = state.media.findIndex((entry) => entry.id === updated.id);
  if (index !== -1) state.media[index] = updated;
}

async function saveLayouts(id, container, layouts) {
  const message = container.querySelector(".item-message");
  try {
    const updated = await fetchJson(`/api/media/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ layouts })
    });
    replaceMediaItem(updated);
    setMessage(message, "Gespeichert. Die Displays übernehmen die Änderung innerhalb weniger Sekunden.");
  } catch (error) {
    setMessage(message, error.message, true);
  }
}

async function saveMediaSettings(id, container, payload) {
  const message = container.querySelector(".item-message");
  try {
    const updated = await fetchJson(`/api/media/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload)
    });
    replaceMediaItem(updated);
    setMessage(message, "Gespeichert.");
  } catch (error) {
    setMessage(message, error.message, true);
  }
}

function bindLayoutPanels(container, item) {
  for (const panel of container.querySelectorAll(".layout-panel")) {
    const orientation = panel.dataset.orientation;
    const media = panel.querySelector(".layout-preview-media");
    media.addEventListener(item.type === "image" ? "load" : "loadedmetadata", () => renderLayoutPreview(panel));

    panel.addEventListener("change", async () => {
      updateLayoutPanel(panel);
      await saveLayouts(item.id, container, { [orientation]: readLayoutPanel(panel) });
    });

    panel.querySelector(".copy-layout").addEventListener("click", async (event) => {
      const targetOrientation = event.currentTarget.dataset.target;
      const target = container.querySelector(`.layout-panel[data-orientation="${targetOrientation}"]`);
      writeLayoutPanel(target, readLayoutPanel(panel));
      updateLayoutPanel(target);
      await saveLayouts(item.id, container, { [targetOrientation]: readLayoutPanel(target) });
    });
  }
}

function renderItemDetails(item) {
  const hasLayouts = item.type === "image" || item.type === "video";
  return `
    <p class="hint">Datei: ${escapeHtml(item.filename)}. Diese Einstellungen gelten für das Medium in allen Listen.</p>
    ${hasLayouts ? `
      <div class="layout-grid">
        ${VideoWallLayout.ORIENTATIONS.map((orientation) => renderLayoutPanel(item, orientation)).join("")}
      </div>
    ` : ""}
    ${item.type === "video" ? `
      <div class="document-settings">
        <label class="checkbox-row">
          <input class="video-show-complete" type="checkbox" ${item.videoShowComplete ? "checked" : ""}>
          <span>Video komplett abspielen</span>
        </label>
        <label>
          Videodauer
          <input class="video-duration mini-input" type="number" min="1" max="3600" value="${item.durationSeconds || 15}" ${item.videoShowComplete ? "disabled" : ""}>
        </label>
        <p class="hint video-hint"></p>
      </div>
    ` : ""}
    ${item.type === "document" ? `
      <div class="document-settings">
        <label>
          PDF-Ansicht
          <select class="document-view-select mini">
            <option value="fit-width" ${item.documentView === "fit-width" ? "selected" : ""}>Breite füllen</option>
            <option value="fit-page" ${item.documentView === "fit-page" ? "selected" : ""}>Seite einpassen</option>
            <option value="actual-size" ${item.documentView === "actual-size" ? "selected" : ""}>Originalgröße</option>
          </select>
        </label>
        <label>
          Startseite
          <input class="document-start-page mini-input" type="number" min="1" value="${item.documentStartPage || 1}">
        </label>
        <label>
          Endseite
          <input class="document-end-page mini-input" type="number" min="1" value="${item.documentEndPage || item.documentStartPage || 1}">
        </label>
        <label>
          Seitenwechsel
          <input class="document-page-advance mini-input" type="number" min="0" max="3600" value="${item.documentPageAdvanceSeconds || 0}">
        </label>
        <label>
          Dauer ohne Wechsel
          <input class="document-duration mini-input" type="number" min="1" max="3600" value="${item.durationSeconds || 8}">
        </label>
        <p class="hint">Bei Seitenwechsel 0 bleibt das PDF auf einer Seite und nutzt die Dauer ohne Wechsel.</p>
      </div>
    ` : ""}
    <p class="message item-message"></p>
  `;
}

function bindItemDetails(container, item) {
  if (item.type === "image" || item.type === "video") {
    bindLayoutPanels(container, item);
  }

  if (item.type === "video") {
    const showComplete = container.querySelector(".video-show-complete");
    const duration = container.querySelector(".video-duration");
    const hint = container.querySelector(".video-hint");
    const syncVideoControls = () => {
      duration.disabled = showComplete.checked;
      hint.textContent = showComplete.checked
        ? "Das Video läuft bis zum Ende durch, die Videodauer ist gesperrt."
        : "Nach der Videodauer wird zum nächsten Medium gewechselt.";
    };
    const saveVideoSettings = async () => {
      syncVideoControls();
      await saveMediaSettings(item.id, container, {
        videoShowComplete: showComplete.checked,
        durationSeconds: Number(duration.value)
      });
    };
    syncVideoControls();
    showComplete.addEventListener("change", saveVideoSettings);
    duration.addEventListener("change", saveVideoSettings);
  }

  if (item.type === "document") {
    const saveDocumentSettings = async () => {
      await saveMediaSettings(item.id, container, {
        documentView: container.querySelector(".document-view-select").value,
        documentStartPage: Number(container.querySelector(".document-start-page").value),
        documentEndPage: Number(container.querySelector(".document-end-page").value),
        documentPageAdvanceSeconds: Number(container.querySelector(".document-page-advance").value),
        durationSeconds: Number(container.querySelector(".document-duration").value)
      });
    };
    for (const selector of [".document-view-select", ".document-start-page", ".document-end-page", ".document-page-advance", ".document-duration"]) {
      container.querySelector(selector).addEventListener("change", saveDocumentSettings);
    }
  }

  container.querySelectorAll(".layout-panel").forEach(updateLayoutPanel);
}

/* ---------- Playlists ---------- */

function getSelectedPlaylist() {
  const { playlists, activePlaylistId } = state.playlistState;
  return playlists.find((entry) => entry.id === state.selectedPlaylistId)
    || playlists.find((entry) => entry.id === activePlaylistId)
    || playlists[0]
    || null;
}

function getMediaById() {
  return new Map(state.media.map((item) => [item.id, item]));
}

function renderThumb(item) {
  if (item.type === "image") {
    return `<img class="thumb" src="${escapeHtml(item.url)}" alt="" loading="lazy">`;
  }
  return `<div class="thumb thumb-${item.type}">${TYPE_LABELS[item.type] || item.type}</div>`;
}

function describeItem(item) {
  if (item.type === "video") {
    return item.videoShowComplete
      ? `Video · komplett (${item.videoActualDurationSeconds || item.durationSeconds || "?"} s)`
      : `Video · ${item.durationSeconds || 15} s`;
  }
  return TYPE_LABELS[item.type] || item.type;
}

function renderPlaylists() {
  const selected = getSelectedPlaylist();
  state.selectedPlaylistId = selected?.id || null;
  const { playlists, activePlaylistId } = state.playlistState;

  playlistTabs.innerHTML = playlists.map((playlist) => `
    <button
      class="playlist-tab ${playlist.id === state.selectedPlaylistId ? "selected" : ""} ${playlist.id === activePlaylistId ? "live" : ""}"
      type="button"
      role="tab"
      aria-selected="${playlist.id === state.selectedPlaylistId}"
      data-id="${playlist.id}"
    >
      <span class="playlist-tab-name">${escapeHtml(playlist.name)}</span>
      <span class="playlist-tab-count">${playlist.items.length}</span>
      ${playlist.id === activePlaylistId ? `<span class="live-badge">Läuft</span>` : ""}
    </button>
  `).join("");

  if (!selected) return;
  const isLive = selected.id === activePlaylistId;
  if (document.activeElement !== playlistNameInput) {
    playlistNameInput.value = selected.name;
  }
  activatePlaylistButton.disabled = isLive;
  activatePlaylistButton.textContent = isLive ? "Läuft auf den Displays" : "Auf Displays anzeigen";
  deletePlaylistButton.disabled = playlists.length <= 1;
  playlistLink.textContent = `/display?playlist=${selected.id}`;
  uploadTargetName.textContent = selected.name;
}

function renderEntries() {
  const playlist = getSelectedPlaylist();
  const mediaById = getMediaById();
  const entries = (playlist?.items || []).filter((entry) => mediaById.has(entry.mediaId));
  mediaList.innerHTML = "";
  emptyState.classList.toggle("hidden", entries.length > 0);

  entries.forEach((entry, index) => {
    const item = mediaById.get(entry.mediaId);
    const isExpanded = state.expanded.has(item.id);
    const li = document.createElement("li");
    li.className = `entry ${entry.enabled ? "" : "entry-disabled"}`;
    li.dataset.mediaId = item.id;
    li.innerHTML = `
      <div class="entry-row">
        <button class="drag-handle" type="button" aria-label="Ziehen zum Sortieren" title="Ziehen zum Sortieren">⠿</button>
        <input class="entry-position" type="number" min="1" max="${entries.length}" value="${index + 1}" aria-label="Position" title="Position eingeben und Enter drücken">
        ${renderThumb(item)}
        <div class="entry-title">
          <strong>${escapeHtml(item.originalName)}</strong>
          <span>${describeItem(item)}${entry.enabled ? "" : " · ausgeblendet"}</span>
        </div>
        <label class="entry-visible" title="In dieser Liste anzeigen oder ausblenden">
          <input class="entry-enabled" type="checkbox" ${entry.enabled ? "checked" : ""}>
          <span>Sichtbar</span>
        </label>
        <div class="entry-moves" role="group" aria-label="Verschieben">
          <button class="icon-button" type="button" data-move="top" title="Ganz nach oben" ${index === 0 ? "disabled" : ""}>⤒</button>
          <button class="icon-button" type="button" data-move="up" title="Eins nach oben" ${index === 0 ? "disabled" : ""}>▲</button>
          <button class="icon-button" type="button" data-move="down" title="Eins nach unten" ${index === entries.length - 1 ? "disabled" : ""}>▼</button>
          <button class="icon-button" type="button" data-move="bottom" title="Ganz nach unten" ${index === entries.length - 1 ? "disabled" : ""}>⤓</button>
        </div>
        <button class="secondary entry-toggle" type="button" aria-expanded="${isExpanded}">Anzeige ${isExpanded ? "▴" : "▾"}</button>
        <button class="secondary entry-remove" type="button" title="Aus dieser Liste entfernen. Die Datei bleibt in der Mediathek.">Entfernen</button>
      </div>
      <div class="entry-details ${isExpanded ? "" : "hidden"}"></div>
    `;

    li.querySelector(".drag-handle").addEventListener("pointerdown", (event) => startDrag(event, li));

    li.querySelector(".entry-position").addEventListener("change", (event) => {
      moveEntry(item.id, Number(event.target.value) - 1);
    });

    for (const button of li.querySelectorAll("[data-move]")) {
      button.addEventListener("click", () => {
        const targets = { top: 0, up: index - 1, down: index + 1, bottom: entries.length - 1 };
        moveEntry(item.id, targets[button.dataset.move], button.dataset.move);
      });
    }

    li.querySelector(".entry-enabled").addEventListener("change", (event) => {
      updatePlaylistItems((items) => items.map((current) => (
        current.mediaId === item.id ? { ...current, enabled: event.target.checked } : current
      )));
    });

    li.querySelector(".entry-toggle").addEventListener("click", () => {
      if (state.expanded.has(item.id)) {
        state.expanded.delete(item.id);
      } else {
        state.expanded.add(item.id);
      }
      renderEntries();
    });

    li.querySelector(".entry-remove").addEventListener("click", () => {
      updatePlaylistItems((items) => items.filter((current) => current.mediaId !== item.id));
    });

    mediaList.appendChild(li);

    if (isExpanded) {
      const details = li.querySelector(".entry-details");
      details.innerHTML = renderItemDetails(item);
      bindItemDetails(details, item);
    }
  });
}

function renderLibrary() {
  const playlist = getSelectedPlaylist();
  const inSelected = new Set((playlist?.items || []).map((entry) => entry.mediaId));
  libraryList.innerHTML = "";
  libraryEmptyState.classList.toggle("hidden", state.media.length > 0);

  for (const item of state.media) {
    const listNames = state.playlistState.playlists
      .filter((entry) => entry.items.some((current) => current.mediaId === item.id))
      .map((entry) => entry.name);
    const li = document.createElement("li");
    li.className = "library-item";
    li.innerHTML = `
      ${renderThumb(item)}
      <div class="entry-title">
        <strong>${escapeHtml(item.originalName)}</strong>
        <span>${describeItem(item)} · ${listNames.length ? `in ${escapeHtml(listNames.join(", "))}` : "in keiner Liste"}</span>
      </div>
      <button class="secondary library-add" type="button" ${inSelected.has(item.id) ? "disabled" : ""}>
        ${inSelected.has(item.id) ? "Schon in der Liste" : "Zur Liste hinzufügen"}
      </button>
      <button class="danger library-delete" type="button" title="Datei endgültig löschen und aus allen Listen entfernen">Löschen</button>
    `;

    li.querySelector(".library-add").addEventListener("click", () => {
      updatePlaylistItems((items) => [...items, { mediaId: item.id, enabled: true }]);
    });

    li.querySelector(".library-delete").addEventListener("click", async () => {
      const usage = listNames.length ? ` Es wird auch aus ${listNames.length} Liste(n) entfernt.` : "";
      if (!window.confirm(`"${item.originalName}" endgültig löschen?${usage}`)) return;
      try {
        await fetchJson(`/api/media/${item.id}`, { method: "DELETE" });
        await loadAll();
      } catch (error) {
        setMessage(playlistMessage, error.message, true);
      }
    });

    libraryList.appendChild(li);
  }
}

function renderAll() {
  renderPlaylists();
  renderEntries();
  renderLibrary();
}

// Applies a change to the selected list immediately and saves it in order of the changes.
function updatePlaylistItems(change, focus) {
  const playlist = getSelectedPlaylist();
  if (!playlist) return;
  playlist.items = change(playlist.items.map((entry) => ({ ...entry })));
  renderAll();
  if (focus) focus();

  const playlistId = playlist.id;
  const items = playlist.items;
  state.pendingSaves += 1;
  state.saveChain = state.saveChain.then(async () => {
    try {
      const playlistState = await fetchJson(`/api/playlists/${playlistId}`, {
        method: "PATCH",
        body: JSON.stringify({ items })
      });
      state.pendingSaves -= 1;
      // Only adopt the server state when no newer local change is still waiting to be saved.
      if (state.pendingSaves === 0) {
        state.playlistState = playlistState;
        renderPlaylists();
      }
      setMessage(playlistMessage, "");
    } catch (error) {
      state.pendingSaves -= 1;
      setMessage(playlistMessage, `Speichern fehlgeschlagen: ${error.message}`, true);
      if (state.pendingSaves === 0) await loadPlaylists();
    }
  });
}

function moveEntry(mediaId, targetIndex, focusMove) {
  updatePlaylistItems((items) => {
    const from = items.findIndex((entry) => entry.mediaId === mediaId);
    if (from === -1 || !Number.isFinite(targetIndex)) return items;
    const to = Math.max(0, Math.min(items.length - 1, Math.round(targetIndex)));
    const [moved] = items.splice(from, 1);
    items.splice(to, 0, moved);
    return items;
  }, () => {
    // Keep keyboard focus on the moved entry, so repeated moves are easy.
    const row = mediaList.querySelector(`[data-media-id="${mediaId}"]`);
    const button = focusMove && row?.querySelector(`[data-move="${focusMove}"]:not(:disabled)`);
    (button || row?.querySelector(".drag-handle"))?.focus();
  });
}

/* ---------- Drag & drop sorting ---------- */

function startDrag(event, li) {
  if (event.button !== 0 || state.drag) return;
  event.preventDefault();

  state.drag = {
    li,
    pointerY: event.clientY,
    startOrder: getDomOrder(),
    frame: null
  };
  mediaList.classList.add("sorting");
  li.classList.add("dragging");
  document.body.classList.add("drag-active");

  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", endDrag, { once: true });
  window.addEventListener("pointercancel", endDrag, { once: true });
  state.drag.frame = requestAnimationFrame(autoScrollStep);
}

function getDomOrder() {
  return [...mediaList.querySelectorAll(".entry")].map((entry) => entry.dataset.mediaId);
}

function onDragMove(event) {
  if (!state.drag) return;
  state.drag.pointerY = event.clientY;
  placeDraggedEntry();
}

// Moves the dragged row in the DOM so it sits where the pointer is.
function placeDraggedEntry() {
  const { li, pointerY } = state.drag;
  const siblings = [...mediaList.querySelectorAll(".entry")].filter((entry) => entry !== li);
  const before = siblings.find((entry) => {
    const bounds = entry.getBoundingClientRect();
    return pointerY < bounds.top + bounds.height / 2;
  });
  if (before) {
    if (li.nextElementSibling !== before) mediaList.insertBefore(li, before);
  } else if (mediaList.lastElementChild !== li) {
    mediaList.appendChild(li);
  }
}

function autoScrollStep() {
  if (!state.drag) return;
  const { pointerY } = state.drag;
  let delta = 0;
  if (pointerY < AUTO_SCROLL_EDGE) {
    delta = -AUTO_SCROLL_MAX_SPEED * (1 - pointerY / AUTO_SCROLL_EDGE);
  } else if (pointerY > window.innerHeight - AUTO_SCROLL_EDGE) {
    delta = AUTO_SCROLL_MAX_SPEED * (1 - (window.innerHeight - pointerY) / AUTO_SCROLL_EDGE);
  }
  if (delta) {
    window.scrollBy(0, delta);
    placeDraggedEntry();
  }
  state.drag.frame = requestAnimationFrame(autoScrollStep);
}

function endDrag() {
  if (!state.drag) return;
  const { li, startOrder, frame } = state.drag;
  cancelAnimationFrame(frame);
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", endDrag);
  window.removeEventListener("pointercancel", endDrag);
  mediaList.classList.remove("sorting");
  li.classList.remove("dragging");
  document.body.classList.remove("drag-active");
  state.drag = null;

  const order = getDomOrder();
  if (order.join() === startOrder.join()) return;
  updatePlaylistItems((items) => {
    const byId = new Map(items.map((entry) => [entry.mediaId, entry]));
    return order.map((id) => byId.get(id)).filter(Boolean);
  });
}

/* ---------- Loading ---------- */

async function loadSettings() {
  state.settings = await fetchJson("/api/settings");
  renderSettings();
  refreshLayoutPreviews();
}

async function loadPlaylists() {
  state.playlistState = await fetchJson("/api/playlists");
  renderAll();
}

async function loadAll() {
  const [media, playlistState] = await Promise.all([
    fetchJson("/api/media"),
    fetchJson("/api/playlists")
  ]);
  state.media = media;
  state.playlistState = playlistState;
  renderAll();
}

async function bootstrap() {
  try {
    const session = await fetchJson("/api/session");
    applyAuthState(session.authenticated);
    if (session.authenticated) {
      await Promise.all([loadSettings(), loadAll()]);
    }
  } catch (error) {
    setMessage(loginMessage, error.message, true);
  }
}

/* ---------- Playlist actions ---------- */

playlistTabs.addEventListener("click", (event) => {
  const tab = event.target.closest(".playlist-tab");
  if (!tab) return;
  state.selectedPlaylistId = tab.dataset.id;
  setMessage(playlistMessage, "");
  renderAll();
});

async function createPlaylistAndSelect(body) {
  try {
    const result = await fetchJson("/api/playlists", {
      method: "POST",
      body: JSON.stringify(body)
    });
    state.playlistState = result.playlistState;
    state.selectedPlaylistId = result.playlist.id;
    renderAll();
    playlistNameInput.focus();
    playlistNameInput.select();
    setMessage(playlistMessage, `Liste „${result.playlist.name}“ angelegt. Name kann direkt geändert werden.`);
  } catch (error) {
    setMessage(playlistMessage, error.message, true);
  }
}

newPlaylistButton.addEventListener("click", () => createPlaylistAndSelect({}));

duplicatePlaylistButton.addEventListener("click", () => {
  const playlist = getSelectedPlaylist();
  if (playlist) createPlaylistAndSelect({ copyFromId: playlist.id });
});

playlistNameInput.addEventListener("change", async () => {
  const playlist = getSelectedPlaylist();
  if (!playlist) return;
  try {
    state.playlistState = await fetchJson(`/api/playlists/${playlist.id}`, {
      method: "PATCH",
      body: JSON.stringify({ name: playlistNameInput.value })
    });
    renderAll();
    setMessage(playlistMessage, "Name gespeichert.");
  } catch (error) {
    setMessage(playlistMessage, error.message, true);
  }
});

playlistNameInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") playlistNameInput.blur();
});

activatePlaylistButton.addEventListener("click", async () => {
  const playlist = getSelectedPlaylist();
  if (!playlist) return;
  try {
    state.playlistState = await fetchJson(`/api/playlists/${playlist.id}/activate`, { method: "POST" });
    renderAll();
    setMessage(playlistMessage, `„${playlist.name}“ läuft jetzt auf allen Displays.`);
  } catch (error) {
    setMessage(playlistMessage, error.message, true);
  }
});

deletePlaylistButton.addEventListener("click", async () => {
  const playlist = getSelectedPlaylist();
  if (!playlist) return;
  if (!window.confirm(`Liste „${playlist.name}“ löschen? Die Dateien bleiben in der Mediathek.`)) return;
  try {
    state.playlistState = await fetchJson(`/api/playlists/${playlist.id}`, { method: "DELETE" });
    state.selectedPlaylistId = state.playlistState.activePlaylistId;
    renderAll();
    setMessage(playlistMessage, `Liste „${playlist.name}“ gelöscht.`);
  } catch (error) {
    setMessage(playlistMessage, error.message, true);
  }
});

/* ---------- Forms ---------- */

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(loginMessage, "");
  const password = document.getElementById("passwordInput").value;
  try {
    await fetchJson("/api/login", {
      method: "POST",
      body: JSON.stringify({ password })
    });
    applyAuthState(true);
    document.getElementById("passwordInput").value = "";
    await Promise.all([loadSettings(), loadAll()]);
  } catch (error) {
    setMessage(loginMessage, error.message, true);
  }
});

uploadForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(uploadMessage, "");
  const files = [...filesInput.files];
  if (!files.length) {
    setMessage(uploadMessage, "Bitte zuerst Dateien auswählen.", true);
    return;
  }
  const targetPlaylist = getSelectedPlaylist();

  try {
    setUploadBusy(true, "Videodaten werden analysiert...", 5);

    const metadata = {};
    let processedDurations = 0;
    const videoFiles = files.filter((file) => file.type.startsWith("video/"));
    for (const file of videoFiles) {
      metadata[file.name] = {
        durationSeconds: await readVideoDuration(file)
      };
      processedDurations += 1;
      const progress = 5 + Math.round((processedDurations / Math.max(videoFiles.length, 1)) * 15);
      setUploadBusy(true, `Videodaten werden analysiert (${processedDurations}/${videoFiles.length})...`, progress);
    }

    const batches = splitIntoBatches(files, UPLOAD_BATCH_SIZE);
    let uploadedCount = 0;
    const failed = [];

    for (let batchIndex = 0; batchIndex < batches.length; batchIndex += 1) {
      const batch = batches[batchIndex];
      const formData = new FormData();
      const batchMetadata = {};

      if (targetPlaylist) {
        formData.append("playlistId", targetPlaylist.id);
      }
      for (const file of batch) {
        formData.append("files", file);
        if (metadata[file.name]) {
          batchMetadata[file.name] = metadata[file.name];
        }
      }

      formData.append("metadata", JSON.stringify(batchMetadata));
      setUploadBusy(
        true,
        `Upload Paket ${batchIndex + 1} von ${batches.length} (${uploadedCount + 1}-${uploadedCount + batch.length} von ${files.length})...`,
        20 + Math.round((uploadedCount / files.length) * 75)
      );

      const result = await fetchJson("/api/media", { method: "POST", body: formData });
      failed.push(...(result.failed || []));

      uploadedCount += batch.length;
      setUploadBusy(
        true,
        `Upload Paket ${batchIndex + 1} von ${batches.length} abgeschlossen (${uploadedCount}/${files.length})...`,
        20 + Math.round((uploadedCount / files.length) * 75)
      );
    }

    setUploadBusy(true, "Liste wird aktualisiert...", 98);
    uploadForm.reset();
    await loadAll();
    setUploadBusy(false, "", 0);
    if (failed.length) {
      setMessage(uploadMessage, `${files.length - failed.length} Datei(en) gespeichert. Nicht verarbeitet: ${failed.join(", ")}`, true);
    } else {
      setMessage(uploadMessage, `${files.length} Datei(en) in „${targetPlaylist?.name || "Liste"}“ gespeichert.`);
    }
  } catch (error) {
    setUploadBusy(false, "", 0);
    setMessage(uploadMessage, error.message, true);
    await loadAll().catch(() => {});
  }
});

settingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(settingsMessage, "");
  const payload = {
    imageDuration: Number(document.getElementById("imageDurationInput").value),
    transition: document.getElementById("transitionInput").value,
    syncMode: document.getElementById("syncModeInput").value,
    mediaPadding: Number(document.getElementById("mediaPaddingInput").value),
    background: {
      type: document.getElementById("backgroundTypeInput").value,
      value: document.getElementById("backgroundValueInput").value.trim()
    }
  };

  try {
    state.settings = await fetchJson("/api/settings", {
      method: "POST",
      body: JSON.stringify(payload)
    });
    renderSettings();
    refreshLayoutPreviews();
    setMessage(settingsMessage, "Einstellungen gespeichert.");
  } catch (error) {
    setMessage(settingsMessage, error.message, true);
  }
});

passwordForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  setMessage(passwordMessage, "");

  const currentPassword = document.getElementById("currentPasswordInput").value;
  const newPassword = document.getElementById("newPasswordInput").value;
  const confirmPassword = document.getElementById("confirmPasswordInput").value;

  if (newPassword !== confirmPassword) {
    setMessage(passwordMessage, "Die neuen Passwörter stimmen nicht überein.", true);
    return;
  }

  if (newPassword.length < 6) {
    setMessage(passwordMessage, "Das neue Passwort muss mindestens 6 Zeichen lang sein.", true);
    return;
  }

  try {
    await fetchJson("/api/admin/password", {
      method: "POST",
      body: JSON.stringify({ currentPassword, newPassword })
    });
    passwordForm.reset();
    setMessage(passwordMessage, "Passwort erfolgreich geändert.");
  } catch (error) {
    setMessage(passwordMessage, error.message, true);
  }
});

refreshButton.addEventListener("click", async () => {
  await Promise.all([loadSettings(), loadAll()]);
});

clearAllButton.addEventListener("click", async () => {
  if (!state.media.length) {
    setMessage(uploadMessage, "Es sind keine Medien zum Löschen vorhanden.", true);
    return;
  }

  const confirmed = window.confirm("Wirklich alle Inhalte löschen? Dabei werden alle hochgeladenen Dateien aus der Mediathek und aus allen Listen entfernt. Die Listen selbst bleiben bestehen.");
  if (!confirmed) return;

  setMessage(uploadMessage, "");
  clearAllButton.disabled = true;
  clearAllButton.textContent = "Lösche...";

  try {
    await fetchJson("/api/media", { method: "DELETE" });
    await loadAll();
    setMessage(uploadMessage, "Alle Inhalte wurden gelöscht.");
  } catch (error) {
    setMessage(uploadMessage, error.message, true);
  } finally {
    clearAllButton.disabled = false;
    clearAllButton.textContent = "Alles löschen";
  }
});

logoutButton.addEventListener("click", async () => {
  await fetchJson("/api/logout", { method: "POST" });
  applyAuthState(false);
  state.media = [];
  state.playlistState = { activePlaylistId: null, playlists: [] };
  renderAll();
});

function readVideoDuration(file) {
  return new Promise((resolve) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    video.preload = "metadata";
    video.src = url;
    video.onloadedmetadata = () => {
      const durationSeconds = Number.isFinite(video.duration) ? Math.ceil(video.duration) : 15;
      URL.revokeObjectURL(url);
      resolve(durationSeconds);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(15);
    };
  });
}

bootstrap();
