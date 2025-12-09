// -------------------- STORAGE --------------------
const STORAGE_KEY = "albumOfTheDay";
const STORAGE_VERSION_KEY = "albumOfTheDay_version";
const CURRENT_VERSION = 2;

let albums = [];

function safeStorageOperation(operation) {
  try {
    return operation();
  } catch (e) {
    if (e.name === 'QuotaExceededError' || e.code === 22) {
      alert('Storage is full. Please delete some albums to continue.');
      return false;
    }
    console.error('Storage error:', e);
    return false;
  }
}

function loadAlbums() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      albums = JSON.parse(stored);
      if (!Array.isArray(albums)) albums = [];
    }
  } catch (e) {
    console.error('Failed to load albums:', e);
    albums = [];
  }
}

function saveAlbums() {
  return safeStorageOperation(() => {
    const data = JSON.stringify(albums);
    localStorage.setItem(STORAGE_KEY, data);
    localStorage.setItem(STORAGE_VERSION_KEY, CURRENT_VERSION.toString());
    if ('caches' in window) {
      caches.open('album-data-v1').then(cache => {
        cache.put('/albums-data.json', new Response(data));
      });
    }
    return true;
  });
}

// -------------------- UI ELEMENTS --------------------
const $ = id => document.getElementById(id);
const addBtn = $("add-btn");
const modal = $("modal");
const modalTitle = $("modal-title");
const saveBtn = $("save-btn");
const cancelBtn = $("cancel-btn");
const albumContainer = $("album-container");
const navTabs = $("nav-tabs");
const searchInput = $("search-input");
const clearSearchBtn = $("clear-search-btn");
const sortSelect = $("sort-select");
const backToTopBtn = $("back-to-top");
const loadingIndicator = $("loading-indicator");
const filterToggleBtn = $("filter-toggle-btn");
const filterPanel = $("filter-panel");
const ratingMinInput = $("rating-min");
const ratingMaxInput = $("rating-max");
const releaseYearMinInput = $("release-year-min");
const releaseYearMaxInput = $("release-year-max");
const dateMinInput = $("date-min");
const dateMaxInput = $("date-max");
const applyFiltersBtn = $("apply-filters-btn");
const clearFiltersBtn = $("clear-filters-btn");
const albumNameInput = $("album-name");
const artistNameInput = $("artist-name");
const albumCoverInput = $("album-cover");
const releaseYearInput = $("release-year");
const listenDateInput = $("listen-date");
const albumRatingInput = $("album-rating");
const ratingDisplay = $("rating-display");
const albumNotesInput = $("album-notes");
const detailModal = $("detail-modal");
const closeDetailBtn = $("close-detail");
const editBtn = $("edit-btn");
const deleteBtn = $("delete-btn");
const detailCover = $("detail-cover");
const detailAlbum = $("detail-album");
const detailArtist = $("detail-artist");
const detailDate = $("detail-date");
const detailRating = $("detail-rating");
const detailNotesText = $("detail-notes-text");
const statsModal = $("stats-modal");
const closeStatsBtn = $("close-stats");
const statsTitle = $("stats-title");
const statsBody = $("stats-body");

let editingId = null;
let currentViewingId = null;
let activeTab = "all";

// -------------------- VIRTUALIZATION & PAGINATION --------------------
const BATCH_SIZE = 20;
const SCROLL_THRESHOLD = 400;
let displayedCount = 0;
let filteredAlbumsCache = [];
let isLoading = false;
let allLoaded = false;
let cardPool = [];
let scrollPositions = {};

// -------------------- FILTERS STATE --------------------
let activeFilters = {
  ratingMin: null, ratingMax: null,
  releaseYearMin: null, releaseYearMax: null,
  dateMin: null, dateMax: null
};

// -------------------- UTILITIES --------------------
const generateId = () => Date.now().toString(36) + Math.random().toString(36).substr(2);

const formatDate = dateStr => {
  const d = new Date(dateStr);
  return `${d.getDate()} ${d.toLocaleDateString("en-US", { month: "long" })} ${d.getFullYear()}`;
};

const formatDateShort = dateStr => {
  const d = new Date(dateStr);
  return `${d.getDate()} ${d.toLocaleDateString("en-US", { month: "long" })}`;
};

const formatDateWithYear = formatDate;
const getYear = dateStr => new Date(dateStr).getFullYear();
const getYears = () => [...new Set(albums.map(a => getYear(a.date)))].sort((a, b) => b - a);
const formatRating = r => parseFloat(r) === 10.0 ? "10" : r;

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function highlightText(text, term) {
  if (!term) return escapeHtml(text);
  const escaped = escapeHtml(text);
  const regex = new RegExp(`(${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi');
  return escaped.replace(regex, '<span class="highlight">$1</span>');
}

function filterAlbums(list, searchTerm) {
  let result = list;
  if (searchTerm) {
    const term = searchTerm.toLowerCase();
    result = result.filter(a => 
      a.name.toLowerCase().includes(term) ||
      a.artist.toLowerCase().includes(term) ||
      a.date.includes(term)
    );
  }
  const f = activeFilters;
  if (f.ratingMin !== null) result = result.filter(a => parseFloat(a.rating) >= f.ratingMin);
  if (f.ratingMax !== null) result = result.filter(a => parseFloat(a.rating) <= f.ratingMax);
  if (f.releaseYearMin !== null) result = result.filter(a => a.releaseYear && parseInt(a.releaseYear) >= f.releaseYearMin);
  if (f.releaseYearMax !== null) result = result.filter(a => a.releaseYear && parseInt(a.releaseYear) <= f.releaseYearMax);
  if (f.dateMin !== null) result = result.filter(a => new Date(a.date) >= new Date(f.dateMin));
  if (f.dateMax !== null) result = result.filter(a => new Date(a.date) <= new Date(f.dateMax));
  return result;
}

function sortAlbums(list, mode) {
  const sorted = [...list];
  switch (mode) {
    case "date-asc": sorted.sort((a, b) => new Date(a.date) - new Date(b.date)); break;
    case "date-desc": sorted.sort((a, b) => new Date(b.date) - new Date(a.date)); break;
    case "rating-desc": sorted.sort((a, b) => parseFloat(b.rating) - parseFloat(a.rating)); break;
    case "rating-asc": sorted.sort((a, b) => parseFloat(a.rating) - parseFloat(b.rating)); break;
  }
  return sorted;
}

// -------------------- FALLBACK IMAGE --------------------
const fallbackSvg = `data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"%3E%3Crect fill="%2327272a" width="200" height="200"/%3E%3Ctext fill="%2371717a" x="100" y="105" text-anchor="middle" font-size="40"%3E🎵%3C/text%3E%3C/svg%3E`;

// -------------------- LAZY LOADING IMAGES --------------------
const imageObserver = 'IntersectionObserver' in window ? new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      const img = entry.target;
      const src = img.dataset.src;
      if (src) {
        img.src = src;
        img.classList.add('loading');
        img.onload = () => img.classList.remove('loading');
        img.onerror = () => { img.src = fallbackSvg; img.classList.remove('loading'); };
        delete img.dataset.src;
      }
      imageObserver.unobserve(img);
    }
  });
}, { rootMargin: '200px' }) : null;

// -------------------- SCROLL HANDLING --------------------
let lastScrollY = 0;
let ticking = false;

function handleScroll() {
  const scrollY = window.scrollY;
  
  if (scrollY > 300) {
    if (scrollY < lastScrollY) {
      backToTopBtn.classList.remove("hidden");
      backToTopBtn.classList.add("visible");
    } else {
      backToTopBtn.classList.remove("visible");
    }
  } else {
    backToTopBtn.classList.remove("visible");
    backToTopBtn.classList.add("hidden");
  }
  
  lastScrollY = scrollY;
  
  if (!ticking && !allLoaded && !isLoading) {
    ticking = true;
    requestAnimationFrame(() => {
      checkLoadMore();
      ticking = false;
    });
  }
}

function checkLoadMore() {
  const scrollBottom = window.innerHeight + window.scrollY;
  const docHeight = document.documentElement.scrollHeight;
  
  if (docHeight - scrollBottom < SCROLL_THRESHOLD && !isLoading && !allLoaded) {
    loadMoreAlbums();
  }
}

function scrollToTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
}

window.addEventListener("scroll", handleScroll, { passive: true });
backToTopBtn.addEventListener("click", scrollToTop);

// -------------------- NAV TABS --------------------
function renderNavTabs() {
  const years = getYears();
  navTabs.innerHTML = `<button class="nav-tab ${activeTab === "all" ? "active" : ""}" data-tab="all">All Albums</button>` +
    years.map(y => `<button class="nav-tab ${activeTab === String(y) ? "active" : ""}" data-tab="${y}">${y}</button>`).join('');

  navTabs.querySelectorAll(".nav-tab").forEach(tab => {
    tab.addEventListener("click", () => {
      scrollPositions[activeTab] = window.scrollY;
      activeTab = tab.dataset.tab;
      sortSelect.value = activeTab === "all" ? "date-desc" : "date-asc";
      searchInput.value = "";
      clearSearchBtn.classList.add("hidden");
      resetAndRender();
      const savedPos = scrollPositions[activeTab] || 0;
      requestAnimationFrame(() => window.scrollTo(0, savedPos));
    });
  });

  const activeTabEl = navTabs.querySelector(".nav-tab.active");
  if (activeTabEl) activeTabEl.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
}

navTabs.addEventListener("wheel", e => {
  if (e.deltaY !== 0) {
    e.preventDefault();
    navTabs.scrollLeft += e.deltaY;
  }
}, { passive: false });

// -------------------- CARD POOLING --------------------
function getCardFromPool() {
  return cardPool.pop() || document.createElement("div");
}

function returnCardToPool(card) {
  card.className = "";
  card.innerHTML = "";
  card.onclick = null;
  if (cardPool.length < 50) cardPool.push(card);
}

// -------------------- CREATE ALBUM CARD --------------------
function createAlbumCard(album, showYear, searchTerm, delay = 0) {
  const card = getCardFromPool();
  card.className = "album-card";
  card.dataset.id = album.id;
  card.style.animationDelay = `${delay * 50}ms`;

  const dateDisplay = showYear ? formatDateWithYear(album.date) : formatDateShort(album.date);
  const nameHtml = highlightText(album.name, searchTerm);
  const artistHtml = highlightText(album.artist, searchTerm);

  card.innerHTML = `
    <img class="album-cover" data-src="${album.cover || fallbackSvg}" src="${fallbackSvg}" alt="${escapeHtml(album.name)}" loading="lazy" />
    <div class="album-info">
      <span class="album-date">${dateDisplay}</span>
      <div class="album-name">${nameHtml}</div>
      <div class="album-artist">${artistHtml}</div>
      <div class="album-meta">
        <span class="album-rating">${formatRating(album.rating)}</span>
      </div>
    </div>
  `;

  const img = card.querySelector('.album-cover');
  if (imageObserver) imageObserver.observe(img);
  else {
    img.src = album.cover || fallbackSvg;
    img.onerror = () => img.src = fallbackSvg;
  }

  card.onclick = () => openDetailModal(album.id);
  return card;
}

// -------------------- RENDER ALBUMS --------------------
function resetAndRender() {
  displayedCount = 0;
  allLoaded = false;
  isLoading = false;
  renderAlbums();
}

function renderAlbums() {
  const searchTerm = searchInput.value.trim();
  
  if (albums.length === 0) {
    albumContainer.innerHTML = `
      <div class="empty-state">
        <h2>No albums yet</h2>
        <p>Start logging your music journey by adding your first album.</p>
        <button id="empty-add-btn" class="btn-primary" style="padding: 14px 30px;">+ Add Your First Album</button>
      </div>
    `;
    $("empty-add-btn")?.addEventListener("click", openAddModal);
    return;
  }

  let baseAlbums = activeTab === "all" ? albums : albums.filter(a => getYear(a.date) === parseInt(activeTab));
  let filtered = filterAlbums(baseAlbums, searchTerm);
  filtered = sortAlbums(filtered, sortSelect.value);
  filteredAlbumsCache = filtered;

  if (filtered.length === 0) {
    albumContainer.innerHTML = `
      <div class="no-results">
        <h3>No albums found</h3>
        <p>Try a different search term or adjust filters</p>
      </div>
    `;
    return;
  }

  const title = activeTab === "all" ? "All Albums" : activeTab;
  
  albumContainer.innerHTML = `
    <div class="view-header">
      <div class="view-header-left">
        <h2 class="view-title">${title}</h2>
      </div>
      <button class="stats-btn" data-year="${activeTab}">Statistics</button>
    </div>
    <div class="albums-grid" id="albums-grid"></div>
  `;

  displayedCount = 0;
  allLoaded = false;
  loadMoreAlbums();
  attachStatsListeners();
}

function loadMoreAlbums() {
  if (isLoading || allLoaded) return;
  isLoading = true;
  loadingIndicator.classList.remove("hidden");

  requestAnimationFrame(() => {
    const grid = $("albums-grid");
    if (!grid) { isLoading = false; loadingIndicator.classList.add("hidden"); return; }

    const searchTerm = searchInput.value.trim();
    const showYear = activeTab === "all";
    const start = displayedCount;
    const end = Math.min(start + BATCH_SIZE, filteredAlbumsCache.length);
    const fragment = document.createDocumentFragment();

    for (let i = start; i < end; i++) {
      fragment.appendChild(createAlbumCard(filteredAlbumsCache[i], showYear, searchTerm, i - start));
    }

    grid.appendChild(fragment);
    displayedCount = end;
    allLoaded = displayedCount >= filteredAlbumsCache.length;
    isLoading = false;
    loadingIndicator.classList.add("hidden");
  });
}

function attachStatsListeners() {
  albumContainer.querySelectorAll(".stats-btn").forEach(btn => {
    btn.addEventListener("click", () => openStatsModal(btn.dataset.year));
  });
}

// -------------------- SEARCH --------------------
searchInput.addEventListener("input", () => {
  clearSearchBtn.classList.toggle("hidden", !searchInput.value);
  clearTimeout(searchInput._timeout);
  searchInput._timeout = setTimeout(resetAndRender, 150);
});

clearSearchBtn.addEventListener("click", () => {
  searchInput.value = "";
  clearSearchBtn.classList.add("hidden");
  resetAndRender();
});

// -------------------- SORT --------------------
sortSelect.addEventListener("change", () => {
  const scrollPos = window.scrollY;
  filteredAlbumsCache = sortAlbums(filteredAlbumsCache, sortSelect.value);
  displayedCount = 0;
  allLoaded = false;
  const grid = $("albums-grid");
  if (grid) {
    grid.innerHTML = "";
    loadMoreAlbums();
  }
  requestAnimationFrame(() => window.scrollTo(0, scrollPos));
});

// -------------------- FILTERS --------------------
filterToggleBtn.addEventListener("click", () => {
  filterPanel.classList.toggle("hidden");
  filterToggleBtn.classList.toggle("active");
});

applyFiltersBtn.addEventListener("click", () => {
  activeFilters = {
    ratingMin: ratingMinInput.value ? parseFloat(ratingMinInput.value) : null,
    ratingMax: ratingMaxInput.value ? parseFloat(ratingMaxInput.value) : null,
    releaseYearMin: releaseYearMinInput.value ? parseInt(releaseYearMinInput.value) : null,
    releaseYearMax: releaseYearMaxInput.value ? parseInt(releaseYearMaxInput.value) : null,
    dateMin: dateMinInput.value || null,
    dateMax: dateMaxInput.value || null
  };
  resetAndRender();
});

clearFiltersBtn.addEventListener("click", () => {
  ratingMinInput.value = ratingMaxInput.value = "";
  releaseYearMinInput.value = releaseYearMaxInput.value = "";
  dateMinInput.value = dateMaxInput.value = "";
  activeFilters = { ratingMin: null, ratingMax: null, releaseYearMin: null, releaseYearMax: null, dateMin: null, dateMax: null };
  resetAndRender();
});

// -------------------- MODALS --------------------
function showModal(m) {
  m.classList.remove("hidden");
  requestAnimationFrame(() => m.classList.add("visible"));
}

function hideModal(m) {
  m.classList.remove("visible");
  setTimeout(() => m.classList.add("hidden"), 300);
}

function openAddModal() {
  editingId = null;
  modalTitle.textContent = "Add Album";
  albumNameInput.value = artistNameInput.value = albumCoverInput.value = releaseYearInput.value = albumNotesInput.value = "";
  listenDateInput.value = new Date().toISOString().split("T")[0];
  albumRatingInput.value = 50;
  ratingDisplay.textContent = "5.0";
  showModal(modal);
}

function openEditModal(album) {
  editingId = album.id;
  modalTitle.textContent = "Edit Album";
  albumNameInput.value = album.name;
  artistNameInput.value = album.artist;
  albumCoverInput.value = album.cover;
  releaseYearInput.value = album.releaseYear || "";
  listenDateInput.value = album.date;
  albumRatingInput.value = parseFloat(album.rating) * 10;
  ratingDisplay.textContent = album.rating;
  albumNotesInput.value = album.notes;
  hideModal(detailModal);
  setTimeout(() => showModal(modal), 300);
}

function closeModal() { hideModal(modal); editingId = null; }

function openDetailModal(id) {
  const album = albums.find(a => a.id === id);
  if (!album) return;
  currentViewingId = id;
  detailCover.src = album.cover || fallbackSvg;
  detailCover.onerror = () => detailCover.src = fallbackSvg;
  detailAlbum.textContent = album.name;
  detailArtist.textContent = album.artist;
  detailDate.textContent = formatDate(album.date);
  detailRating.textContent = formatRating(album.rating) + "/10";
  let notes = album.releaseYear ? `Released: ${album.releaseYear}\n\n` : "";
  notes += album.notes || "";
  detailNotesText.textContent = notes || "No additional information.";
  showModal(detailModal);
}

function closeDetailModal() { hideModal(detailModal); currentViewingId = null; }

// -------------------- STATS --------------------
function getMostCommonReleaseYear(list) {
  const counts = {};
  list.forEach(a => { if (a.releaseYear) counts[a.releaseYear] = (counts[a.releaseYear] || 0) + 1; });
  let max = { year: null, count: 0 };
  for (const [y, c] of Object.entries(counts)) if (c > max.count) max = { year: y, count: c };
  return max;
}

function openStatsModal(yearStr) {
  const isAll = yearStr === "all";
  const list = isAll ? albums : albums.filter(a => getYear(a.date) === parseInt(yearStr));
  statsTitle.textContent = isAll ? "All Albums Statistics" : `${yearStr} Statistics`;

  if (list.length === 0) {
    statsBody.innerHTML = `<p>No albums logged${isAll ? " yet" : ` for ${yearStr}`}.</p>`;
  } else {
    const avg = (list.reduce((s, a) => s + parseFloat(a.rating), 0) / list.length).toFixed(1);
    const common = getMostCommonReleaseYear(list);
    const commonDisplay = common.year ? `${common.year} (${common.count})` : "N/A";

    let extraStats = "";
    if (isAll && list.length > 0) {
      const yearData = {};
      list.forEach(a => {
        const y = getYear(a.date);
        if (!yearData[y]) yearData[y] = { total: 0, count: 0 };
        yearData[y].total += parseFloat(a.rating);
        yearData[y].count++;
      });
      const yearAvgs = Object.entries(yearData).map(([y, d]) => ({ year: y, avg: d.total / d.count })).sort((a, b) => b.avg - a.avg);
      if (yearAvgs.length > 0) {
        extraStats = `
          <div class="stat-card"><div class="stat-label">Best Year</div><div class="stat-value">${yearAvgs[0].year} (${yearAvgs[0].avg.toFixed(1)})</div></div>
          <div class="stat-card"><div class="stat-label">Worst Year</div><div class="stat-value">${yearAvgs[yearAvgs.length - 1].year} (${yearAvgs[yearAvgs.length - 1].avg.toFixed(1)})</div></div>
        `;
      }
    }

    statsBody.innerHTML = `
      <div class="stats-grid">
        <div class="stat-card"><div class="stat-label">Average Rating</div><div class="stat-value">${avg}</div></div>
        <div class="stat-card"><div class="stat-label">Total Albums Logged</div><div class="stat-value">${list.length}</div></div>
        <div class="stat-card"><div class="stat-label">Most Common Release Year</div><div class="stat-value">${commonDisplay}</div></div>
        ${extraStats}
      </div>
    `;
  }
  showModal(statsModal);
}

function closeStatsModal() { hideModal(statsModal); }

// -------------------- SAVE / DELETE --------------------
function saveAlbum() {
  const name = albumNameInput.value.trim();
  const artist = artistNameInput.value.trim();
  const cover = albumCoverInput.value.trim();
  const releaseYear = releaseYearInput.value.trim();
  const date = listenDateInput.value;
  const rating = (albumRatingInput.value / 10).toFixed(1);
  const notes = albumNotesInput.value.trim();

  if (!name || !artist || !date) {
    alert("Please fill in album name, artist name, and date.");
    return;
  }

  if (editingId) {
    const idx = albums.findIndex(a => a.id === editingId);
    if (idx !== -1) albums[idx] = { ...albums[idx], name, artist, cover, releaseYear, date, rating, notes };
  } else {
    albums.push({ id: generateId(), name, artist, cover, releaseYear, date, rating, notes });
  }

  if (saveAlbums()) {
    renderNavTabs();
    resetAndRender();
    closeModal();
  }
}

function deleteAlbum() {
  if (!currentViewingId) return;
  if (confirm("Delete this album?")) {
    albums = albums.filter(a => a.id !== currentViewingId);
    saveAlbums();
    renderNavTabs();
    resetAndRender();
    closeDetailModal();
  }
}

// -------------------- EVENT LISTENERS --------------------
albumRatingInput.addEventListener("input", () => {
  ratingDisplay.textContent = (albumRatingInput.value / 10).toFixed(1);
});

addBtn.addEventListener("click", openAddModal);
cancelBtn.addEventListener("click", closeModal);
saveBtn.addEventListener("click", saveAlbum);
modal.querySelector(".modal-overlay").addEventListener("click", closeModal);
closeDetailBtn.addEventListener("click", closeDetailModal);
detailModal.querySelector(".modal-overlay").addEventListener("click", closeDetailModal);
editBtn.addEventListener("click", () => { const a = albums.find(a => a.id === currentViewingId); if (a) openEditModal(a); });
deleteBtn.addEventListener("click", deleteAlbum);
closeStatsBtn.addEventListener("click", closeStatsModal);
statsModal.querySelector(".modal-overlay").addEventListener("click", closeStatsModal);

// -------------------- INITIALIZE --------------------
loadAlbums();
sortSelect.value = "date-desc";
renderNavTabs();
renderAlbums();
