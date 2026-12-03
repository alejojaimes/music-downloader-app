/* ═══════════════════════════════════════════════════════
   AppMusic – Renderer process
   ═══════════════════════════════════════════════════════ */

"use strict";

// ── State ────────────────────────────────────────────────
let currentPreview = null; // { title, thumbnail, duration, uploader }
let isDownloading = false;
let downloadDir = "";

// ── Boot ─────────────────────────────────────────────────
(async function boot() {
    try {
        downloadDir = await window.electronAPI.getDownloadDir();
        document.getElementById("destHint").textContent =
            `Destino: ${downloadDir}`;
    } catch (_) {}

    window.electronAPI.onYtDlpStatus((status) => {
        const overlay = document.getElementById("bootOverlay");
        const msg = document.getElementById("bootMsg");

        if (status.error) {
            msg.textContent = status.error;
            overlay.classList.remove("is-busy");
            overlay.classList.add("is-error");
            return;
        }

        if (status.downloading) {
            msg.textContent = "Descargando yt-dlp (primera vez)…";
            overlay.classList.add("is-busy");
            return;
        }

        if (status.updating) {
            msg.textContent = "Afinando el motor de descargas…";
            overlay.classList.add("is-busy");
            return;
        }

        if (status.ready) {
            msg.textContent = "¡Listo!";
            overlay.classList.remove("is-busy");
            document.getElementById("mainLayout").style.display = "flex";
            loadRecent();
            requestAnimationFrame(() => overlay.classList.add("is-leaving"));
            setTimeout(() => {
                overlay.style.display = "none";
            }, 450);
        }
    });
})();

// Equalizer bars for the boot screen and the progress card
function buildBars(container, count, shape) {
    for (let i = 0; i < count; i++) {
        const bar = document.createElement("span");
        bar.style.setProperty("--i", i);
        bar.style.setProperty("--h", shape(i / (count - 1)).toFixed(2));
        container.appendChild(bar);
    }
}
// Bell-shaped wave: tall in the middle, short at the edges
buildBars(document.getElementById("bootEq"), 29, (t) =>
    0.25 + 0.75 * Math.sin(Math.PI * t),
);
buildBars(document.querySelector(".progress-eq"), 36, (t) =>
    0.3 + 0.7 * Math.abs(Math.sin(t * 9)),
);

// ── Tab switching ─────────────────────────────────────────
function switchTab(target) {
    document
        .querySelectorAll(".tab-btn")
        .forEach((b) => b.classList.toggle("active", b.dataset.tab === target));
    document
        .querySelectorAll(".tab-panel")
        .forEach((p) => p.classList.toggle("active", p.id === `tab-${target}`));

    if (target === "move") loadFiles();
    if (target === "history") loadHistory();
    if (target === "download") loadRecent();
}

document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});
document
    .getElementById("seeAllHistoryBtn")
    .addEventListener("click", () => switchTab("history"));

// ── Window controls ───────────────────────────────────────
document
    .getElementById("btnMin")
    .addEventListener("click", () => window.electronAPI.minimize());
document
    .getElementById("btnMax")
    .addEventListener("click", () => window.electronAPI.maximize());
document
    .getElementById("btnClose")
    .addEventListener("click", () => window.electronAPI.close());

// ════════════════════════════════════════════════════════
// DOWNLOAD TAB
// ════════════════════════════════════════════════════════

const urlInput = document.getElementById("urlInput");
const previewBtn = document.getElementById("previewBtn");
const downloadBtn = document.getElementById("downloadBtn");
const previewCard = document.getElementById("previewCard");

// Preview
previewBtn.addEventListener("click", fetchPreview);
urlInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") fetchPreview();
});

function updateQualityOptions(maxBitrate) {
    const note = document.getElementById("qualityNote");
    const radio320 = document.querySelector("#qualityPill320 input");
    const radio128 = document.querySelector("#qualityPill128 input");

    if (maxBitrate > 0 && maxBitrate < 256) {
        // Source audio is below 256 kbps — 320 kbps would just upsample
        radio128.checked = true;
        radio320.checked = false;
        note.textContent = `Fuente de audio: ~${maxBitrate} kbps. Se seleccionó 128 kbps para evitar upsampling.`;
        note.style.display = "block";
    } else if (maxBitrate >= 256) {
        radio320.checked = true;
        radio128.checked = false;
        note.textContent = `Fuente de audio: ~${maxBitrate} kbps.`;
        note.style.display = "block";
    } else {
        note.style.display = "none";
    }
}

async function fetchPreview() {
    const url = urlInput.value.trim();
    if (!url) return showDownloadStatus("Ingresa una URL de YouTube.", "error");

    const previewLabel = document.getElementById("previewBtnLabel");
    previewBtn.disabled = true;
    previewLabel.textContent = "Buscando…";
    hideDownloadStatus();
    previewCard.style.display = "none";
    downloadBtn.disabled = true;
    currentPreview = null;

    try {
        const info = await window.electronAPI.getInfo(url);
        currentPreview = info;

        document.getElementById("previewThumb").src = info.thumbnail || "";
        document.getElementById("previewTitle").textContent =
            info.title || "Sin título";
        document.getElementById("previewMeta").textContent = [
            info.uploader,
            info.duration,
        ]
            .filter(Boolean)
            .join(" · ");

        updateQualityOptions(info.maxAudioBitrate || 0);

        previewCard.style.display = "block";
        downloadBtn.disabled = false;
    } catch (err) {
        showDownloadStatus(
            "No se pudo obtener info: " + (err.message || err),
            "error",
        );
    } finally {
        previewBtn.disabled = false;
        previewLabel.textContent = "Vista previa";
    }
}

// Download
downloadBtn.addEventListener("click", startDownload);

async function startDownload() {
    if (isDownloading) return;
    if (!currentPreview)
        return showDownloadStatus("Primero haz vista previa.", "error");

    const url = urlInput.value.trim();
    const quality = document.querySelector(
        'input[name="quality"]:checked',
    ).value;

    isDownloading = true;
    downloadBtn.disabled = true;
    previewBtn.disabled = true;
    hideDownloadStatus();
    document.getElementById("progressSong").textContent =
        currentPreview.title || "";
    setProgressPhase("Preparando descarga…");
    showProgress(0);

    window.electronAPI.onProgress((data) => {
        if (data.phase === "done") return; // handled in resolve

        if (data.phase === "converting") {
            setProgress(100);
            setProgressPhase("Convirtiendo a MP3…");
            document.getElementById("progressLabel").textContent =
                "Casi listo";
            return;
        }

        const pct = Math.round(data.percent || 0);
        setProgress(pct);
        setProgressPhase("Descargando tu música…");
        const label = [data.totalSize, data.speed, data.eta && `ETA ${data.eta}`]
            .filter(Boolean)
            .join("  ·  ");
        document.getElementById("progressLabel").textContent = label;
    });

    try {
        const result = await window.electronAPI.download(url, quality);
        setProgress(100);
        setProgressPhase("¡Descarga completa!");
        showDownloadStatus(`✓ Descargado: "${result.title}"`, "success");

        // Reset
        urlInput.value = "";
        currentPreview = null;
        previewCard.style.display = "none";
        downloadBtn.disabled = true;
        loadRecent();
        setTimeout(() => hideProgress(), 2000);
    } catch (err) {
        showDownloadStatus("Error: " + (err.message || err), "error");
        hideProgress();
    } finally {
        isDownloading = false;
        downloadBtn.disabled = false;
        previewBtn.disabled = false;
    }
}

// Progress helpers
function showProgress(pct) {
    document.getElementById("progressWrap").style.display = "flex";
    setProgress(pct);
}
function hideProgress() {
    document.getElementById("progressWrap").style.display = "none";
    setProgress(0);
}
const RING_LENGTH = 2 * Math.PI * 52; // circumference of the progress ring

function setProgress(pct) {
    const clamped = Math.max(0, Math.min(pct, 100));
    document.getElementById("progressFill").style.width = `${clamped}%`;
    document.getElementById("progressRing").style.strokeDashoffset =
        RING_LENGTH * (1 - clamped / 100);
    document.getElementById("progressPct").textContent = `${clamped}%`;
}
function setProgressPhase(text) {
    document.getElementById("progressPhase").textContent = text;
}

// Status helpers
function showDownloadStatus(msg, type) {
    const el = document.getElementById("downloadStatus");
    el.textContent = msg;
    el.className = `status-msg show ${type}`;
}
function hideDownloadStatus() {
    const el = document.getElementById("downloadStatus");
    el.className = "status-msg";
    el.textContent = "";
}

// ════════════════════════════════════════════════════════
// MOVE TAB
// ════════════════════════════════════════════════════════

document.getElementById("refreshFilesBtn").addEventListener("click", loadFiles);
document
    .getElementById("selectAllBtn")
    .addEventListener("click", toggleSelectAll);
document.getElementById("moveBtn").addEventListener("click", moveSelected);
document.getElementById("deleteBtn").addEventListener("click", deleteSelected);
document
    .getElementById("searchFilesInput")
    .addEventListener("input", renderFiles);

let allFiles = [];
let allSelected = false;

async function loadFiles() {
    try {
        allFiles = await window.electronAPI.listFiles();
        renderFiles();
    } catch (err) {
        document.getElementById("fileList").innerHTML =
            `<p class="empty-msg">Error al listar archivos: ${err.message}</p>`;
    }
}

function renderFiles() {
    const container = document.getElementById("fileList");
    const query = document
        .getElementById("searchFilesInput")
        .value.trim()
        .toLowerCase();
    const filtered = query
        ? allFiles.filter((f) => f.name.toLowerCase().includes(query))
        : allFiles;

    if (!filtered.length) {
        container.innerHTML = query
            ? '<p class="empty-msg">Sin resultados para esa búsqueda.</p>'
            : '<p class="empty-msg">No hay canciones en la carpeta AppMusic/</p>';
        updateMoveBtn();
        return;
    }

    container.innerHTML = "";
    filtered.forEach((file) => {
        const item = document.createElement("div");
        item.className = "file-item";
        item.dataset.path = file.path;

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.className = "file-checkbox";
        cb.addEventListener("change", () => {
            item.classList.toggle("selected", cb.checked);
            updateMoveBtn();
        });

        const icon = document.createElement("span");
        icon.className = "file-icon";
        icon.innerHTML = NOTE_ICON;

        const name = document.createElement("span");
        name.className = "file-name";
        name.textContent = file.name;

        const size = document.createElement("span");
        size.className = "file-size";
        size.textContent = formatSize(file.size);

        item.addEventListener("click", (e) => {
            if (e.target === cb) return;
            cb.checked = !cb.checked;
            cb.dispatchEvent(new Event("change"));
        });

        item.append(cb, icon, name, size);
        container.appendChild(item);
    });

    updateMoveBtn();
}

function toggleSelectAll() {
    allSelected = !allSelected;
    document.querySelectorAll(".file-item").forEach((item) => {
        const cb = item.querySelector(".file-checkbox");
        cb.checked = allSelected;
        item.classList.toggle("selected", allSelected);
    });
    document.getElementById("selectAllBtn").textContent = allSelected
        ? "Deseleccionar todo"
        : "Seleccionar todo";
    updateMoveBtn();
}

function updateMoveBtn() {
    const checked = document.querySelectorAll(".file-checkbox:checked").length;
    document.getElementById("selectedCount").textContent =
        `${checked} seleccionada${checked !== 1 ? "s" : ""}`;
    document.getElementById("moveBtn").disabled = checked === 0;
    document.getElementById("deleteBtn").disabled = checked === 0;
}

async function moveSelected() {
    const selected = [...document.querySelectorAll(".file-item.selected")].map(
        (item) => item.dataset.path,
    );

    if (!selected.length) return;

    const destination = await window.electronAPI.openFolderDialog();
    if (!destination) return;

    const moveBtn = document.getElementById("moveBtn");
    const moveBtnLbl = document.getElementById("moveBtnLabel");
    moveBtn.disabled = true;
    moveBtnLbl.textContent = "Copiando…";

    try {
        const results = await window.electronAPI.moveFiles(
            selected,
            destination,
        );
        const failed = results.filter((r) => !r.success);

        if (failed.length === 0) {
            showMoveStatus(
                `✓ ${results.length} archivo${results.length !== 1 ? "s" : ""} copiado${results.length !== 1 ? "s" : ""} correctamente.`,
                "success",
            );
        } else {
            showMoveStatus(
                `${results.length - failed.length} copiado(s). ${failed.length} error(es): ${failed.map((f) => f.file).join(", ")}`,
                "error",
            );
        }

        await loadFiles();
    } catch (err) {
        showMoveStatus("Error al mover: " + err.message, "error");
    } finally {
        moveBtn.disabled = false;
        moveBtnLbl.textContent = "Copiar a…";
    }
}

async function deleteSelected() {
    const selected = [...document.querySelectorAll(".file-item.selected")].map(
        (item) => item.dataset.path,
    );

    if (!selected.length) return;

    const n = selected.length;
    if (
        !confirm(
            `¿Eliminar ${n} archivo${n !== 1 ? "s" : ""}? Esta acción no se puede deshacer.`,
        )
    )
        return;

    const deleteBtn = document.getElementById("deleteBtn");
    deleteBtn.disabled = true;

    try {
        const results = await window.electronAPI.deleteFiles(selected);
        const failed = results.filter((r) => !r.success);

        if (failed.length === 0) {
            showMoveStatus(
                `✓ ${results.length} archivo${results.length !== 1 ? "s" : ""} eliminado${results.length !== 1 ? "s" : ""}.`,
                "success",
            );
        } else {
            showMoveStatus(
                `${results.length - failed.length} eliminado(s). ${failed.length} error(es).`,
                "error",
            );
        }

        await loadFiles();
    } catch (err) {
        showMoveStatus("Error al eliminar: " + err.message, "error");
    } finally {
        deleteBtn.disabled = false;
    }
}

function showMoveStatus(msg, type) {
    const el = document.getElementById("moveStatus");
    el.textContent = msg;
    el.className = `status-msg show ${type}`;
    setTimeout(() => {
        el.className = "status-msg";
    }, 5000);
}

// ════════════════════════════════════════════════════════
// HISTORY TAB
// ════════════════════════════════════════════════════════

document
    .getElementById("refreshHistoryBtn")
    .addEventListener("click", loadHistory);
document
    .getElementById("clearHistoryBtn")
    .addEventListener("click", async () => {
        if (!confirm("¿Limpiar todo el historial?")) return;
        await window.electronAPI.clearHistory();
        await loadHistory();
    });
document
    .getElementById("searchHistoryInput")
    .addEventListener("input", () => renderHistory(allHistory));

let allHistory = [];

async function loadHistory() {
    const container = document.getElementById("historyList");
    container.innerHTML = '<p class="empty-msg">Cargando…</p>';

    try {
        allHistory = await window.electronAPI.getHistory();
        renderHistory(allHistory);
    } catch (err) {
        container.innerHTML = `<p class="empty-msg">Error: ${err.message}</p>`;
    }
}

function renderHistory(entries) {
    const container = document.getElementById("historyList");
    const query = document
        .getElementById("searchHistoryInput")
        .value.trim()
        .toLowerCase();
    const filtered = query
        ? entries.filter((e) => (e.title || "").toLowerCase().includes(query))
        : entries;

    if (!filtered.length) {
        container.innerHTML = query
            ? '<p class="empty-msg">Sin resultados para esa búsqueda.</p>'
            : '<p class="empty-msg">Sin historial todavía.</p>';
        return;
    }

    container.innerHTML = "";
    filtered.forEach((entry) => renderHistoryEntry(entry, container));
}

function renderHistoryEntry(entry, container) {
    const item = document.createElement("div");
    item.className = `history-item${entry.fileExists ? "" : " missing"}`;

    // Info
    const info = document.createElement("div");
    info.className = "history-info";

    const title = document.createElement("p");
    title.className = "history-title";
    title.textContent = entry.title || "Sin título";

    const meta = document.createElement("p");
    meta.className = "history-meta";
    const quality = document.createElement("span");
    quality.className = "q";
    quality.textContent = `MP3 · ${entry.quality || "?"} kbps`;
    meta.append(
        quality,
        [formatSize(entry.size), formatDate(entry.date)]
            .filter(Boolean)
            .map((s) => `  ·  ${s}`)
            .join(""),
    );

    info.append(title, meta);

    if (!entry.fileExists) {
        const tag = document.createElement("p");
        tag.className = "history-missing-tag";
        tag.textContent = "⚠ Archivo no encontrado";
        info.appendChild(tag);
    }

    // Re-download button
    const reBtn = document.createElement("button");
    reBtn.className = "icon-btn";
    reBtn.title = "Volver a descargar";
    reBtn.innerHTML = DOWNLOAD_ICON;
    reBtn.addEventListener("click", () => triggerRedownload(entry.url));

    item.append(createSongThumb(entryThumb(entry)), info, reBtn);
    container.appendChild(item);
}

function triggerRedownload(url) {
    switchTab("download");
    document.getElementById("urlInput").value = url;
    fetchPreview();
}

// ── Recent history strip (download tab) ──────────────────
async function loadRecent() {
    const section = document.getElementById("recentSection");
    const grid = document.getElementById("recentGrid");
    let entries = [];
    try {
        entries = await window.electronAPI.getHistory();
    } catch (_) {}

    if (!entries.length) {
        section.style.display = "none";
        return;
    }

    grid.innerHTML = "";
    entries.slice(0, 3).forEach((entry) => {
        const card = document.createElement("div");
        card.className = "recent-card";
        card.title = entry.title || "";

        const info = document.createElement("div");
        info.className = "recent-info";
        const title = document.createElement("p");
        title.className = "recent-title";
        title.textContent = entry.title || "Sin título";
        const meta = document.createElement("p");
        meta.className = "recent-meta";
        meta.textContent = `MP3 · ${entry.quality || "?"} kbps`;
        info.append(title, meta);

        card.append(createSongThumb(entryThumb(entry)), info);
        card.addEventListener("click", () => triggerRedownload(entry.url));
        grid.appendChild(card);
    });
    section.style.display = "block";
}

// Older history entries have no saved thumbnail: derive it from the video id
function entryThumb(entry) {
    if (entry.thumbnail) return entry.thumbnail;
    const m = /(?:v=|youtu\.be\/|shorts\/)([\w-]{11})/.exec(entry.url || "");
    return m ? `https://i.ytimg.com/vi/${m[1]}/mqdefault.jpg` : "";
}

function createSongThumb(src) {
    const thumb = document.createElement("div");
    thumb.className = "song-thumb";
    thumb.textContent = "♫";
    if (src) {
        const img = document.createElement("img");
        img.src = src;
        img.alt = "";
        img.onerror = () => img.remove();
        thumb.appendChild(img);
    }
    return thumb;
}

const NOTE_ICON =
    '<svg viewBox="0 0 24 24" fill="none"><path d="M9 18V5l11-2v13" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="6" cy="18" r="3" stroke="currentColor" stroke-width="2"/><circle cx="17" cy="16" r="3" stroke="currentColor" stroke-width="2"/></svg>';
const DOWNLOAD_ICON =
    '<svg viewBox="0 0 24 24" fill="none"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

// ════════════════════════════════════════════════════════
// UTILS
// ════════════════════════════════════════════════════════

function formatSize(bytes) {
    if (!bytes) return "";
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(iso) {
    if (!iso) return "";
    try {
        return new Date(iso).toLocaleDateString("es-CO", {
            day: "2-digit",
            month: "short",
            year: "numeric",
        });
    } catch {
        return iso.slice(0, 10);
    }
}
