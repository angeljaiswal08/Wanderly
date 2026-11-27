/* ==========================================================================
   WANDERLY — Complete Application Logic (Vanilla JS + IndexedDB + localStorage)
   ========================================================================== */

(() => {
  'use strict';

  /* ------------------------------------------------------------------------
     1. Constants, Currency Symbols & LocalStorage Keys
     ------------------------------------------------------------------------ */
  const DB_NAME = 'WanderlyDB';
  const DB_VERSION = 1;
  const ITEMS_PER_PAGE = 20;

  const LS_KEYS = {
    RECENT_SEARCHES: 'wanderly_recent_searches',
    FAVORITES: 'wanderly_favorite_ids',
    RECENT_VIEWED: 'wanderly_recent_viewed_ids',
    LAST_DEST: 'wanderly_last_selected_dest'
  };

  const CURRENCY_SYMBOLS = {
    USD: '$',
    INR: '₹',
    EUR: '€',
    GBP: '£',
    JPY: '¥',
    AED: 'AED ',
    SGD: 'S$',
    AUD: 'A$'
  };

  const FALLBACK_IMAGES = [
    'https://images.unsplash.com/photo-1488646953014-85cb44e25828?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1476514525535-07fb3b4ae5f1?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?auto=format&fit=crop&w=900&q=80',
    'https://images.unsplash.com/photo-1469854523086-cc02fe5d8800?auto=format&fit=crop&w=900&q=80'
  ];

  const BUDGET_CATEGORIES = [
    'Accommodation',
    'Food',
    'Transportation',
    'Activities',
    'Shopping',
    'Other'
  ];

  /* ------------------------------------------------------------------------
     2. Application State
     ------------------------------------------------------------------------ */
  const state = {
    db: null,
    allDestinations: [],
    filteredDestinations: [],
    currentPage: 1,
    activeRegion: 'All',
    activeCategory: 'All',
    searchQuery: '',
    selectedModalDest: null,
    activeTrip: null,
    activeItinerary: [], // Array of { id, tripId, dayNumber, date, activities: [...] }
    activeExpenses: [],  // Array of { id, tripId, category, description, amount, currency, date }
    savedTrips: []
  };

  /* ------------------------------------------------------------------------
     3. Safe DOM & Utility Helpers
     ------------------------------------------------------------------------ */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  function clearNode(node) {
    while (node.firstChild) {
      node.removeChild(node.firstChild);
    }
  }

  function showToast(message, isError = false) {
    const container = document.getElementById('toastContainer');
    if (!container) return;
    const toast = el('div', isError ? 'toast error' : 'toast', message);
    container.appendChild(toast);
    setTimeout(() => {
      toast.remove();
    }, 3600);
  }

  function formatMoney(amount, currency = 'USD') {
    const sym = CURRENCY_SYMBOLS[currency] || '$';
    const val = Number(amount) || 0;
    return `${sym}${val.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function generateId(prefix = 'id') {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function getFallbackImage(seedIndex = 0) {
    return FALLBACK_IMAGES[Math.abs(seedIndex) % FALLBACK_IMAGES.length];
  }

  function calculateDayCount(startStr, endStr) {
    const start = new Date(`${startStr}T00:00:00`);
    const end = new Date(`${endStr}T00:00:00`);
    const diffMs = end.getTime() - start.getTime();
    return Math.floor(diffMs / (1000 * 60 * 60 * 24)) + 1;
  }

  function addDaysToDate(startStr, offsetDays) {
    const d = new Date(`${startStr}T00:00:00`);
    d.setDate(d.getDate() + offsetDays);
    return d.toISOString().split('T')[0];
  }

  /* ------------------------------------------------------------------------
     4. localStorage Helpers (Preferences, Favorites, Recent Searches)
     ------------------------------------------------------------------------ */
  function readLocalArray(key) {
    try {
      const raw = localStorage.getItem(key);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function writeLocalArray(key, arr) {
    try {
      localStorage.setItem(key, JSON.stringify(arr));
    } catch {
      // Ignore quota issues in private browsing
    }
  }

  function recordRecentSearch(term) {
    const clean = term.trim();
    if (!clean) return;
    let list = readLocalArray(LS_KEYS.RECENT_SEARCHES);
    list = [clean, ...list.filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 6);
    writeLocalArray(LS_KEYS.RECENT_SEARCHES, list);
    renderRecentSearches();
  }

  function renderRecentSearches() {
    const bar = document.getElementById('recentSearchesBar');
    const listNode = document.getElementById('recentSearchesList');
    const searches = readLocalArray(LS_KEYS.RECENT_SEARCHES);
    clearNode(listNode);

    if (searches.length === 0) {
      bar.classList.add('hidden');
      return;
    }

    bar.classList.remove('hidden');
    searches.forEach((term) => {
      const btn = el('button', 'recent-chip', term);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        document.getElementById('exploreSearchInput').value = term;
        state.searchQuery = term;
        state.currentPage = 1;
        applyDestinationFilters();
        document.getElementById('explore').scrollIntoView({ behavior: 'smooth' });
      });
      listNode.appendChild(btn);
    });
  }

  function toggleFavorite(destId) {
    let favs = readLocalArray(LS_KEYS.FAVORITES);
    if (favs.includes(destId)) {
      favs = favs.filter((id) => id !== destId);
      showToast('Removed from Favorites');
    } else {
      favs = [destId, ...favs].slice(0, 20);
      showToast('Saved to Favorites');
    }
    writeLocalArray(LS_KEYS.FAVORITES, favs);
    renderPersonalShelves();
    renderDestinationsPage();
    updateModalFavoriteButton();
  }

  function recordRecentlyViewed(destId) {
    let viewed = readLocalArray(LS_KEYS.RECENT_VIEWED);
    viewed = [destId, ...viewed.filter((id) => id !== destId)].slice(0, 8);
    writeLocalArray(LS_KEYS.RECENT_VIEWED, viewed);
    renderPersonalShelves();
  }

  function renderPersonalShelves() {
    const shelf = document.getElementById('personalShelf');
    const favBox = document.getElementById('favoritesShelf');
    const favList = document.getElementById('favoritesList');
    const viewBox = document.getElementById('recentlyViewedShelf');
    const viewList = document.getElementById('recentlyViewedList');

    const favIds = readLocalArray(LS_KEYS.FAVORITES);
    const viewIds = readLocalArray(LS_KEYS.RECENT_VIEWED);

    clearNode(favList);
    clearNode(viewList);

    const favDests = favIds
      .map((id) => state.allDestinations.find((d) => d.id === id))
      .filter(Boolean);
    const viewDests = viewIds
      .map((id) => state.allDestinations.find((d) => d.id === id))
      .filter(Boolean);

    if (favDests.length === 0 && viewDests.length === 0) {
      shelf.classList.add('hidden');
      return;
    }

    shelf.classList.remove('hidden');

    if (favDests.length > 0) {
      favBox.classList.remove('hidden');
      favDests.forEach((dest) => {
        const pill = el('button', 'mini-pill', `${dest.city}, ${dest.country}`);
        pill.type = 'button';
        pill.addEventListener('click', () => openDestinationModal(dest));
        favList.appendChild(pill);
      });
    } else {
      favBox.classList.add('hidden');
    }

    if (viewDests.length > 0) {
      viewBox.classList.remove('hidden');
      viewDests.forEach((dest) => {
        const pill = el('button', 'mini-pill', `${dest.city}, ${dest.country}`);
        pill.type = 'button';
        pill.addEventListener('click', () => openDestinationModal(dest));
        viewList.appendChild(pill);
      });
    } else {
      viewBox.classList.add('hidden');
    }
  }

  /* ------------------------------------------------------------------------
     5. Database Validation Function (500 Unique Destinations Check)
     ------------------------------------------------------------------------ */
  function validateDestinationsDatabase(dataset) {
    if (!Array.isArray(dataset)) {
      return { valid: false, message: 'destinations.js did not load an array.' };
    }
    const idSet = new Set();
    const pairSet = new Set();
    let indiaCount = 0;
    let asiaOutsideIndiaCount = 0;
    let restOfWorldCount = 0;

    for (const item of dataset) {
      if (!item || !item.id || !item.city || !item.country || !item.region) {
        return { valid: false, message: `Invalid destination record detected: ${JSON.stringify(item)}` };
      }
      if (idSet.has(item.id)) {
        return { valid: false, message: `Duplicate ID found: ${item.id}` };
      }
      idSet.add(item.id);

      const pairKey = `${item.city.trim().toLowerCase()}|${item.country.trim().toLowerCase()}`;
      if (pairSet.has(pairKey)) {
        return { valid: false, message: `Duplicate city-country pair: ${item.city}, ${item.country}` };
      }
      pairSet.add(pairKey);

      if (item.region === 'India') indiaCount++;
      else if (item.region === 'Asia') asiaOutsideIndiaCount++;
      else restOfWorldCount++;
    }

    const valid =
      dataset.length === 500 &&
      indiaCount === 200 &&
      asiaOutsideIndiaCount === 200 &&
      restOfWorldCount === 100;

    return {
      valid,
      total: dataset.length,
      indiaCount,
      asiaOutsideIndiaCount,
      restOfWorldCount,
      message: valid
        ? 'Verified 500 Unique Destinations (200 India / 200 Asia / 100 Global)'
        : `Count check: Total=${dataset.length}, India=${indiaCount}, Asia=${asiaOutsideIndiaCount}, Global=${restOfWorldCount}`
    };
  }

  /* ------------------------------------------------------------------------
     6. IndexedDB Initialization & Store Operations (WanderlyDB)
     ------------------------------------------------------------------------ */
  function openDatabase() {
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) {
        reject(new Error('IndexedDB is not supported in this browser.'));
        return;
      }

      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = (event) => {
        const db = event.target.result;

        if (!db.objectStoreNames.contains('destinations')) {
          const destStore = db.createObjectStore('destinations', { keyPath: 'id' });
          destStore.createIndex('region', 'region', { unique: false });
          destStore.createIndex('country', 'country', { unique: false });
        }

        if (!db.objectStoreNames.contains('trips')) {
          db.createObjectStore('trips', { keyPath: 'id' });
        }

        if (!db.objectStoreNames.contains('itineraries')) {
          const itinStore = db.createObjectStore('itineraries', { keyPath: 'id' });
          itinStore.createIndex('tripId', 'tripId', { unique: false });
        }

        if (!db.objectStoreNames.contains('expenses')) {
          const expStore = db.createObjectStore('expenses', { keyPath: 'id' });
          expStore.createIndex('tripId', 'tripId', { unique: false });
        }
      };

      request.onsuccess = (event) => {
        resolve(event.target.result);
      };

      request.onerror = (event) => {
        reject(event.target.error || new Error('Failed to open WanderlyDB.'));
      };
    });
  }

  function dbGetAll(storeName) {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  function dbPutMany(storeName, records) {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      records.forEach((rec) => store.put(rec));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function dbPutOne(storeName, record) {
    return dbPutMany(storeName, [record]);
  }

  function dbDeleteById(storeName, id) {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      store.delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  function dbDeleteByTripId(storeName, tripId) {
    return new Promise((resolve, reject) => {
      const tx = state.db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const index = store.index('tripId');
      const req = index.openCursor(IDBKeyRange.only(tripId));
      req.onsuccess = (e) => {
        const cursor = e.target.result;
        if (cursor) {
          cursor.delete();
          cursor.continue();
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async function seedDestinationsIfNeeded() {
    const sourceData = Array.isArray(window.WANDERLY_DESTINATIONS) ? window.WANDERLY_DESTINATIONS : [];
    const validation = validateDestinationsDatabase(sourceData);
    const statusPill = document.getElementById('dbStatusPill');

    if (!state.db) {
      state.allDestinations = sourceData;
      if (statusPill) statusPill.textContent = 'Memory Fallback Active';
      return;
    }

    const existing = await dbGetAll('destinations');
    if (existing.length !== sourceData.length && sourceData.length > 0) {
      // Clear only destinations store if count changed, never touching user trips
      await new Promise((resolve, reject) => {
        const tx = state.db.transaction('destinations', 'readwrite');
        tx.objectStore('destinations').clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
      await dbPutMany('destinations', sourceData);
      state.allDestinations = sourceData;
    } else {
      state.allDestinations = existing.length > 0 ? existing : sourceData;
    }

    if (statusPill) {
      statusPill.textContent = validation.valid
        ? `IndexedDB Ready • ${state.allDestinations.length} Verified Cities`
        : `${state.allDestinations.length} Destinations Loaded`;
    }
  }

  /* ------------------------------------------------------------------------
     7. Explore Destinations: Search, Filters & Pagination
     ------------------------------------------------------------------------ */
  function populateCityDatalist() {
    const datalist = document.getElementById('cityDatalist');
    if (!datalist) return;
    clearNode(datalist);
    state.allDestinations.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d.city;
      opt.label = `${d.city}, ${d.country}`;
      datalist.appendChild(opt);
    });
  }

  function applyDestinationFilters() {
    const q = state.searchQuery.trim().toLowerCase();

    state.filteredDestinations = state.allDestinations.filter((dest) => {
      const regionMatch = state.activeRegion === 'All' || dest.region === state.activeRegion;
      const categoryMatch =
        state.activeCategory === 'All' ||
        (Array.isArray(dest.categories) && dest.categories.includes(state.activeCategory));

      const searchMatch =
        !q ||
        dest.city.toLowerCase().includes(q) ||
        dest.country.toLowerCase().includes(q) ||
        dest.region.toLowerCase().includes(q);

      return regionMatch && categoryMatch && searchMatch;
    });

    const totalPages = Math.max(1, Math.ceil(state.filteredDestinations.length / ITEMS_PER_PAGE));
    if (state.currentPage > totalPages) {
      state.currentPage = totalPages;
    }

    renderDestinationsPage();
  }

  function renderDestinationsPage() {
    const grid = document.getElementById('destinationsGrid');
    const emptyState = document.getElementById('exploreEmptyState');
    const paginationBar = document.getElementById('paginationControls');
    const resultsSummary = document.getElementById('resultsSummary');
    const pageSummary = document.getElementById('pageSummary');

    clearNode(grid);

    const total = state.filteredDestinations.length;
    const totalPages = Math.max(1, Math.ceil(total / ITEMS_PER_PAGE));
    const favIds = readLocalArray(LS_KEYS.FAVORITES);

    if (total === 0) {
      emptyState.classList.remove('hidden');
      paginationBar.classList.add('hidden');
      resultsSummary.textContent = 'Showing 0 destinations';
      pageSummary.textContent = 'Page 0 of 0';
      return;
    }

    emptyState.classList.add('hidden');
    paginationBar.classList.remove('hidden');

    const startIdx = (state.currentPage - 1) * ITEMS_PER_PAGE;
    const endIdx = Math.min(startIdx + ITEMS_PER_PAGE, total);
    const pageSlice = state.filteredDestinations.slice(startIdx, endIdx);

    resultsSummary.textContent = `Showing ${startIdx + 1}–${endIdx} of ${total} destinations`;
    pageSummary.textContent = `Page ${state.currentPage} of ${totalPages}`;

    pageSlice.forEach((dest, idx) => {
      const card = el('article', 'dest-card');

      const imgWrap = el('div', 'dest-img-wrap');
      const img = document.createElement('img');
      img.src = dest.image || getFallbackImage(startIdx + idx);
      img.alt = `${dest.city}, ${dest.country}`;
      img.loading = 'lazy';
      img.onerror = () => {
        img.onerror = null;
        img.src = getFallbackImage(startIdx + idx);
      };

      const regionTag = el('span', 'dest-region-tag', dest.region);
      const isFav = favIds.includes(dest.id);
      const favBtn = el('button', isFav ? 'card-fav-btn is-fav' : 'card-fav-btn', isFav ? '♥' : '♡');
      favBtn.type = 'button';
      favBtn.setAttribute('aria-label', `Favorite ${dest.city}`);
      favBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFavorite(dest.id);
      });

      imgWrap.appendChild(img);
      imgWrap.appendChild(regionTag);
      imgWrap.appendChild(favBtn);

      const body = el('div', 'dest-card-body');
      const cityEl = el('h3', 'dest-city', dest.city);
      const countryEl = el('div', 'dest-country', dest.country);
      const descEl = el('p', 'dest-desc', dest.description);

      const actions = el('div', 'dest-card-actions');
      const detailsBtn = el('button', 'btn btn-outline btn-sm', 'View Details');
      detailsBtn.type = 'button';
      detailsBtn.addEventListener('click', () => openDestinationModal(dest));

      const planBtn = el('button', 'btn btn-primary btn-sm', 'Plan Trip');
      planBtn.type = 'button';
      planBtn.addEventListener('click', () => prefillPlannerWithDestination(dest));

      actions.appendChild(detailsBtn);
      actions.appendChild(planBtn);

      body.appendChild(cityEl);
      body.appendChild(countryEl);
      body.appendChild(descEl);
      body.appendChild(actions);

      card.appendChild(imgWrap);
      card.appendChild(body);
      grid.appendChild(card);
    });

    renderPaginationButtons(totalPages);
  }

  function renderPaginationButtons(totalPages) {
    const prevBtn = document.getElementById('prevPageBtn');
    const nextBtn = document.getElementById('nextPageBtn');
    const pageNumbers = document.getElementById('pageNumbers');

    prevBtn.disabled = state.currentPage <= 1;
    nextBtn.disabled = state.currentPage >= totalPages;

    clearNode(pageNumbers);

    // Compact sliding window of page buttons
    const maxButtons = 7;
    let startPage = Math.max(1, state.currentPage - 3);
    let endPage = Math.min(totalPages, startPage + maxButtons - 1);
    if (endPage - startPage + 1 < maxButtons) {
      startPage = Math.max(1, endPage - maxButtons + 1);
    }

    for (let p = startPage; p <= endPage; p++) {
      const btn = el('button', p === state.currentPage ? 'page-btn active' : 'page-btn', String(p));
      btn.type = 'button';
      btn.addEventListener('click', () => {
        state.currentPage = p;
        renderDestinationsPage();
        document.getElementById('explore').scrollIntoView({ behavior: 'smooth' });
      });
      pageNumbers.appendChild(btn);
    }
  }

  /* ------------------------------------------------------------------------
     8. Destination Details Modal
     ------------------------------------------------------------------------ */
  function openDestinationModal(dest) {
    state.selectedModalDest = dest;
    recordRecentlyViewed(dest.id);

    const modal = document.getElementById('destinationModal');
    const modalImg = document.getElementById('modalImage');
    modalImg.src = dest.image || getFallbackImage(0);
    modalImg.alt = `${dest.city}, ${dest.country}`;
    modalImg.onerror = () => {
      modalImg.onerror = null;
      modalImg.src = getFallbackImage(1);
    };

    document.getElementById('modalRegionBadge').textContent = dest.region;
    document.getElementById('modalDurationBadge').textContent = dest.recommendedDuration || '3–5 Days';
    document.getElementById('modalCityTitle').textContent = `${dest.city}, ${dest.country}`;
    document.getElementById('modalDescription').textContent = dest.description;

    const attrList = document.getElementById('modalAttractionsList');
    const actList = document.getElementById('modalActivitiesList');
    const tagsWrap = document.getElementById('modalCategories');
    clearNode(attrList);
    clearNode(actList);
    clearNode(tagsWrap);

    const attractions = Array.isArray(dest.attractions) ? dest.attractions : ['Historic Old Town', 'Central Market', 'City Viewpoint'];
    attractions.forEach((attr) => {
      attrList.appendChild(el('li', '', attr));
    });

    const suggested = [
      `Guided morning walking tour around ${attractions[0] || dest.city}`,
      `Sample authentic regional dishes in ${dest.city}`,
      `Sunset photography & evening stroll near ${attractions[1] || 'the historic district'}`
    ];
    suggested.forEach((s) => actList.appendChild(el('li', '', s)));

    (dest.categories || ['Culture']).forEach((cat) => {
      tagsWrap.appendChild(el('span', 'badge-green', cat));
    });

    updateModalFavoriteButton();
    modal.classList.remove('hidden');
  }

  function updateModalFavoriteButton() {
    if (!state.selectedModalDest) return;
    const btn = document.getElementById('modalFavoriteBtn');
    const isFav = readLocalArray(LS_KEYS.FAVORITES).includes(state.selectedModalDest.id);
    btn.textContent = isFav ? '♥ Favorited' : '♡ Favorite';
  }

  function closeDestinationModal() {
    document.getElementById('destinationModal').classList.add('hidden');
  }

  function prefillPlannerWithDestination(dest) {
    closeDestinationModal();
    document.getElementById('planDestination').value = dest.city;
    document.getElementById('planCountry').value = dest.country;
    if (Array.isArray(dest.categories) && dest.categories.length > 0) {
      const styleSelect = document.getElementById('planTravelStyle');
      const match = Array.from(styleSelect.options).find((o) => o.value === dest.categories[0]);
      if (match) styleSelect.value = match.value;
    }

    try {
      localStorage.setItem(LS_KEYS.LAST_DEST, JSON.stringify({ city: dest.city, country: dest.country }));
    } catch {
      // Ignore storage error
    }

    document.getElementById('planner').scrollIntoView({ behavior: 'smooth' });
    showToast(`Destination set to ${dest.city}, ${dest.country}`);
  }

  /* ------------------------------------------------------------------------
     9. Automatic Day-by-Day Itinerary Generator & Activity Editor
     ------------------------------------------------------------------------ */
  function buildGeneratedItinerary(trip) {
    const destObj = state.allDestinations.find(
      (d) => d.city.toLowerCase() === trip.destination.toLowerCase()
    );
    const attractions =
      destObj && Array.isArray(destObj.attractions) && destObj.attractions.length > 0
        ? destObj.attractions
        : [
            `${trip.destination} Historic Quarter`,
            `${trip.destination} Central Cultural Museum`,
            `${trip.destination} Botanical Gardens & Promenade`,
            `${trip.destination} Artisan Bazaar`
          ];

    const daysCount = calculateDayCount(trip.startDate, trip.endDate);
    const baseDailyCost = trip.budget > 0 ? Math.round((trip.budget * 0.35) / Math.max(1, daysCount)) : 45;
    const days = [];

    for (let i = 0; i < daysCount; i++) {
      const dayNum = i + 1;
      const dateStr = addDaysToDate(trip.startDate, i);
      const spotA = attractions[i % attractions.length];
      const spotB = attractions[(i + 1) % attractions.length];
      const spotC = attractions[(i + 2) % attractions.length];

      const activities = [
        {
          id: generateId('act'),
          slot: 'Morning',
          time: '09:00 AM',
          name: `Explore ${spotA}`,
          description: `Begin Day ${dayNum} with a relaxed morning visit to ${spotA}, taking in local architecture and morning atmosphere.`,
          cost: Math.round(baseDailyCost * 0.35),
          category: trip.travelStyle || 'Culture'
        },
        {
          id: generateId('act'),
          slot: 'Afternoon',
          time: '01:30 PM',
          name: `Local Lunch & ${spotB}`,
          description: `Enjoy regional specialties in ${trip.destination} followed by an afternoon tour of ${spotB}.`,
          cost: Math.round(baseDailyCost * 0.4),
          category: 'Food'
        },
        {
          id: generateId('act'),
          slot: 'Evening',
          time: '06:30 PM',
          name: `Evening Walk near ${spotC}`,
          description: `Unwind with sunset views, local street snacks, and artisan browsing around ${spotC}.`,
          cost: Math.round(baseDailyCost * 0.25),
          category: 'Relaxation'
        }
      ];

      days.push({
        id: generateId('day'),
        tripId: trip.id,
        dayNumber: dayNum,
        date: dateStr,
        activities
      });
    }

    return days;
  }

  function renderActiveItinerary() {
    const emptyBox = document.getElementById('itineraryEmpty');
    const contentBox = document.getElementById('itineraryContent');

    if (!state.activeTrip) {
      emptyBox.classList.remove('hidden');
      contentBox.classList.add('hidden');
      return;
    }

    emptyBox.classList.add('hidden');
    contentBox.classList.remove('hidden');

    const trip = state.activeTrip;
    const totalDays = state.activeItinerary.length;

    document.getElementById('itinStyleBadge').textContent = `${trip.travelStyle} Trip`;
    document.getElementById('itinHeading').textContent = `${trip.destination}, ${trip.country}`;
    document.getElementById('itinMeta').textContent = `${trip.startDate} to ${trip.endDate} • ${totalDays} Day${
      totalDays === 1 ? '' : 's'
    } • ${trip.travelers} Traveler${trip.travelers === 1 ? '' : 's'} • Est. Budget: ${formatMoney(
      trip.budget,
      trip.currency
    )}`;

    document.getElementById('printBudgetText').textContent = `Total Planned Budget: ${formatMoney(
      trip.budget,
      trip.currency
    )} | Travelers: ${trip.travelers} | Style: ${trip.travelStyle}`;

    const container = document.getElementById('itineraryDaysContainer');
    clearNode(container);

    state.activeItinerary.forEach((day, dayIdx) => {
      const dayCard = el('div', 'day-card');

      const header = el('div', 'day-card-header');
      const title = el('h4', 'day-title', `Day ${day.dayNumber} — ${day.date}`);
      const addActBtn = el('button', 'btn btn-outline btn-sm no-print', '+ Add Activity');
      addActBtn.type = 'button';
      addActBtn.addEventListener('click', () => openActivityModal(dayIdx, -1));

      header.appendChild(title);
      header.appendChild(addActBtn);
      dayCard.appendChild(header);

      if (!day.activities || day.activities.length === 0) {
        dayCard.appendChild(el('p', 'muted-text', 'No activities scheduled for this day. Click "+ Add Activity" above.'));
      } else {
        day.activities.forEach((act, actIdx) => {
          const item = el('div', 'activity-item');

          const info = el('div', 'act-info');
          const topLine = el('div');
          topLine.appendChild(el('span', 'act-time-badge', act.time));
          topLine.appendChild(el('span', 'act-slot-label', act.slot));

          const nameEl = el('div', 'act-name', act.name);
          const descEl = el('div', 'act-desc', act.description);
          const metaEl = el(
            'div',
            'act-meta-line',
            `${act.category} • Est. Cost: ${formatMoney(act.cost, trip.currency)}`
          );

          info.appendChild(topLine);
          info.appendChild(nameEl);
          info.appendChild(descEl);
          info.appendChild(metaEl);

          const controls = el('div', 'act-controls no-print');

          const upBtn = el('button', 'act-btn', '↑');
          upBtn.type = 'button';
          upBtn.title = 'Move Up';
          upBtn.disabled = actIdx === 0;
          upBtn.addEventListener('click', () => reorderActivity(dayIdx, actIdx, -1));

          const downBtn = el('button', 'act-btn', '↓');
          downBtn.type = 'button';
          downBtn.title = 'Move Down';
          downBtn.disabled = actIdx === day.activities.length - 1;
          downBtn.addEventListener('click', () => reorderActivity(dayIdx, actIdx, 1));

          const editBtn = el('button', 'act-btn', 'Edit');
          editBtn.type = 'button';
          editBtn.addEventListener('click', () => openActivityModal(dayIdx, actIdx));

          const delBtn = el('button', 'act-btn del', 'Delete');
          delBtn.type = 'button';
          delBtn.addEventListener('click', () => deleteActivity(dayIdx, actIdx));

          controls.appendChild(upBtn);
          controls.appendChild(downBtn);
          controls.appendChild(editBtn);
          controls.appendChild(delBtn);

          item.appendChild(info);
          item.appendChild(controls);
          dayCard.appendChild(item);
        });
      }

      container.appendChild(dayCard);
    });
  }

  function reorderActivity(dayIdx, actIdx, direction) {
    const acts = state.activeItinerary[dayIdx].activities;
    const targetIdx = actIdx + direction;
    if (targetIdx < 0 || targetIdx >= acts.length) return;
    const temp = acts[actIdx];
    acts[actIdx] = acts[targetIdx];
    acts[targetIdx] = temp;
    renderActiveItinerary();
    autoPersistActiveTripIfSaved();
  }

  function deleteActivity(dayIdx, actIdx) {
    state.activeItinerary[dayIdx].activities.splice(actIdx, 1);
    renderActiveItinerary();
    autoPersistActiveTripIfSaved();
    showToast('Activity removed');
  }

  function openActivityModal(dayIdx, actIdx) {
    const modal = document.getElementById('activityModal');
    document.getElementById('actDayIndex').value = String(dayIdx);
    document.getElementById('actItemIndex').value = String(actIdx);

    if (actIdx >= 0) {
      const act = state.activeItinerary[dayIdx].activities[actIdx];
      document.getElementById('activityModalTitle').textContent = 'Edit Activity';
      document.getElementById('actSlot').value = act.slot || 'Morning';
      document.getElementById('actTime').value = act.time || '10:00 AM';
      document.getElementById('actName').value = act.name || '';
      document.getElementById('actDesc').value = act.description || '';
      document.getElementById('actCost').value = act.cost ?? 0;
      document.getElementById('actCategory').value = act.category || 'Culture';
    } else {
      document.getElementById('activityModalTitle').textContent = 'Add New Activity';
      document.getElementById('actSlot').value = 'Afternoon';
      document.getElementById('actTime').value = '03:00 PM';
      document.getElementById('actName').value = '';
      document.getElementById('actDesc').value = '';
      document.getElementById('actCost').value = '25';
      document.getElementById('actCategory').value = 'Culture';
    }

    modal.classList.remove('hidden');
  }

  function closeActivityModal() {
    document.getElementById('activityModal').classList.add('hidden');
  }

  /* ------------------------------------------------------------------------
     10. Saving, Loading, Duplicating & Deleting Trips in IndexedDB
     ------------------------------------------------------------------------ */
  async function saveCurrentTripToIndexedDB() {
    if (!state.activeTrip) {
      showToast('Generate a trip itinerary first before saving.', true);
      return;
    }

    try {
      const now = new Date().toISOString();
      state.activeTrip.updatedAt = now;
      if (!state.activeTrip.createdAt) state.activeTrip.createdAt = now;
      state.activeTrip.status = 'Saved';

      await dbPutOne('trips', state.activeTrip);
      await dbDeleteByTripId('itineraries', state.activeTrip.id);
      if (state.activeItinerary.length > 0) {
        await dbPutMany('itineraries', state.activeItinerary);
      }

      await dbDeleteByTripId('expenses', state.activeTrip.id);
      if (state.activeExpenses.length > 0) {
        await dbPutMany('expenses', state.activeExpenses);
      }

      await refreshSavedTripsAndStats();
      showToast(`Saved "${state.activeTrip.destination}" to IndexedDB!`);
    } catch (err) {
      showToast(`Error saving trip: ${err.message}`, true);
    }
  }

  async function autoPersistActiveTripIfSaved() {
    if (!state.activeTrip) return;
    const exists = state.savedTrips.some((t) => t.id === state.activeTrip.id);
    if (exists) {
      await saveCurrentTripToIndexedDB();
    }
  }

  async function refreshSavedTripsAndStats() {
    if (!state.db) return;
    const [trips, itineraries, expenses] = await Promise.all([
      dbGetAll('trips'),
      dbGetAll('itineraries'),
      dbGetAll('expenses')
    ]);

    state.savedTrips = trips.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    // Update Navbar Badge & Storage Stats
    document.getElementById('navTripCount').textContent = String(state.savedTrips.length);
    document.getElementById('statDestinations').textContent = String(state.allDestinations.length);
    document.getElementById('statTrips').textContent = String(trips.length);
    document.getElementById('statItineraries').textContent = String(itineraries.length);
    document.getElementById('statExpenses').textContent = String(expenses.length);

    renderSavedTripsDashboard();
    syncBudgetTripSelector();
  }

  function renderSavedTripsDashboard() {
    const grid = document.getElementById('savedTripsGrid');
    const emptyBox = document.getElementById('savedTripsEmpty');
    clearNode(grid);

    if (state.savedTrips.length === 0) {
      emptyBox.classList.remove('hidden');
      return;
    }

    emptyBox.classList.add('hidden');

    state.savedTrips.forEach((trip, idx) => {
      const destMatch = state.allDestinations.find(
        (d) => d.city.toLowerCase() === trip.destination.toLowerCase()
      );
      const imgUrl = destMatch ? destMatch.image : getFallbackImage(idx);
      const duration = calculateDayCount(trip.startDate, trip.endDate);

      const card = el('article', 'trip-card');
      const img = document.createElement('img');
      img.className = 'trip-card-img';
      img.src = imgUrl;
      img.alt = `${trip.destination}, ${trip.country}`;
      img.loading = 'lazy';
      img.onerror = () => {
        img.onerror = null;
        img.src = getFallbackImage(idx);
      };

      const body = el('div', 'trip-card-body');
      const top = el('div', 'trip-card-top');
      top.appendChild(el('span', 'badge-green', trip.status || 'Saved'));
      top.appendChild(el('span', 'badge-muted', `${duration} Days`));

      const title = el('h3', 'dest-city', `${trip.destination}, ${trip.country}`);
      const dates = el('p', 'dest-country', `${trip.startDate} → ${trip.endDate}`);
      const meta = el(
        'p',
        'dest-desc',
        `${trip.travelers} Traveler${trip.travelers === 1 ? '' : 's'} • ${trip.travelStyle} • Budget: ${formatMoney(
          trip.budget,
          trip.currency
        )}`
      );

      const actions = el('div', 'trip-card-actions');

      const openBtn = el('button', 'btn btn-primary btn-sm', 'Open / Edit');
      openBtn.type = 'button';
      openBtn.addEventListener('click', () => loadTripIntoWorkspace(trip.id, true));

      const printBtn = el('button', 'btn btn-outline btn-sm', 'Print');
      printBtn.type = 'button';
      printBtn.addEventListener('click', async () => {
        await loadTripIntoWorkspace(trip.id, false);
        window.print();
      });

      const dupBtn = el('button', 'btn btn-ghost btn-sm', 'Duplicate');
      dupBtn.type = 'button';
      dupBtn.addEventListener('click', () => duplicateSavedTrip(trip.id));

      const delBtn = el('button', 'btn btn-danger btn-sm', 'Delete');
      delBtn.type = 'button';
      delBtn.addEventListener('click', () => deleteSavedTrip(trip.id));

      actions.appendChild(openBtn);
      actions.appendChild(printBtn);
      actions.appendChild(dupBtn);
      actions.appendChild(delBtn);

      body.appendChild(top);
      body.appendChild(title);
      body.appendChild(dates);
      body.appendChild(meta);
      body.appendChild(actions);

      card.appendChild(img);
      card.appendChild(body);
      grid.appendChild(card);
    });
  }

  async function loadTripIntoWorkspace(tripId, scrollToPlanner = true) {
    const trip = state.savedTrips.find((t) => t.id === tripId);
    if (!trip) return;

    const allItins = await dbGetAll('itineraries');
    const allExps = await dbGetAll('expenses');

    state.activeTrip = { ...trip };
    state.activeItinerary = allItins
      .filter((i) => i.tripId === tripId)
      .sort((a, b) => a.dayNumber - b.dayNumber);
    state.activeExpenses = allExps.filter((e) => e.tripId === tripId);

    // Populate Form Fields
    document.getElementById('editingTripId').value = trip.id;
    document.getElementById('planDestination').value = trip.destination;
    document.getElementById('planCountry').value = trip.country;
    document.getElementById('planStartDate').value = trip.startDate;
    document.getElementById('planEndDate').value = trip.endDate;
    document.getElementById('planTravelers').value = String(trip.travelers);
    document.getElementById('planBudget').value = String(trip.budget);
    document.getElementById('planCurrency').value = trip.currency;
    document.getElementById('planTravelStyle').value = trip.travelStyle;

    // Sync Budget UI
    document.getElementById('budgetTargetInput').value = String(trip.budget);
    document.getElementById('budgetCurrencySelect').value = trip.currency;

    renderActiveItinerary();
    renderBudgetCalculator();

    if (scrollToPlanner) {
      document.getElementById('planner').scrollIntoView({ behavior: 'smooth' });
      showToast(`Loaded "${trip.destination}" into planner`);
    }
  }

  async function duplicateSavedTrip(tripId) {
    const origTrip = state.savedTrips.find((t) => t.id === tripId);
    if (!origTrip) return;

    const newTripId = generateId('trip');
    const now = new Date().toISOString();
    const clonedTrip = {
      ...origTrip,
      id: newTripId,
      destination: `${origTrip.destination} (Copy)`,
      createdAt: now,
      updatedAt: now
    };

    const allItins = await dbGetAll('itineraries');
    const clonedItins = allItins
      .filter((i) => i.tripId === tripId)
      .map((day) => ({
        ...day,
        id: generateId('day'),
        tripId: newTripId
      }));

    const allExps = await dbGetAll('expenses');
    const clonedExps = allExps
      .filter((e) => e.tripId === tripId)
      .map((exp) => ({
        ...exp,
        id: generateId('exp'),
        tripId: newTripId
      }));

    await dbPutOne('trips', clonedTrip);
    if (clonedItins.length > 0) await dbPutMany('itineraries', clonedItins);
    if (clonedExps.length > 0) await dbPutMany('expenses', clonedExps);

    await refreshSavedTripsAndStats();
    showToast(`Duplicated "${origTrip.destination}"`);
  }

  async function deleteSavedTrip(tripId) {
    const trip = state.savedTrips.find((t) => t.id === tripId);
    if (!trip) return;

    await dbDeleteById('trips', tripId);
    await dbDeleteByTripId('itineraries', tripId);
    await dbDeleteByTripId('expenses', tripId);

    if (state.activeTrip && state.activeTrip.id === tripId) {
      state.activeTrip = null;
      state.activeItinerary = [];
      state.activeExpenses = [];
      renderActiveItinerary();
      renderBudgetCalculator();
    }

    await refreshSavedTripsAndStats();
    showToast(`Deleted "${trip.destination}"`);
  }

  /* ------------------------------------------------------------------------
     11. Travel Budget Calculator & Expense Tracker
     ------------------------------------------------------------------------ */
  function syncBudgetTripSelector() {
    const select = document.getElementById('budgetTripSelect');
    clearNode(select);

    const currentOpt = el(
      'option',
      '',
      state.activeTrip
        ? `Active: ${state.activeTrip.destination} (${state.activeTrip.startDate})`
        : 'Current Workspace Trip'
    );
    currentOpt.value = 'current';
    select.appendChild(currentOpt);

    state.savedTrips.forEach((trip) => {
      const opt = el('option', '', `Saved: ${trip.destination}, ${trip.country} (${trip.startDate})`);
      opt.value = trip.id;
      select.appendChild(opt);
    });
  }

  function renderBudgetCalculator() {
    const targetInput = document.getElementById('budgetTargetInput');
    const currencySelect = document.getElementById('budgetCurrencySelect');

    const estimated = Number(targetInput.value) || 0;
    const currency = currencySelect.value || 'USD';

    const totalSpent = state.activeExpenses.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const remaining = estimated - totalSpent;
    const pct = estimated > 0 ? Math.min(100, Math.round((totalSpent / estimated) * 100)) : totalSpent > 0 ? 100 : 0;

    document.getElementById('metricEstimated').textContent = formatMoney(estimated, currency);
    document.getElementById('metricSpent').textContent = formatMoney(totalSpent, currency);

    const remEl = document.getElementById('metricRemaining');
    remEl.textContent = formatMoney(remaining, currency);
    remEl.className = remaining < 0 ? 'metric-value text-danger' : 'metric-value text-green';

    document.getElementById('budgetPercentText').textContent = `${pct}%`;
    const bar = document.getElementById('budgetProgressBar');
    bar.style.width = `${pct}%`;

    const warningBanner = document.getElementById('budgetWarningBanner');
    if (totalSpent > estimated && estimated >= 0) {
      bar.classList.add('over-budget');
      warningBanner.classList.remove('hidden');
    } else {
      bar.classList.remove('over-budget');
      warningBanner.classList.add('hidden');
    }

    // Category Breakdown
    const catWrap = document.getElementById('categoryBreakdownList');
    clearNode(catWrap);
    BUDGET_CATEGORIES.forEach((cat) => {
      const catTotal = state.activeExpenses
        .filter((e) => e.category === cat)
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);

      const row = el('div', 'cat-row');
      row.appendChild(el('span', '', cat));
      row.appendChild(el('strong', '', formatMoney(catTotal, currency)));
      catWrap.appendChild(row);
    });

    // Recorded Expenses List
    const listWrap = document.getElementById('expensesListContainer');
    clearNode(listWrap);

    if (state.activeExpenses.length === 0) {
      listWrap.appendChild(el('p', 'muted-text', 'No expenses logged for this trip yet.'));
      return;
    }

    state.activeExpenses.forEach((exp, idx) => {
      const row = el('div', 'expense-row');
      const left = el('div');
      left.appendChild(el('strong', '', `${exp.category}: `));
      left.appendChild(document.createTextNode(`${exp.description} (${exp.date})`));

      const right = el('div');
      right.style.display = 'flex';
      right.style.alignItems = 'center';
      right.style.gap = '0.6rem';
      right.appendChild(el('strong', '', formatMoney(exp.amount, currency)));

      const delBtn = el('button', 'act-btn del', '✕');
      delBtn.type = 'button';
      delBtn.setAttribute('aria-label', 'Delete expense');
      delBtn.addEventListener('click', () => {
        state.activeExpenses.splice(idx, 1);
        renderBudgetCalculator();
        autoPersistActiveTripIfSaved();
      });

      right.appendChild(delBtn);
      row.appendChild(left);
      row.appendChild(right);
      listWrap.appendChild(row);
    });
  }

  /* ------------------------------------------------------------------------
     12. Backup & Restore (JSON Export / Import / Clear Data)
     ------------------------------------------------------------------------ */
  async function exportBackupJSON() {
    try {
      const [trips, itineraries, expenses] = await Promise.all([
        dbGetAll('trips'),
        dbGetAll('itineraries'),
        dbGetAll('expenses')
      ]);

      const payload = {
        app: 'WANDERLY',
        version: 1,
        exportedAt: new Date().toISOString(),
        trips,
        itineraries,
        expenses
      };

      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `wanderly-backup-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      showToast('Backup JSON downloaded!');
    } catch (err) {
      showToast(`Export failed: ${err.message}`, true);
    }
  }

  async function importBackupJSON(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!data || data.app !== 'WANDERLY' || !Array.isArray(data.trips)) {
        throw new Error('Invalid Wanderly backup JSON structure.');
      }

      const existingTrips = await dbGetAll('trips');
      const existingIds = new Set(existingTrips.map((t) => t.id));

      let importedCount = 0;
      const tripsToSave = [];
      const idRemap = new Map();

      for (const t of data.trips) {
        if (!t.id || !t.destination || !t.startDate || !t.endDate) continue;
        let finalId = t.id;
        if (existingIds.has(finalId)) {
          finalId = generateId('trip');
          idRemap.set(t.id, finalId);
        }
        existingIds.add(finalId);
        tripsToSave.push({ ...t, id: finalId });
        importedCount++;
      }

      const itinsToSave = Array.isArray(data.itineraries)
        ? data.itineraries.map((day) => ({
            ...day,
            id: generateId('day'),
            tripId: idRemap.get(day.tripId) || day.tripId
          }))
        : [];

      const expsToSave = Array.isArray(data.expenses)
        ? data.expenses.map((exp) => ({
            ...exp,
            id: generateId('exp'),
            tripId: idRemap.get(exp.tripId) || exp.tripId
          }))
        : [];

      if (tripsToSave.length > 0) await dbPutMany('trips', tripsToSave);
      if (itinsToSave.length > 0) await dbPutMany('itineraries', itinsToSave);
      if (expsToSave.length > 0) await dbPutMany('expenses', expsToSave);

      await refreshSavedTripsAndStats();
      showToast(`Restored ${importedCount} trip(s) from backup!`);
    } catch (err) {
      showToast(`Import error: ${err.message}`, true);
    }
  }

  async function clearAllUserSavedData() {
    const confirmed = window.confirm(
      'Are you sure you want to permanently delete all saved trips, itineraries, and expenses from IndexedDB? (The 500 destinations catalog will remain intact.)'
    );
    if (!confirmed) return;

    try {
      const tx = state.db.transaction(['trips', 'itineraries', 'expenses'], 'readwrite');
      tx.objectStore('trips').clear();
      tx.objectStore('itineraries').clear();
      tx.objectStore('expenses').clear();

      await new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });

      state.activeTrip = null;
      state.activeItinerary = [];
      state.activeExpenses = [];
      renderActiveItinerary();
      renderBudgetCalculator();
      await refreshSavedTripsAndStats();
      showToast('All saved trip data cleared.');
    } catch (err) {
      showToast(`Failed to clear data: ${err.message}`, true);
    }
  }

  /* ------------------------------------------------------------------------
     13. Event Wiring & Initialization
     ------------------------------------------------------------------------ */
  function bindEvents() {
    // Mobile Hamburger Toggle
    const hamburger = document.getElementById('hamburgerBtn');
    const navLinks = document.getElementById('navLinks');
    hamburger.addEventListener('click', () => {
      const isOpen = navLinks.classList.toggle('open');
      hamburger.setAttribute('aria-expanded', String(isOpen));
    });

    navLinks.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', () => navLinks.classList.remove('open'));
    });

    // Navbar Search Icon
    document.getElementById('navSearchBtn').addEventListener('click', () => {
      const input = document.getElementById('exploreSearchInput');
      document.getElementById('explore').scrollIntoView({ behavior: 'smooth' });
      setTimeout(() => input.focus(), 350);
    });

    // Hero Search
    const heroSearchInput = document.getElementById('heroSearchInput');
    const triggerHeroSearch = () => {
      const val = heroSearchInput.value.trim();
      document.getElementById('exploreSearchInput').value = val;
      state.searchQuery = val;
      state.currentPage = 1;
      if (val) recordRecentSearch(val);
      applyDestinationFilters();
      document.getElementById('explore').scrollIntoView({ behavior: 'smooth' });
    };

    document.getElementById('heroSearchBtn').addEventListener('click', triggerHeroSearch);
    heroSearchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        triggerHeroSearch();
      }
    });

    // Explore Search Input
    const exploreSearchInput = document.getElementById('exploreSearchInput');
    exploreSearchInput.addEventListener('input', (e) => {
      state.searchQuery = e.target.value;
      state.currentPage = 1;
      applyDestinationFilters();
    });
    exploreSearchInput.addEventListener('change', (e) => {
      if (e.target.value.trim()) recordRecentSearch(e.target.value);
    });

    // Region Filter Chips
    document.getElementById('regionFilters').addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-chip');
      if (!btn) return;
      document.querySelectorAll('#regionFilters .filter-chip').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      state.activeRegion = btn.dataset.region;
      state.currentPage = 1;
      applyDestinationFilters();
    });

    // Category Filter Chips
    document.getElementById('categoryFilters').addEventListener('click', (e) => {
      const btn = e.target.closest('.filter-chip');
      if (!btn) return;
      document.querySelectorAll('#categoryFilters .filter-chip').forEach((c) => c.classList.remove('active'));
      btn.classList.add('active');
      state.activeCategory = btn.dataset.category;
      state.currentPage = 1;
      applyDestinationFilters();
    });

    // Reset Filters Buttons
    const resetAllFilters = () => {
      state.searchQuery = '';
      state.activeRegion = 'All';
      state.activeCategory = 'All';
      state.currentPage = 1;
      exploreSearchInput.value = '';
      document.querySelectorAll('#regionFilters .filter-chip').forEach((c) => {
        c.classList.toggle('active', c.dataset.region === 'All');
      });
      document.querySelectorAll('#categoryFilters .filter-chip').forEach((c) => {
        c.classList.toggle('active', c.dataset.category === 'All');
      });
      applyDestinationFilters();
    };
    document.getElementById('resetFiltersBtn').addEventListener('click', resetAllFilters);
    document.getElementById('emptyResetBtn').addEventListener('click', resetAllFilters);

    // Pagination Prev / Next
    document.getElementById('prevPageBtn').addEventListener('click', () => {
      if (state.currentPage > 1) {
        state.currentPage--;
        renderDestinationsPage();
        document.getElementById('explore').scrollIntoView({ behavior: 'smooth' });
      }
    });

    document.getElementById('nextPageBtn').addEventListener('click', () => {
      const totalPages = Math.ceil(state.filteredDestinations.length / ITEMS_PER_PAGE);
      if (state.currentPage < totalPages) {
        state.currentPage++;
        renderDestinationsPage();
        document.getElementById('explore').scrollIntoView({ behavior: 'smooth' });
      }
    });

    // Clear Favorites
    document.getElementById('clearFavoritesBtn').addEventListener('click', () => {
      writeLocalArray(LS_KEYS.FAVORITES, []);
      renderPersonalShelves();
      renderDestinationsPage();
      showToast('Favorites cleared');
    });

    // Inspiration Cards Preset Filter
    document.querySelectorAll('.inspiration-card').forEach((card) => {
      card.addEventListener('click', () => {
        const reg = card.dataset.presetRegion || 'All';
        const cat = card.dataset.presetCat || 'All';
        state.activeRegion = reg;
        state.activeCategory = cat;
        state.searchQuery = '';
        state.currentPage = 1;
        exploreSearchInput.value = '';

        document.querySelectorAll('#regionFilters .filter-chip').forEach((c) => {
          c.classList.toggle('active', c.dataset.region === reg);
        });
        document.querySelectorAll('#categoryFilters .filter-chip').forEach((c) => {
          c.classList.toggle('active', c.dataset.category === cat);
        });

        applyDestinationFilters();
        document.getElementById('explore').scrollIntoView({ behavior: 'smooth' });
      });
    });

    // Destination Modal Controls
    document.getElementById('closeModalBtn').addEventListener('click', closeDestinationModal);
    document.getElementById('modalCloseFooterBtn').addEventListener('click', closeDestinationModal);
    document.getElementById('destinationModal').addEventListener('click', (e) => {
      if (e.target.id === 'destinationModal') closeDestinationModal();
    });
    document.getElementById('modalFavoriteBtn').addEventListener('click', () => {
      if (state.selectedModalDest) toggleFavorite(state.selectedModalDest.id);
    });
    document.getElementById('modalPlanTripBtn').addEventListener('click', () => {
      if (state.selectedModalDest) prefillPlannerWithDestination(state.selectedModalDest);
    });

    // Auto-fill Country when typing a matching city in Planner
    document.getElementById('planDestination').addEventListener('change', (e) => {
      const val = e.target.value.trim().toLowerCase();
      const found = state.allDestinations.find((d) => d.city.toLowerCase() === val);
      if (found && !document.getElementById('planCountry').value.trim()) {
        document.getElementById('planCountry').value = found.country;
      }
    });

    // Trip Planner Form Submission
    document.getElementById('tripPlannerForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const errorBox = document.getElementById('plannerFormError');
      errorBox.classList.add('hidden');

      const destination = document.getElementById('planDestination').value.trim();
      const country = document.getElementById('planCountry').value.trim();
      const startDate = document.getElementById('planStartDate').value;
      const endDate = document.getElementById('planEndDate').value;
      const travelers = parseInt(document.getElementById('planTravelers').value, 10);
      const budget = parseFloat(document.getElementById('planBudget').value);
      const currency = document.getElementById('planCurrency').value;
      const travelStyle = document.getElementById('planTravelStyle').value;

      if (!destination) {
        errorBox.textContent = 'Please enter a destination city.';
        errorBox.classList.remove('hidden');
        return;
      }
      if (!country) {
        errorBox.textContent = 'Please enter the destination country.';
        errorBox.classList.remove('hidden');
        return;
      }
      if (!startDate || !endDate) {
        errorBox.textContent = 'Both starting and ending dates are required.';
        errorBox.classList.remove('hidden');
        return;
      }
      if (new Date(endDate) < new Date(startDate)) {
        errorBox.textContent = 'Ending date cannot be before the starting date.';
        errorBox.classList.remove('hidden');
        return;
      }
      if (isNaN(travelers) || travelers < 1) {
        errorBox.textContent = 'Number of travelers must be at least 1.';
        errorBox.classList.remove('hidden');
        return;
      }
      if (isNaN(budget) || budget < 0) {
        errorBox.textContent = 'Total budget cannot be negative.';
        errorBox.classList.remove('hidden');
        return;
      }

      const existingId = document.getElementById('editingTripId').value;
      const tripId = existingId || generateId('trip');

      state.activeTrip = {
        id: tripId,
        destination,
        country,
        startDate,
        endDate,
        travelers,
        budget,
        currency,
        travelStyle,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        status: 'Draft'
      };

      state.activeItinerary = buildGeneratedItinerary(state.activeTrip);

      // Sync Budget Calculator with new trip
      document.getElementById('budgetTargetInput').value = String(budget);
      document.getElementById('budgetCurrencySelect').value = currency;
      document.getElementById('expenseDate').value = startDate;

      renderActiveItinerary();
      renderBudgetCalculator();
      showToast(`Generated ${state.activeItinerary.length}-day itinerary for ${destination}!`);
    });

    // Reset Planner Form
    document.getElementById('resetPlannerBtn').addEventListener('click', () => {
      document.getElementById('tripPlannerForm').reset();
      document.getElementById('editingTripId').value = '';
      document.getElementById('plannerFormError').classList.add('hidden');
    });

    // Save & Print Buttons
    document.getElementById('saveTripBtn').addEventListener('click', saveCurrentTripToIndexedDB);
    document.getElementById('printItineraryBtn').addEventListener('click', () => window.print());

    // Activity Edit Modal Submission
    document.getElementById('activityEditForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const dayIdx = parseInt(document.getElementById('actDayIndex').value, 10);
      const actIdx = parseInt(document.getElementById('actItemIndex').value, 10);

      const updatedAct = {
        id: actIdx >= 0 ? state.activeItinerary[dayIdx].activities[actIdx].id : generateId('act'),
        slot: document.getElementById('actSlot').value,
        time: document.getElementById('actTime').value.trim(),
        name: document.getElementById('actName').value.trim(),
        description: document.getElementById('actDesc').value.trim(),
        cost: Math.max(0, parseFloat(document.getElementById('actCost').value) || 0),
        category: document.getElementById('actCategory').value
      };

      if (actIdx >= 0) {
        state.activeItinerary[dayIdx].activities[actIdx] = updatedAct;
      } else {
        state.activeItinerary[dayIdx].activities.push(updatedAct);
      }

      closeActivityModal();
      renderActiveItinerary();
      autoPersistActiveTripIfSaved();
      showToast('Itinerary updated');
    });

    document.getElementById('closeActivityModalBtn').addEventListener('click', closeActivityModal);
    document.getElementById('cancelActivityModalBtn').addEventListener('click', closeActivityModal);

    // Budget Calculator Events
    document.getElementById('budgetTargetInput').addEventListener('input', () => {
      if (state.activeTrip) {
        state.activeTrip.budget = Math.max(0, parseFloat(document.getElementById('budgetTargetInput').value) || 0);
      }
      renderBudgetCalculator();
    });

    document.getElementById('budgetCurrencySelect').addEventListener('change', () => {
      if (state.activeTrip) {
        state.activeTrip.currency = document.getElementById('budgetCurrencySelect').value;
      }
      renderBudgetCalculator();
    });

    document.getElementById('budgetTripSelect').addEventListener('change', async (e) => {
      const val = e.target.value;
      if (val !== 'current') {
        await loadTripIntoWorkspace(val, false);
      }
    });

    document.getElementById('addExpenseForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const category = document.getElementById('expenseCategory').value;
      const amount = parseFloat(document.getElementById('expenseAmount').value);
      const description = document.getElementById('expenseDesc').value.trim();
      const date = document.getElementById('expenseDate').value || new Date().toISOString().split('T')[0];

      if (isNaN(amount) || amount <= 0 || !description) {
        showToast('Enter a valid expense description and positive amount.', true);
        return;
      }

      const expenseObj = {
        id: generateId('exp'),
        tripId: state.activeTrip ? state.activeTrip.id : 'unassigned',
        category,
        description,
        amount,
        currency: document.getElementById('budgetCurrencySelect').value,
        date
      };

      state.activeExpenses.push(expenseObj);
      document.getElementById('expenseAmount').value = '';
      document.getElementById('expenseDesc').value = '';

      renderBudgetCalculator();
      autoPersistActiveTripIfSaved();
      showToast('Expense added');
    });

    // Storage Backup & Restore
    document.getElementById('exportBackupBtn').addEventListener('click', exportBackupJSON);
    document.getElementById('importBackupInput').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (file) {
        importBackupJSON(file);
        e.target.value = '';
      }
    });
    document.getElementById('clearDataBtn').addEventListener('click', clearAllUserSavedData);

    // Contact Form
    document.getElementById('contactForm').addEventListener('submit', (e) => {
      e.preventDefault();
      e.target.reset();
      showToast('Thank you! Your feedback has been received.');
    });
  }

  /* ------------------------------------------------------------------------
     14. Bootstrap Application on DOMContentLoaded
     ------------------------------------------------------------------------ */
  async function init() {
    bindEvents();

    // Set sensible default dates in Planner (tomorrow + 4 days)
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    const fourDaysLater = new Date();
    fourDaysLater.setDate(fourDaysLater.getDate() + 4);
    const startStr = tomorrow.toISOString().split('T')[0];
    const endStr = fourDaysLater.toISOString().split('T')[0];

    document.getElementById('planStartDate').value = startStr;
    document.getElementById('planEndDate').value = endStr;
    document.getElementById('expenseDate').value = startStr;

    try {
      state.db = await openDatabase();
      document.getElementById('statDbHealth').textContent = 'Connected';
    } catch (err) {
      document.getElementById('statDbHealth').textContent = 'Unavailable';
      showToast(`IndexedDB notice: ${err.message}`, true);
    }

    await seedDestinationsIfNeeded();

    document.getElementById('exploreLoader').classList.add('hidden');
    document.getElementById('heroTotalCount').textContent = String(state.allDestinations.length);
    document.getElementById('dbTotalBadge').textContent = String(state.allDestinations.length);

    populateCityDatalist();
    renderRecentSearches();
    renderPersonalShelves();
    applyDestinationFilters();
    await refreshSavedTripsAndStats();
    renderBudgetCalculator();
  }

  document.addEventListener('DOMContentLoaded', init);
})();