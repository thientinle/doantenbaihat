/**
 * nhac.js — Quản lý nhạc đa nguồn + Tự lưu localStorage (giữ key v3)
 *           + Lọc nghiêm ngặt theo Độ khó / Thời đại / Thể loại / Quốc gia
 *           + Easy Search + Bảng menu Xếp độ khó
 */
(function (global) {
    "use strict";

    const STORAGE_KEY_CUSTOM = "songspot_custom_songs_v3";
    const STORAGE_KEY_DELETED = "songspot_deleted_keys_v3";
    const STORAGE_KEY_EDITS = "songspot_edited_songs_v3";
    const STORAGE_KEY_SEED_CACHE = "songspot_seed_cache_v3";
    const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

    const DIFF_OPTIONS = [
        { id: "Easy", label: "Newbie" },
        { id: "Medium", label: "Bình Thường" },
        { id: "Hard", label: "Oldbie" },
        { id: "Expert", label: "Khá Niche" },
        { id: "Impossible", label: "E Là Không thể" },
        { id: "Unassigned", label: "Chưa xếp" }
    ];
    const DIFF_LABEL_MAP = DIFF_OPTIONS.reduce((a, d) => { a[d.id] = d.label; return a; }, {});
    const VALID_DIFFS = new Set(DIFF_OPTIONS.map((d) => d.id));
    const GENRE_LABELS = { pop: "Pop", ballad: "Ballad", rap: "Rap", indie: "Indie", rnb: "R&B" };
    const ERA_LABELS = { "2020s": "2020s", "2010s": "2010s", "2000s": "2000s", classic: "Cổ điển (<2000)" };
    const COUNTRY_LABELS = { VN: "Việt Nam (VN)", US: "US", GB: "UK (GB)", KR: "Hàn Quốc (KR)", JP: "Nhật Bản (JP)", SE: "Thụy Điển (SE)", AU: "Úc (AU)", FR: "Pháp (FR)", CA: "Canada (CA)" };
    const ISO3_TO_ISO2 = { VNM: "VN", USA: "US", GBR: "GB", KOR: "KR", SWE: "SE", AUS: "AU", JPN: "JP", CAN: "CA", FRA: "FR" };

    const VI_CHAR_RE = /[ăâđêôơưảãạằẳẵặắấầẩẫậẻẽẹếềểễệỉĩịỏõọốồổỗộớờởỡợủũụứừửữựỷỹỵ]/i;
    const KR_CHAR_RE = /[\uAC00-\uD7AF\u1100-\u11FF]/;
    const JP_CHAR_RE = /[\u3040-\u30FF]/;

    const VN_ARTISTS = [
        "son tung", "sơn tùng", "m-tp", "mtp", "hoang dung", "bich phuong", "ha anh tuan", "my tam",
        "den vau", "binz", "ngot", "tlinh", "mck", "low g", "hieuthuhai", "soobin", "amee", "erik",
        "duc phuc", "jack", "j97", "bray", "b ray", "karik", "phan manh quynh", "noo phuoc thinh",
        "dong nhi", "mono", "wren evans", "grey d", "truc nhan", "hoang thuy linh", "phuong ly",
        "justatee", "rhymastic", "andree", "wxrdie", "rhyder", "quang hung", "duong domic", "obito",
        "chillies", "da lab", "vu.", "buitruonglinh", "vstra", "marzuz", "min", "hoa minzy",
        "bui anh tuan", "huong tram", "bao anh", "le cat trong ly", "ca hoi hoang", "the flob",
        "touliver", "2pillz", "dangrangto", "hurrykng", "negav", "tran duy khang", "thinh suy"
    ];
    const KR_ARTISTS = [
        "bts", "blackpink", "newjeans", "twice", "aespa", "ive", "stray kids", "seventeen", "exo",
        "bigbang", "red velvet", "itzy", "le sserafim", "jungkook", "jennie", "lisa", "rose",
        "g-dragon", "nct", "enhypen", "illit", "babymonster", "psy", "taeyang", "zico", "jay park", "bibi"
    ];

    function stripAccents(str) {
        return String(str || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D");
    }
    function normalizeText(str) {
        return stripAccents(str).toLowerCase()
            .replace(/\((feat\.|ft\.|with|prod\.)[^)]*\)/gi, "")
            .replace(/\[(official|audio|mv|lyric|lyrics)[^\]]*\]/gi, "")
            .replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
    }
    function normalizeDifficulty(val, fallback = "Unassigned") {
        if (val === undefined || val === null || val === "") return fallback;
        const s = String(val).trim().toLowerCase();
        const map = { easy: "Easy", newbie: "Easy", medium: "Medium", normal: "Medium", hard: "Hard", oldbie: "Hard", expert: "Expert", niche: "Expert", impossible: "Impossible", unassigned: "Unassigned", none: "Unassigned", "chua xep": "Unassigned" };
        return map[s] || (VALID_DIFFS.has(val) ? val : fallback);
    }
    function mapGenre(rawGenre, titleArtist = "") {
        const g = String(rawGenre || "").toLowerCase();
        const text = normalizeText(titleArtist);
        if (g.includes("r&b") || g.includes("soul")) return "rnb";
        if (g.includes("hip-hop") || g.includes("rap") || g.includes("trap") || g.includes("drill")) return "rap";
        if (g.includes("indie") || g.includes("alternative") || g.includes("rock") || g.includes("electronic") || g.includes("lo-fi")) return "indie";
        if (g.includes("ballad") || g.includes("singer/songwriter") || g.includes("easy listening") || g.includes("acoustic")) return "ballad";
        if (/\b(eminem|kendrick|2pac|tupac|den vau|binz|mck|low g|b ray|bray|karik|andree|wxrdie|obito|dangrangto|rap)\b/.test(text)) return "rap";
        if (/\b(ngot|ca hoi hoang|chillies|tame impala|arctic monkeys|daft punk|polyphia|the flob|thinh suy)\b/.test(text)) return "indie";
        if (/\b(tlinh|sza|frank ocean|bruno mars|usher|whitney houston|vstra|marzuz|r&b)\b/.test(text)) return "rnb";
        if (/\b(adele|celine dion|lewis capaldi|ha anh tuan|hoang dung|my tam|bui anh tuan|huong tram|ballad)\b/.test(text)) return "ballad";
        return "pop";
    }
    function mapEraFromYear(year) {
        const y = Number(year);
        if (!y || Number.isNaN(y) || y < 1900) return "2010s";
        if (y < 2000) return "classic";
        if (y < 2010) return "2000s";
        if (y < 2020) return "2010s";
        return "2020s";
    }
    function normalizeCountry(code) {
        if (!code) return "US";
        const upper = String(code).trim().toUpperCase();
        return ISO3_TO_ISO2[upper] || upper.slice(0, 2);
    }
    function detectCountry(title, artist, fallbackCountry = "US") {
        const combinedRaw = `${title || ""} ${artist || ""}`;
        if (VI_CHAR_RE.test(combinedRaw)) return "VN";
        if (KR_CHAR_RE.test(combinedRaw)) return "KR";
        if (JP_CHAR_RE.test(combinedRaw)) return "JP";
        const norm = normalizeText(combinedRaw);
        if (VN_ARTISTS.some((n) => norm.includes(normalizeText(n)))) return "VN";
        if (KR_ARTISTS.some((n) => norm.includes(normalizeText(n)))) return "KR";
        return normalizeCountry(fallbackCountry || "US");
    }
    function autoClassifySong(raw, fallbackCountry = "US") {
        const title = String(raw.title || raw.trackName || "").trim();
        const artist = String(raw.artist || raw.artistName || "").trim();
        const releaseYear = raw.releaseYear ? Number(raw.releaseYear) : raw.releaseDate ? new Date(raw.releaseDate).getFullYear() : null;
        const rawGenre = raw.rawGenre || raw.primaryGenreName || raw.genre || "";
        const genre = ["pop", "ballad", "rap", "indie", "rnb"].includes(String(raw.genre || "").toLowerCase()) ? String(raw.genre).toLowerCase() : mapGenre(rawGenre, `${title} ${artist}`);
        const country = detectCountry(title, artist, raw.country || fallbackCountry);
        const era = raw.era || mapEraFromYear(releaseYear);
        return { genre, country, era, releaseYear: releaseYear && !Number.isNaN(releaseYear) ? releaseYear : null };
    }
    function upgradeArtwork(url) { return url ? String(url).replace(/\/\d+x\d+bb\./, "/300x300bb.") : ""; }
    function extractYoutubeId(input) {
        if (!input) return "";
        const s = String(input).trim();
        if (/^[a-zA-Z0-9_-]{11}$/.test(s)) return s;
        const m = s.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        return m ? m[1] : "";
    }
    function isValidAudioSrc(url) {
        if (typeof url !== "string" || !url.trim()) return false;
        const u = url.trim();
        if (u.startsWith("blob:") || u.startsWith("./") || u.startsWith("../") || u.startsWith("/")) return true;
        try { const p = new URL(u); return p.protocol === "https:" || p.protocol === "http:"; } catch { return false; }
    }
    function isPreviewLinkExpired(url) {
        if (!url) return false;
        const s = String(url);
        if (s.startsWith("blob:") || s.startsWith("./") || s.startsWith("../")) return false;
        const m = s.match(/[?&~]exp=(\d{9,12})/);
        return m ? Date.now() >= Number(m[1]) * 1000 - 60000 : false;
    }
    function makeSeedKey(entry) {
        if (entry.id) return "id:" + entry.id;
        if (entry.youtubeId || entry.youtubeUrl) return "yt:" + extractYoutubeId(entry.youtubeId || entry.youtubeUrl);
        if (entry.itunesId) return "itunes:" + entry.itunesId;
        return "term:" + normalizeText(entry.term || entry.title) + ":" + normalizeCountry(entry.country || "US");
    }
    function readStorage(key, fallback) {
        try { const raw = global.localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; }
    }
    function writeStorage(key, value) {
        try { global.localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { console.warn("Không thể lưu localStorage:", e); return false; }
    }
    function getCatalogSongs() {
        if (Array.isArray(global.SONGS)) return global.SONGS;
        if (typeof SONGS !== "undefined" && Array.isArray(SONGS)) return SONGS;
        return [];
    }
    function firstNonEmpty(promises) {
        return new Promise((resolve, reject) => {
            let pending = promises.length, done = false;
            const errs = [];
            if (pending === 0) return resolve([]);
            promises.forEach((p) => {
                Promise.resolve(p).then(
                    (res) => { if (!done && Array.isArray(res) && res.length > 0) { done = true; resolve(res); return; } if (--pending === 0 && !done) errs.length === promises.length ? reject(new Error(errs[0])) : resolve([]); },
                    (err) => { errs.push((err && err.message) || "Fetch failed"); if (--pending === 0 && !done) errs.length > 0 ? reject(new Error(errs[0])) : resolve([]); }
                );
            });
        });
    }

    // 1. MUSIC MANAGER
    class MusicManager {
        constructor(seedList) {
            this.sourceList = Array.isArray(seedList) ? seedList : [];
            this.songs = []; this.seeds = []; this.hydratedSeedKeys = new Set();
            this.refreshInFlight = new Map(); this.changeListeners = new Set();
            this.lastError = ""; this.initialized = false; this.warmingUp = false;
        }
        onChange(cb) { if (typeof cb === "function") this.changeListeners.add(cb); return () => this.changeListeners.delete(cb); }
        _notifyChange(reason = "updated") {
            this.changeListeners.forEach((cb) => { try { cb({ reason, songs: this.getAllSongs(), seeds: this.getUnresolvedSeeds() }); } catch (e) { console.error(e); } });
        }
        init() {
            if (this.initialized) return this.songs;
            this.initialized = true;
            const fromGlobal = getCatalogSongs();
            if (fromGlobal.length > 0) this.sourceList = fromGlobal;
            this._loadState();
            return this.songs;
        }
        reload() { this.initialized = true; this.sourceList = getCatalogSongs(); this._loadState(); this._notifyChange("reload"); }
        _loadState() {
            const deletedKeys = new Set(readStorage(STORAGE_KEY_DELETED, []).map(String));
            const edits = readStorage(STORAGE_KEY_EDITS, {});
            const customSongs = readStorage(STORAGE_KEY_CUSTOM, []);
            const seedCache = readStorage(STORAGE_KEY_SEED_CACHE, {});
            const now = Date.now(), merged = [], nextSeeds = [];
            this.hydratedSeedKeys.clear();

            this.sourceList.forEach((entry) => {
                if (!entry || typeof entry !== "object") return;
                const key = makeSeedKey(entry);
                if (deletedKeys.has(key) || (entry.id && deletedKeys.has(String(entry.id)))) return;
                const ytId = extractYoutubeId(entry.youtubeId || entry.youtubeUrl);
                if (isValidAudioSrc(entry.previewUrl) || ytId) {
                    const song = this._normalizeSong({ ...entry, youtubeId: ytId || undefined, seedKey: key }, "baihat.js");
                    if (song && !deletedKeys.has(song.id)) {
                        const edited = this._applyEdits(song, edits);
                        if (!isPreviewLinkExpired(edited.previewUrl) || edited.youtubeId) { merged.push(edited); return; }
                        nextSeeds.push({ term: edited.title + " " + edited.artist, id: edited.id, genre: edited.genre, country: edited.country, era: edited.era, difficulty: edited.difficulty, seedKey: key });
                        return;
                    }
                }
                nextSeeds.push({ ...entry, seedKey: key });
                const cached = seedCache[key];
                if (cached && cached.data && now - (cached.cachedAt || 0) < CACHE_TTL_MS && !isPreviewLinkExpired(cached.data.previewUrl)) {
                    const song = this._normalizeSong({ ...cached.data, genre: entry.genre || cached.data.genre, country: entry.country || cached.data.country, era: entry.era || cached.data.era, difficulty: entry.difficulty || cached.data.difficulty, seedKey: key }, "api-cache");
                    if (song) { this.hydratedSeedKeys.add(key); if (!deletedKeys.has(song.id)) merged.push(this._applyEdits(song, edits)); }
                }
            });

            customSongs.forEach((raw) => {
                const song = this._normalizeSong(raw, raw.source || "custom");
                if (song && !deletedKeys.has(song.id)) merged.push(this._applyEdits(song, edits));
            });
            this.seeds = nextSeeds;
            this.songs = this.deduplicateSongs(merged);
        }
        _normalizeSong(raw, source = "manual") {
            if (!raw || typeof raw !== "object") return null;
            const previewUrl = String(raw.previewUrl || raw.preview_url || raw.preview || "").trim();
            const youtubeId = extractYoutubeId(raw.youtubeId || raw.youtubeUrl);
            if (!isValidAudioSrc(previewUrl) && !youtubeId) return null;
            const title = String(raw.title || raw.trackName || "").trim();
            const artist = String(raw.artist || raw.artistName || "Unknown").trim();
            if (!title) return null;
            const detected = autoClassifySong(raw, raw.country || "US");
            const id = String(raw.id || raw.trackId || (youtubeId ? "yt_" + youtubeId : ("song_" + normalizeText(title) + "_" + normalizeText(artist)).replace(/\s+/g, "_")));
            const rawGenre = raw.rawGenre || raw.primaryGenreName || raw.genre || "Pop";
            const defaultArtwork = youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/mqdefault.jpg` : "";
            return {
                id, seedKey: raw.seedKey || null, title, artist,
                genre: ["pop", "ballad", "rap", "indie", "rnb"].includes(String(raw.genre || "").toLowerCase()) ? String(raw.genre).toLowerCase() : detected.genre,
                rawGenre: String(rawGenre), country: raw.country ? normalizeCountry(raw.country) : detected.country,
                era: raw.era || detected.era, difficulty: normalizeDifficulty(raw.difficulty, "Unassigned"),
                artwork: upgradeArtwork(raw.artwork || raw.artworkUrl100 || raw.artworkUrl60 || defaultArtwork),
                previewUrl: isValidAudioSrc(previewUrl) ? previewUrl : "", youtubeId: youtubeId || "",
                startTime: Number(raw.startTime) || 0, releaseYear: detected.releaseYear,
                storeUrl: raw.storeUrl || raw.trackViewUrl || "", source
            };
        }
        _applyEdits(song, editsMap) {
            const patch = editsMap[song.id];
            if (!patch) return song;
            return { ...song, ...patch, id: song.id, seedKey: song.seedKey, difficulty: patch.difficulty !== undefined ? normalizeDifficulty(patch.difficulty, song.difficulty) : song.difficulty };
        }
        isDuplicate(candidate, list = this.songs) {
            if (!candidate) return true;
            const candId = String(candidate.id || ""), candPreview = String(candidate.previewUrl || "").trim();
            const candYt = String(candidate.youtubeId || "").trim(), candSig = normalizeText(candidate.title) + "::" + normalizeText(candidate.artist);
            return list.some((item) => (candId && String(item.id) === candId) || (candPreview && item.previewUrl === candPreview) || (candYt && item.youtubeId === candYt) || (candSig !== "::" && normalizeText(item.title) + "::" + normalizeText(item.artist) === candSig));
        }
        deduplicateSongs(list = this.songs) {
            const seenIds = new Set(), seenUrls = new Set(), seenSigs = new Set(), result = [];
            list.forEach((item) => {
                if (!item) return;
                const id = String(item.id), mediaKey = item.previewUrl || (item.youtubeId ? "yt:" + item.youtubeId : "");
                const sig = normalizeText(item.title) + "::" + normalizeText(item.artist);
                if (seenIds.has(id) || (mediaKey && seenUrls.has(mediaKey)) || seenSigs.has(sig)) return;
                seenIds.add(id); if (mediaKey) seenUrls.add(mediaKey); seenSigs.add(sig); result.push(item);
            });
            return result;
        }
        getAllSongs() { this.init(); return [...this.songs]; }
        getUnresolvedSeeds() { this.init(); return this.seeds.filter((s) => !this.hydratedSeedKeys.has(s.seedKey)); }
        getUnassignedCount() { this.init(); return this.songs.filter((s) => s.difficulty === "Unassigned").length; }

        _matchCountry(songCountry, filterCountry) {
            if (!filterCountry) return true;
            const fc = String(filterCountry).trim().toLowerCase();
            if (fc === "all" || fc === "international") return true;
            return normalizeCountry(songCountry) === normalizeCountry(filterCountry);
        }

        countMatchingSongs(opts = {}) {
            const genre = opts.genre || "all", country = opts.country || "all", era = opts.era || "any", difficulty = opts.difficulty || "all";
            this.init();
            const ready = this.filterSongs({ genre, country, era, difficulty }).length;
            const pending = this.getUnresolvedSeeds().filter((s) =>
                (genre === "all" || s.genre === genre) &&
                this._matchCountry(s.country, country) &&
                (era === "any" || s.era === era) &&
                (difficulty === "all" || normalizeDifficulty(s.difficulty, "Unassigned") === difficulty)
            ).length;
            return ready + pending;
        }

        addSong(rawSong, options = {}) {
            const persist = options.persist !== undefined ? options.persist : true;
            this.init();
            const normalized = this._normalizeSong(rawSong, rawSong.source || (persist ? "custom" : "api-seed"));
            if (!normalized) return { ok: false, reason: "Cần tên bài hát và link nhạc hợp lệ." };
            if (this.isDuplicate(normalized, this.songs)) return { ok: false, reason: "Bài hát bị trùng lặp." };
            this.songs.push(normalized);
            if (persist && !normalized.previewUrl.startsWith("blob:")) {
                const deletedKeys = new Set(readStorage(STORAGE_KEY_DELETED, []).map(String));
                deletedKeys.delete(normalized.id); if (normalized.seedKey) deletedKeys.delete(normalized.seedKey);
                writeStorage(STORAGE_KEY_DELETED, Array.from(deletedKeys));
                const customSongs = readStorage(STORAGE_KEY_CUSTOM, []);
                customSongs.push(normalized);
                writeStorage(STORAGE_KEY_CUSTOM, this.deduplicateSongs(customSongs));
            }
            if (persist) this._notifyChange("add");
            return { ok: true, song: normalized };
        }
        addLocalFiles(fileList, defaults = {}) {
            const files = Array.from(fileList || []).filter((f) => f.type.startsWith("audio/") || /\.(mp3|m4a|wav|ogg|aac|flac)$/i.test(f.name));
            const added = [];
            files.forEach((file) => {
                const baseName = file.name.replace(/\.[^/.]+$/, "").trim();
                let artist = defaults.artist || "Local Audio", title = baseName;
                if (baseName.includes(" - ")) { const parts = baseName.split(" - "); artist = parts[0].trim(); title = parts.slice(1).join(" - ").trim(); }
                const detected = autoClassifySong({ title, artist, country: defaults.country || "VN" }, defaults.country || "VN");
                const res = this.addSong({ id: "local_" + normalizeText(baseName).replace(/\s+/g, "_"), title, artist, genre: defaults.genre || detected.genre, country: detected.country, era: defaults.era || detected.era, difficulty: defaults.difficulty || "Unassigned", previewUrl: URL.createObjectURL(file), source: "local-file" }, { persist: true });
                if (res.ok) added.push(res.song);
            });
            return added;
        }
        _persistSongPatch(song) {
            if (!song || song.previewUrl.startsWith("blob:")) return;
            const edits = readStorage(STORAGE_KEY_EDITS, {});
            edits[song.id] = { title: song.title, artist: song.artist, genre: song.genre, country: song.country, era: song.era, difficulty: song.difficulty, releaseYear: song.releaseYear, artwork: song.artwork, previewUrl: song.previewUrl, youtubeId: song.youtubeId };
            writeStorage(STORAGE_KEY_EDITS, edits);
            const customSongs = readStorage(STORAGE_KEY_CUSTOM, []);
            const cIdx = customSongs.findIndex((s) => String(s.id) === song.id);
            if (cIdx !== -1) { customSongs[cIdx] = { ...customSongs[cIdx], ...edits[song.id] }; writeStorage(STORAGE_KEY_CUSTOM, customSongs); }
        }
        updateSong(id, updates) {
            this.init();
            const strId = String(id), index = this.songs.findIndex((s) => s.id === strId);
            if (index === -1) return { ok: false, reason: "Không tìm thấy bài hát." };
            const current = this.songs[index];
            const merged = this._normalizeSong({ ...current, ...updates, id: strId }, current.source);
            if (!merged) return { ok: false, reason: "Dữ liệu không hợp lệ." };
            if (this.isDuplicate(merged, this.songs.filter((s) => s.id !== strId))) return { ok: false, reason: "Bị trùng với bài khác." };
            this.songs[index] = merged;
            this._persistSongPatch(merged);
            this._notifyChange("update");
            return { ok: true, song: merged };
        }
        batchUpdateDifficulty(ids, targetDifficulty) {
            this.init();
            const diff = normalizeDifficulty(targetDifficulty, "Unassigned");
            const idSet = new Set((ids || []).map(String)), previous = [];
            const edits = readStorage(STORAGE_KEY_EDITS, {}), customSongs = readStorage(STORAGE_KEY_CUSTOM, []);
            let count = 0;
            this.songs.forEach((song, idx) => {
                if (!idSet.has(song.id) || song.difficulty === diff) return;
                previous.push({ id: song.id, difficulty: song.difficulty });
                const updated = { ...song, difficulty: diff };
                this.songs[idx] = updated; count += 1;
                if (!updated.previewUrl.startsWith("blob:")) {
                    edits[updated.id] = { ...(edits[updated.id] || {}), difficulty: diff };
                    const cIdx = customSongs.findIndex((s) => String(s.id) === updated.id);
                    if (cIdx !== -1) customSongs[cIdx] = { ...customSongs[cIdx], difficulty: diff };
                }
            });
            if (count > 0) { writeStorage(STORAGE_KEY_EDITS, edits); writeStorage(STORAGE_KEY_CUSTOM, customSongs); this._notifyChange("batch-difficulty"); }
            return { count, previous, difficulty: diff };
        }
        restoreDifficulties(previousList) {
            if (!Array.isArray(previousList) || previousList.length === 0) return;
            const edits = readStorage(STORAGE_KEY_EDITS, {}), customSongs = readStorage(STORAGE_KEY_CUSTOM, []);
            previousList.forEach(({ id, difficulty }) => {
                const idx = this.songs.findIndex((s) => s.id === String(id));
                if (idx === -1) return;
                this.songs[idx] = { ...this.songs[idx], difficulty };
                if (!this.songs[idx].previewUrl.startsWith("blob:")) {
                    edits[id] = { ...(edits[id] || {}), difficulty };
                    const cIdx = customSongs.findIndex((s) => String(s.id) === String(id));
                    if (cIdx !== -1) customSongs[cIdx] = { ...customSongs[cIdx], difficulty };
                }
            });
            writeStorage(STORAGE_KEY_EDITS, edits); writeStorage(STORAGE_KEY_CUSTOM, customSongs); this._notifyChange("undo-difficulty");
        }
        removeSong(id) {
            this.init();
            const strId = String(id), target = this.songs.find((s) => s.id === strId);
            if (!target) return { ok: false, reason: "Không tìm thấy bài hát." };
            this.songs = this.songs.filter((s) => s.id !== strId);
            writeStorage(STORAGE_KEY_CUSTOM, readStorage(STORAGE_KEY_CUSTOM, []).filter((s) => String(s.id) !== strId));
            const deletedKeys = new Set(readStorage(STORAGE_KEY_DELETED, []).map(String));
            deletedKeys.add(strId); if (target.seedKey) deletedKeys.add(target.seedKey);
            writeStorage(STORAGE_KEY_DELETED, Array.from(deletedKeys));
            this._notifyChange("remove");
            return { ok: true };
        }
        removeUnresolvedSeed(seedKey) {
            this.init();
            const deletedKeys = new Set(readStorage(STORAGE_KEY_DELETED, []).map(String));
            deletedKeys.add(String(seedKey)); writeStorage(STORAGE_KEY_DELETED, Array.from(deletedKeys));
            this.seeds = this.seeds.filter((s) => s.seedKey !== seedKey);
            this._notifyChange("remove-seed");
        }
        resetToDefaultList() {
            try { [STORAGE_KEY_CUSTOM, STORAGE_KEY_DELETED, STORAGE_KEY_EDITS, STORAGE_KEY_SEED_CACHE].forEach((k) => global.localStorage.removeItem(k)); } catch { }
            this.reload();
        }
        exportSongsFileCode() {
            this.init();
            const verified = this.songs.filter((s) => !s.previewUrl.startsWith("blob:")).map((s) => {
                const obj = { id: s.id, title: s.title, artist: s.artist, genre: s.genre, country: s.country, era: s.era, difficulty: s.difficulty, artwork: s.artwork };
                if (s.releaseYear) obj.releaseYear = s.releaseYear;
                if (s.previewUrl) obj.previewUrl = s.previewUrl;
                if (s.youtubeId) obj.youtubeId = s.youtubeId;
                if (s.startTime) obj.startTime = s.startTime;
                return obj;
            });
            const pending = this.getUnresolvedSeeds().map((s) => ({ term: s.term, genre: s.genre || "pop", country: s.country || "US", era: s.era || "2010s", difficulty: s.difficulty || "Easy" }));
            return '/**\n * baihat.js — Kho bài hát cho trò chơi "Đoán bài hát"\n */\nwindow.SONGS = ' + JSON.stringify([...verified, ...pending], null, 2) + ";\n";
        }
        async refreshSongLink(song) {
            if (!song) return null;
            if (song.previewUrl && (song.previewUrl.startsWith("blob:") || song.previewUrl.startsWith("./"))) return song;
            if (this.refreshInFlight.has(song.id)) return this.refreshInFlight.get(song.id);
            const promise = (async () => {
                let found = [];
                try {
                    if (/^\d+$/.test(String(song.id))) found = await this.lookupByItunesIds([song.id], song.country || "US");
                    if (found.length === 0) found = await this.searchItunes({ term: `${song.artist !== "Unknown" ? song.artist + " " : ""}${song.title}`.trim(), country: song.country || "US", limit: 5 });
                } catch (e) { this.lastError = (e && e.message) || "Không thể làm mới link nhạc."; }
                if (found.length === 0) return null;
                const targetSig = normalizeText(song.title);
                const best = found.find((f) => normalizeText(f.title).includes(targetSig) && f.previewUrl !== song.previewUrl) || found.find((f) => f.previewUrl !== song.previewUrl) || found[0];
                const idx = this.songs.findIndex((s) => s.id === song.id);
                const updated = { ...song, previewUrl: best.previewUrl, artwork: best.artwork || song.artwork, releaseYear: song.releaseYear || best.releaseYear };
                if (idx !== -1) this.songs[idx] = updated;
                if (song.seedKey) { const sc = readStorage(STORAGE_KEY_SEED_CACHE, {}); sc[song.seedKey] = { cachedAt: Date.now(), data: updated }; writeStorage(STORAGE_KEY_SEED_CACHE, sc); }
                this._persistSongPatch(updated); this._notifyChange("refresh-link");
                return updated;
            })();
            this.refreshInFlight.set(song.id, promise);
            try { return await promise; } finally { this.refreshInFlight.delete(song.id); }
        }
        async refreshAllLinks(onProgress) {
            this.init();
            const list = this.getAllSongs().filter((s) => !s.previewUrl.startsWith("blob:") && !s.previewUrl.startsWith("./") && !s.youtubeId);
            let count = 0;
            for (let i = 0; i < list.length; i++) {
                if (typeof onProgress === "function") onProgress(i + 1, list.length);
                if (await this.refreshSongLink(list[i])) count++;
                await new Promise((r) => setTimeout(r, 900));
            }
            return count;
        }
        async _fetchJsonWithTimeout(url, timeoutMs = 4800) {
            const ctrl = new AbortController(), timer = setTimeout(() => ctrl.abort(), timeoutMs);
            try { const res = await fetch(url, { signal: ctrl.signal }); clearTimeout(timer); if (!res.ok) throw new Error("HTTP " + res.status); return await res.json(); }
            catch (err) { clearTimeout(timer); throw err; }
        }
        _jsonpRequest(baseUrl, params, callbackParam = "callback") {
            return new Promise((resolve, reject) => {
                const cbName = "__musicJsonp_" + Date.now() + "_" + Math.floor(Math.random() * 100000);
                const script = document.createElement("script");
                script.src = baseUrl + "?" + new URLSearchParams({ ...params, [callbackParam]: cbName }).toString();
                script.async = true; script.referrerPolicy = "no-referrer";
                let settled = false;
                const cleanup = () => { clearTimeout(tid); delete global[cbName]; if (script.parentNode) script.parentNode.removeChild(script); };
                const tid = setTimeout(() => { if (!settled) { settled = true; cleanup(); reject(new Error("Timeout: " + baseUrl)); } }, 4200);
                global[cbName] = (data) => { if (!settled) { settled = true; cleanup(); resolve(data); } };
                script.onerror = () => { if (!settled) { settled = true; cleanup(); reject(new Error("Bị chặn khi tải: " + baseUrl)); } };
                (document.head || document.documentElement).appendChild(script);
            });
        }
        async _fetchViaAllOriginsGet(targetUrl) {
            const wrapper = await this._fetchJsonWithTimeout("https://api.allorigins.win/get?url=" + encodeURIComponent(targetUrl), 5200);
            if (!wrapper || !wrapper.contents) throw new Error("AllOrigins trống.");
            return typeof wrapper.contents === "string" ? JSON.parse(wrapper.contents) : wrapper.contents;
        }
        _parseItunesResults(data, country, source) {
            return (data && Array.isArray(data.results) ? data.results : []).map((it) => {
                const c = autoClassifySong({ title: it.trackName, artist: it.artistName, rawGenre: it.primaryGenreName, country: it.country || country, releaseDate: it.releaseDate }, country);
                return this._normalizeSong({ id: it.trackId, title: it.trackName, artist: it.artistName, rawGenre: it.primaryGenreName, genre: c.genre, country: c.country, era: c.era, releaseYear: c.releaseYear, difficulty: "Unassigned", artwork: it.artworkUrl100, previewUrl: it.previewUrl, storeUrl: it.trackViewUrl }, source);
            }).filter(Boolean);
        }
        _parseDeezerResults(data, country, source) {
            return (data && Array.isArray(data.data) ? data.data : []).map((it) => {
                const title = it.title_short || it.title, artist = it.artist && it.artist.name;
                const c = autoClassifySong({ title, artist, rawGenre: "Pop", country, releaseDate: it.release_date || (it.album && it.album.release_date) }, country);
                return this._normalizeSong({ id: "dz_" + it.id, title, artist, rawGenre: "Pop", genre: c.genre, country: c.country, era: c.era, releaseYear: c.releaseYear, difficulty: "Unassigned", artwork: (it.album && (it.album.cover_medium || it.album.cover_big || it.album.cover)) || "", previewUrl: it.preview, storeUrl: it.link || "" }, source);
            }).filter(Boolean);
        }
        async searchDeezer(opts = {}) {
            const term = String(opts.term || "").trim(), country = normalizeCountry(opts.country || "US"), limit = opts.limit || 8;
            if (!term) return [];
            const url = `https://api.deezer.com/search/track?q=${encodeURIComponent(term)}&limit=${limit}`;
            return firstNonEmpty([
                this._jsonpRequest("https://api.deezer.com/search/track", { q: term, limit: String(limit), output: "jsonp" }, "callback").then((d) => this._parseDeezerResults(d, country, "deezer-jsonp")),
                this._fetchViaAllOriginsGet(url).then((d) => this._parseDeezerResults(d, country, "deezer-allorigins"))
            ]);
        }
        async searchAudius(opts = {}) {
            const term = String(opts.term || "").trim(), country = normalizeCountry(opts.country || "US"), limit = opts.limit || 5;
            if (!term) return [];
            const data = await this._fetchJsonWithTimeout(`https://api.audius.co/v1/tracks/search?query=${encodeURIComponent(term)}&limit=${limit}&app_name=doanbaihat`, 4800);
            return (data && Array.isArray(data.data) ? data.data : []).filter((x) => x && x.id && x.title).map((it) => {
                const artist = it.user ? it.user.name : "Unknown";
                const c = autoClassifySong({ title: it.title, artist, rawGenre: it.genre || "Indie", country, releaseDate: it.release_date }, country);
                return this._normalizeSong({ id: "aud_" + it.id, title: it.title, artist, rawGenre: it.genre || "Indie", genre: c.genre, country: c.country, era: c.era, releaseYear: c.releaseYear, difficulty: "Unassigned", artwork: it.artwork ? (it.artwork["480x480"] || it.artwork["150x150"] || "") : "", previewUrl: `https://api.audius.co/v1/tracks/${encodeURIComponent(it.id)}/stream?app_name=doanbaihat` }, "audius-api");
            }).filter(Boolean);
        }
        async searchItunes(opts = {}) {
            const term = String(opts.term || "").trim(), country = normalizeCountry(opts.country || "US"), limit = opts.limit || 8;
            if (!term) return [];
            const itunesUrl = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&country=${encodeURIComponent(country)}&limit=${limit}`;
            try {
                const data = await this._jsonpRequest("https://itunes.apple.com/search", { term, media: "music", entity: "song", country, limit: String(limit) }, "callback");
                const parsed = this._parseItunesResults(data, country, "itunes-jsonp");
                if (parsed.length > 0) return parsed;
            } catch { }
            const tasks = [
                this._fetchViaAllOriginsGet(itunesUrl).then((d) => this._parseItunesResults(d, country, "itunes-allorigins")),
                this._fetchJsonWithTimeout("https://api.codetabs.com/v1/proxy?quest=" + encodeURIComponent(itunesUrl), 5000).then((d) => this._parseItunesResults(d, country, "itunes-codetabs")),
                this.searchDeezer({ term, country, limit }), this.searchAudius({ term, country, limit: 5 })
            ];
            if (global.location && global.location.protocol !== "file:") tasks.unshift(this._fetchJsonWithTimeout(itunesUrl, 3200).then((d) => this._parseItunesResults(d, country, "itunes-fetch")));
            return firstNonEmpty(tasks);
        }
        async lookupByItunesIds(ids = [], country = "US") {
            if (!Array.isArray(ids) || ids.length === 0) return [];
            const url = `https://itunes.apple.com/lookup?id=${ids.join(",")}&entity=song&country=${normalizeCountry(country)}`;
            return firstNonEmpty([
                this._jsonpRequest("https://itunes.apple.com/lookup", { id: ids.join(","), entity: "song", country: normalizeCountry(country) }, "callback").then((d) => this._parseItunesResults(d, country, "itunes-lookup")),
                this._fetchViaAllOriginsGet(url).then((d) => this._parseItunesResults(d, country, "itunes-lookup-proxy"))
            ]);
        }
        async hydrateSeed(seed) {
            const key = seed.seedKey || makeSeedKey(seed);
            const found = seed.itunesId ? await this.lookupByItunesIds([seed.itunesId], seed.country || "US") : await this.searchItunes({ term: seed.term, country: seed.country || "US", limit: 5 });
            if (found.length === 0) return null;
            this.hydratedSeedKeys.add(key);
            const best = { ...found[0], id: seed.id || found[0].id, genre: seed.genre || found[0].genre, country: normalizeCountry(seed.country || found[0].country), era: seed.era || found[0].era, difficulty: seed.difficulty ? normalizeDifficulty(seed.difficulty, "Unassigned") : "Unassigned", seedKey: key };
            const sc = readStorage(STORAGE_KEY_SEED_CACHE, {}), added = this.addSong(best, { persist: false });
            const resolved = added.ok ? added.song : this._normalizeSong(best, "api-cache");
            if (resolved) { sc[key] = { cachedAt: Date.now(), data: resolved }; writeStorage(STORAGE_KEY_SEED_CACHE, sc); }
            return resolved;
        }
        async warmUpBackground(limit = 35) {
            if (this.warmingUp) return;
            this.init();
            const pending = this.getUnresolvedSeeds().slice(0, limit);
            if (pending.length === 0) return;
            this.warmingUp = true;
            try { for (const seed of pending) { try { await this.hydrateSeed(seed); } catch { } await new Promise((r) => setTimeout(r, 3200)); } }
            finally { this.warmingUp = false; }
        }

        async ensureSongsForFilter(opts = {}) {
            const genre = opts.genre || "all", country = opts.country || "all", era = opts.era || "any", difficulty = opts.difficulty || "Easy";
            this.init(); this.lastError = "";
            const matches = this.filterSongs({ genre, country, era, difficulty });
            if (matches.length > 0) return matches;
            const strictSeeds = this.getUnresolvedSeeds().filter((s) =>
                (genre === "all" || s.genre === genre) &&
                this._matchCountry(s.country, country) &&
                (era === "any" || s.era === era) &&
                (difficulty === "all" || normalizeDifficulty(s.difficulty, "Unassigned") === difficulty)
            );
            if (strictSeeds.length === 0) return matches;
            const picks = strictSeeds.slice().sort(() => Math.random() - 0.5).slice(0, 3);
            await Promise.all(picks.map((seed) => this.hydrateSeed(seed).catch((err) => { this.lastError = (err && err.message) || "Không thể kết nối API nhạc."; return null; })));
            return this.filterSongs({ genre, country, era, difficulty });
        }

        filterSongs(opts = {}) {
            const genre = opts.genre || "all", country = opts.country || "all", era = opts.era || "any", difficulty = opts.difficulty || "all", q = normalizeText(opts.search || ""), assignedOnly = Boolean(opts.assignedOnly);
            this.init();
            return this.songs.filter((s) => {
                if (assignedOnly && s.difficulty === "Unassigned") return false;
                if (genre !== "all" && s.genre !== genre) return false;
                if (!this._matchCountry(s.country, country)) return false;
                if (era !== "any" && s.era !== era) return false;
                if (difficulty !== "all" && s.difficulty !== difficulty) return false;
                if (q && !normalizeText(s.title + " " + s.artist).includes(q)) return false;
                return true;
            });
        }

        searchSongs(query, opts = {}) {
            const genre = opts.genre || "all", country = opts.country || "all";
            const limit = opts.limit === undefined || opts.limit === null || opts.limit === 0 ? Infinity : Number(opts.limit);
            const strictCountry = Boolean(opts.strictCountry);
            const includeAll = opts.includeAll !== undefined ? opts.includeAll : true;
            this.init();
            const q = normalizeText(query);
            if (!q) return [];
            const qTokens = q.split(" ").filter(Boolean), candidates = [], seen = new Set();
            this.songs.forEach((song) => { const sig = normalizeText(song.title) + "::" + normalizeText(song.artist); if (!seen.has(sig)) { seen.add(sig); candidates.push({ ...song, isSeed: false }); } });
            this.getUnresolvedSeeds().forEach((seed) => {
                const title = String(seed.title || seed.term || "").trim(), artist = String(seed.artist || "").trim();
                if (!title) return;
                const sig = normalizeText(title) + "::" + normalizeText(artist);
                if (!seen.has(sig)) { seen.add(sig); candidates.push({ id: seed.id || seed.seedKey, seedKey: seed.seedKey, title, artist, genre: seed.genre || "pop", country: normalizeCountry(seed.country || "US"), era: seed.era || "2010s", difficulty: normalizeDifficulty(seed.difficulty, "Unassigned"), artwork: seed.artwork || "", source: seed.source || "catalog", isSeed: true }); }
            });
            const scored = [];
            candidates.forEach((item) => {
                const countryOk = this._matchCountry(item.country, country);
                if (strictCountry && !countryOk) return;
                if (!includeAll && !((genre === "all" || item.genre === genre) && countryOk)) return;
                const tn = normalizeText(item.title), an = normalizeText(item.artist), comb = (tn + " " + an).trim(), combRev = (an + " " + tn).trim();
                const combinedInc = comb.includes(q) || combRev.includes(q), allTokens = qTokens.every((t) => comb.includes(t));
                if (!allTokens && !combinedInc) return;
                let score = tn.startsWith(q) ? 100 : tn.includes(q) ? 70 : an.includes(q) ? 50 : combinedInc ? 35 : 20;
                if ((" " + tn).includes(" " + q)) score += 15;
                if (!item.isSeed) score += 8;
                if (genre !== "all" && item.genre === genre) score += 6;
                if (countryOk) score += 6;
                scored.push({ item, score });
            });
            scored.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title, "vi"));
            const allResults = scored.map((x) => x.item);
            return Number.isFinite(limit) ? allResults.slice(0, limit) : allResults;
        }

        async getRandomSong(opts = {}) {
            const genre = opts.genre || "all", country = opts.country || "all", era = opts.era || "any", difficulty = opts.difficulty || "Easy";
            const excluded = new Set((opts.excludeIds || []).map(String));
            this.init();
            await this.ensureSongsForFilter({ genre, country, era, difficulty });
            const pool = this.filterSongs({ genre, country, era, difficulty });
            if (pool.length === 0) return null;
            const fresh = pool.filter((s) => !excluded.has(s.id));
            const finalPool = fresh.length > 0 ? fresh : pool;
            let picked = finalPool[Math.floor(Math.random() * finalPool.length)];
            if (picked && !picked.youtubeId && isPreviewLinkExpired(picked.previewUrl)) {
                const ref = await this.refreshSongLink(picked);
                if (ref) picked = ref;
            }
            return picked;
        }

        checkAnswer(song, userGuess) {
            if (!song || !userGuess) return false;
            const gn = normalizeText(userGuess); if (!gn) return false;
            const tn = normalizeText(song.title), an = normalizeText(song.artist);
            if (gn === tn || gn === (tn + " " + an).trim() || gn === (an + " " + tn).trim()) return true;
            const mainTitle = normalizeText(String(song.title).split(/\s[-–|:]\s/)[0]);
            return Boolean(mainTitle && gn === mainTitle);
        }
    }

    // 2. MUSIC PLAYER
    class MusicPlayer {
        constructor() {
            this.audio = new Audio(); this.audio.preload = "auto";
            this.mode = "audio"; this.ytPlayer = null; this.ytApiPromise = null;
            this.youtubeId = ""; this.currentUrl = ""; this.currentSong = null;
            this.startTime = 0; this.duration = 0.1; this.volume = 0.11; this.audio.volume = this.volume;
            this.state = "idle"; this.rafId = null; this.endTimeoutId = null; this.hasStartedWindow = false; this.playSessionId = 0;
            this.listeners = { state: new Set(), progress: new Set(), error: new Set() };
            this._bindAudioEvents();
        }
        on(ev, cb) { if (this.listeners[ev] && typeof cb === "function") this.listeners[ev].add(cb); return () => this.off(ev, cb); }
        off(ev, cb) { if (this.listeners[ev]) this.listeners[ev].delete(cb); }
        _emit(ev, payload) { if (this.listeners[ev]) this.listeners[ev].forEach((cb) => { try { cb(payload); } catch (e) { console.error(e); } }); }
        _setState(next, extra = {}) { this.state = next; this._emit("state", { state: next, song: this.currentSong, startTime: this.startTime, duration: this.duration, ...extra }); }
        _clearTimers() { if (this.rafId !== null) { cancelAnimationFrame(this.rafId); this.rafId = null; } if (this.endTimeoutId !== null) { clearTimeout(this.endTimeoutId); this.endTimeoutId = null; } }
        _bindAudioEvents() {
            this.audio.addEventListener("playing", () => {
                if (this.mode !== "audio") return;
                const sid = this.playSessionId;
                if (this.state !== "playing" && this.state !== "loading") return;
                this._setState("playing");
                if (!this.hasStartedWindow) { this.hasStartedWindow = true; clearTimeout(this.endTimeoutId); this.endTimeoutId = setTimeout(() => { if (sid === this.playSessionId && this.state === "playing") this._finishSnippet(); }, Math.max(40, this.duration * 1000) + 35); }
                this._startProgressLoop(sid);
            });
            this.audio.addEventListener("ended", () => { if (this.mode === "audio" && this.state === "playing") this._finishSnippet(); });
            this.audio.addEventListener("error", () => {
                if (this.mode !== "audio" || !this.currentUrl) return;
                this._clearTimers();
                const me = this.audio.error, msgs = { 1: "Quá trình tải nhạc bị hủy.", 2: "Lỗi mạng khi tải nhạc.", 3: "Lỗi giải mã âm thanh.", 4: "Link nhạc đã hết hạn hoặc không hỗ trợ." };
                const message = (me && msgs[me.code]) || "Không thể phát đoạn nhạc preview này.";
                this._setState("error", { message }); this._emit("error", { code: me ? me.code : "MEDIA_ERROR", message, url: this.currentUrl, song: this.currentSong });
            });
        }
        _ensureYouTubePlayer() {
            if (this.ytPlayer && typeof this.ytPlayer.loadVideoById === "function") return Promise.resolve(this.ytPlayer);
            if (this.ytApiPromise) return this.ytApiPromise;
            this.ytApiPromise = new Promise((resolve, reject) => {
                let host = document.getElementById("ytHiddenPlayerHost");
                if (!host) { host = document.createElement("div"); host.id = "ytHiddenPlayerHost"; host.style.cssText = "position:fixed;width:2px;height:2px;left:-9999px;top:-9999px;opacity:0;pointer-events:none;"; const inner = document.createElement("div"); inner.id = "ytHiddenPlayerNode"; host.appendChild(inner); document.body.appendChild(host); }
                const initPlayer = () => {
                    this.ytPlayer = new global.YT.Player("ytHiddenPlayerNode", {
                        height: "2", width: "2", playerVars: { autoplay: 0, controls: 0, disablekb: 1, playsinline: 1 },
                        events: {
                            onReady: () => { this.ytPlayer.setVolume(Math.round(this.volume * 100)); resolve(this.ytPlayer); },
                            onStateChange: (ev) => {
                                if (this.mode !== "youtube") return;
                                if (ev.data === global.YT.PlayerState.PLAYING) {
                                    const sid = this.playSessionId; this._setState("playing");
                                    if (!this.hasStartedWindow) { this.hasStartedWindow = true; clearTimeout(this.endTimeoutId); this.endTimeoutId = setTimeout(() => { if (sid === this.playSessionId && this.state === "playing") this._finishSnippet(); }, Math.max(80, this.duration * 1000) + 60); }
                                    this._startProgressLoop(sid);
                                } else if (ev.data === global.YT.PlayerState.ENDED && this.state === "playing") this._finishSnippet();
                            },
                            onError: () => { if (this.mode !== "youtube") return; this._clearTimers(); const message = "Video YouTube này không cho phép phát nhúng ngoài YouTube."; this._setState("error", { message }); this._emit("error", { code: "YT_ERROR", message, url: this.youtubeId, song: this.currentSong }); }
                        }
                    });
                };
                if (global.YT && global.YT.Player) { initPlayer(); return; }
                const prevReady = global.onYouTubeIframeAPIReady;
                global.onYouTubeIframeAPIReady = () => { if (typeof prevReady === "function") prevReady(); initPlayer(); };
                const script = document.createElement("script"); script.src = "https://www.youtube.com/iframe_api";
                script.onerror = () => reject(new Error("Không tải được YouTube IFrame API.")); document.head.appendChild(script);
            });
            return this.ytApiPromise;
        }
        _startProgressLoop(sid) {
            if (this.rafId !== null) cancelAnimationFrame(this.rafId);
            const tick = () => {
                if (sid !== this.playSessionId || this.state !== "playing") { this.rafId = null; return; }
                const cur = this.mode === "youtube" && this.ytPlayer && this.ytPlayer.getCurrentTime ? this.ytPlayer.getCurrentTime() : this.audio.currentTime;
                const elapsed = Math.max(0, cur - this.startTime), progress = this.duration > 0 ? Math.min(1, elapsed / this.duration) : 1;
                this._emit("progress", { elapsed, duration: this.duration, progress });
                if (elapsed >= this.duration) { this._finishSnippet(); return; }
                this.rafId = requestAnimationFrame(tick);
            };
            this.rafId = requestAnimationFrame(tick);
        }
        _finishSnippet() {
            this._clearTimers();
            if (this.mode === "youtube" && this.ytPlayer && this.ytPlayer.pauseVideo) { try { this.ytPlayer.pauseVideo(); this.ytPlayer.seekTo(this.startTime, true); } catch { } }
            else { this.audio.pause(); try { this.audio.currentTime = this.startTime; } catch { } }
            this.hasStartedWindow = false; this._emit("progress", { elapsed: this.duration, duration: this.duration, progress: 1 }); this._setState("ended");
        }
        load(songOrUrl, opts = {}) {
            const startTime = opts.startTime !== undefined ? opts.startTime : (songOrUrl && songOrUrl.startTime ? songOrUrl.startTime : 0);
            const duration = opts.duration !== undefined ? opts.duration : this.duration;
            this.stop();
            const previewUrl = typeof songOrUrl === "string" ? songOrUrl : (songOrUrl && songOrUrl.previewUrl ? songOrUrl.previewUrl : "");
            const ytId = typeof songOrUrl === "object" && songOrUrl ? extractYoutubeId(songOrUrl.youtubeId || songOrUrl.youtubeUrl) : "";
            this.currentSong = typeof songOrUrl === "object" ? songOrUrl : null;
            this.currentUrl = String(previewUrl || "").trim(); this.youtubeId = ytId;
            this.startTime = Math.max(0, Number(startTime) || 0); this.duration = Math.max(0.1, Number(duration) || 0.1);
            if (this.currentUrl) { this.mode = "audio"; this.audio.src = this.currentUrl; this.audio.volume = this.volume; this.audio.load(); this._setState("idle"); this._emit("progress", { elapsed: 0, duration: this.duration, progress: 0 }); return true; }
            if (this.youtubeId) { this.mode = "youtube"; this._setState("idle"); this._emit("progress", { elapsed: 0, duration: this.duration, progress: 0 }); this._ensureYouTubePlayer().then((yt) => { if (this.mode === "youtube" && this.youtubeId === ytId) yt.cueVideoById({ videoId: ytId, startSeconds: this.startTime }); }).catch(() => { }); return true; }
            this._setState("error", { message: "Bài hát chưa có link phát hợp lệ." }); this._emit("error", { code: "NO_URL", message: "Thiếu previewUrl / youtubeId.", url: "", song: this.currentSong }); return false;
        }
        async play(options = {}) {
            if (options.song || options.previewUrl) { if (!this.load(options.song || options.previewUrl, { startTime: options.startTime !== undefined ? options.startTime : this.startTime, duration: options.duration !== undefined ? options.duration : this.duration })) return; }
            else { if (options.startTime !== undefined) this.setStartTime(options.startTime); if (options.duration !== undefined) this.setDuration(options.duration); }
            this._clearTimers(); const sid = ++this.playSessionId; this.hasStartedWindow = false;
            if (this.mode === "youtube" && this.youtubeId) {
                try { this._setState("loading"); const yt = await this._ensureYouTubePlayer(); if (sid !== this.playSessionId) return; yt.setVolume(Math.round(this.volume * 100)); yt.loadVideoById({ videoId: this.youtubeId, startSeconds: this.startTime }); }
                catch (err) { if (sid !== this.playSessionId) return; const msg = (err && err.message) || "Không thể phát từ YouTube."; this._setState("error", { message: msg }); this._emit("error", { code: "YT_LOAD_ERROR", message: msg, url: this.youtubeId, song: this.currentSong }); }
                return;
            }
            if (!this.currentUrl) { const msg = "Chưa có bài hát nào được nạp để phát."; this._setState("error", { message: msg }); this._emit("error", { code: "NO_SOURCE", message: msg, url: "", song: this.currentSong }); return; }
            try {
                if (this.state === "ended" || this.state === "idle" || this.audio.currentTime < this.startTime || this.audio.currentTime >= this.startTime + this.duration) {
                    try { this.audio.currentTime = this.startTime; } catch { const onMeta = () => { this.audio.removeEventListener("loadedmetadata", onMeta); try { this.audio.currentTime = this.startTime; } catch { } }; this.audio.addEventListener("loadedmetadata", onMeta); }
                }
                this._setState("loading"); await this.audio.play();
            } catch (err) {
                if (sid !== this.playSessionId || (err && err.name === "AbortError")) return;
                const msg = err && err.name === "NotAllowedError" ? "Trình duyệt đang chặn âm thanh. Hãy bấm lại nút Phát." : "Không thể phát đoạn nhạc. Đang kiểm tra link mới...";
                this._setState("error", { message: msg }); this._emit("error", { code: (err && err.name) || "PLAY_FAILED", message: msg, url: this.currentUrl, song: this.currentSong });
            }
        }
        pause() { this.playSessionId += 1; this._clearTimers(); if (this.mode === "youtube" && this.ytPlayer && this.ytPlayer.pauseVideo) { try { this.ytPlayer.pauseVideo(); } catch { } } else this.audio.pause(); if (this.state === "playing" || this.state === "loading") this._setState("paused"); }
        stop() { this.playSessionId += 1; this._clearTimers(); if (this.ytPlayer && this.ytPlayer.pauseVideo) { try { this.ytPlayer.pauseVideo(); } catch { } } this.audio.pause(); this.hasStartedWindow = false; try { this.audio.currentTime = this.startTime; } catch { } this._emit("progress", { elapsed: 0, duration: this.duration, progress: 0 }); this._setState("idle"); }
        toggle() { if (this.state === "playing" || this.state === "loading") this.pause(); else this.play(); }
        setDuration(s) { this.duration = Math.max(0.1, Number(s) || 0.1); }
        setStartTime(s) { this.startTime = Math.max(0, Math.min(180, Number(s) || 0)); }
        setVolume(v) { const c = Math.max(0, Math.min(1, Number(v))); this.volume = c; this.audio.volume = c; if (this.ytPlayer && this.ytPlayer.setVolume) { try { this.ytPlayer.setVolume(Math.round(c * 100)); } catch { } } }
        getState() { return { state: this.state, mode: this.mode, song: this.currentSong, previewUrl: this.currentUrl, youtubeId: this.youtubeId, startTime: this.startTime, duration: this.duration, volume: this.volume }; }
    }

    // 3. BẢNG QUẢN LÝ KHO NHẠC (3 TAB: Thêm nhạc | Kho nhạc | Xếp độ khó)
    const managerInstance = new MusicManager(getCatalogSongs());
    const playerInstance = new MusicPlayer();
    let modalInjected = false, previewAudio = null, previewPlayingUrl = "";
    let activeModalTab = "add", assignTargetDiff = "", selectedAssignIds = new Set(), assignedRecentlyIds = new Map(), lastUndoSnapshot = null;

    function esc(s) { return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
    function diffOpts(sel) { return DIFF_OPTIONS.map((d) => `<option value="${d.id}"${sel === d.id ? " selected" : ""}>${esc(d.label)}</option>`).join(""); }

    function setModalStatus(msg, canUndo = false) {
        const bar = document.getElementById("mmStatusBar");
        if (!bar) return;
        if (!msg) { bar.innerHTML = ""; return; }
        bar.innerHTML = `<span>${esc(msg)}</span>${canUndo && lastUndoSnapshot ? `<button type="button" class="mm-undo-btn" id="mmUndoBtn">↩ Hoàn tác</button>` : ""}`;
        bar.querySelector("#mmUndoBtn")?.addEventListener("click", () => {
            if (!lastUndoSnapshot) return;
            managerInstance.restoreDifficulties(lastUndoSnapshot);
            lastUndoSnapshot.forEach(({ id }) => assignedRecentlyIds.delete(id));
            lastUndoSnapshot = null; refreshAllModalViews(); setModalStatus("Đã hoàn tác thao tác xếp độ khó vừa rồi.");
        });
    }
    function switchModalTab(tabId) {
        activeModalTab = tabId;
        document.querySelectorAll("[data-mm-tab]").forEach((b) => b.classList.toggle("active", b.dataset.mmTab === tabId));
        document.querySelectorAll("[data-mm-panel]").forEach((p) => p.classList.toggle("active", p.dataset.mmPanel === tabId));
        if (tabId === "library") renderModalLibrary();
        if (tabId === "assign") renderAssignBoard();
    }
    function refreshTabCounts() {
        const all = managerInstance.getAllSongs(), unresolved = managerInstance.getUnresolvedSeeds();
        const unassigned = all.filter((s) => s.difficulty === "Unassigned").length;
        const hb = document.getElementById("mmCountBadge"); if (hb) hb.textContent = `${all.length} đã lưu / ${unresolved.length} chờ nạp`;
        const lc = document.getElementById("mmTabLibCount"); if (lc) lc.textContent = String(all.length);
        const ac = document.getElementById("mmTabAssignCount"); if (ac) { ac.textContent = String(unassigned); ac.classList.toggle("is-warn", unassigned > 0); }
    }
    function refreshAllModalViews() { refreshTabCounts(); if (activeModalTab === "library") renderModalLibrary(); if (activeModalTab === "assign") renderAssignBoard(); }

    function openMusicManagerModal(initialTab = null) {
        if (!modalInjected) {
            modalInjected = true;
            previewAudio = new Audio(); previewAudio.volume = 0.45;
            previewAudio.addEventListener("ended", () => { previewPlayingUrl = ""; refreshModalPreviewButtons(); });
            const overlay = document.createElement("div"); overlay.id = "musicManagerModal"; overlay.className = "mm-overlay";
            overlay.innerHTML =
                `<div class="mm-modal" role="dialog" aria-modal="true" aria-label="Quản lý kho nhạc">` +
                `<div class="mm-head"><h2>Quản lý kho nhạc <span class="mm-badge" id="mmCountBadge">0 bài</span></h2>` +
                `<div class="mm-head-actions">` +
                `<label class="mm-btn" for="mmLocalFilesInput">+ Nhạc từ máy</label>` +
                `<input type="file" id="mmLocalFilesInput" accept="audio/*,.mp3,.m4a,.wav,.ogg" multiple style="display:none" />` +
                `<button type="button" class="mm-btn" id="mmHydrateBtn">Tải bài mẫu</button>` +
                `<button type="button" class="mm-btn" id="mmRefreshAllBtn">Làm mới link</button>` +
                `<button type="button" class="mm-btn" id="mmResetBtn">Đồng bộ baihat.js</button>` +
                `<button type="button" class="mm-btn mm-btn-accent" id="mmExportBtn">Xuất baihat.js</button>` +
                `<button type="button" class="mm-btn" id="mmCloseBtn">✕ Đóng</button></div></div>` +
                `<div class="mm-tabs">` +
                `<button type="button" class="mm-tab active" data-mm-tab="add">➕ Thêm nhạc</button>` +
                `<button type="button" class="mm-tab" data-mm-tab="library">📂 Kho nhạc <span class="mm-tab-count" id="mmTabLibCount">0</span></button>` +
                `<button type="button" class="mm-tab" data-mm-tab="assign">🏷️ Xếp độ khó <span class="mm-tab-count is-warn" id="mmTabAssignCount">0</span></button>` +
                `<span class="mm-save-pill"><span class="mm-save-dot"></span>Tự động lưu</span></div>` +
                `<div class="mm-panel active" data-mm-panel="add"><div class="mm-add-grid">` +
                `<div class="mm-col"><div class="mm-box"><div class="mm-box-title">A. Thêm bằng Link YouTube hoặc Link .mp3/.m4a</div>` +
                `<form class="mm-row-form" id="mmManualForm">` +
                `<input class="mm-input" id="mmManualTitle" placeholder="Tên bài hát..." required />` +
                `<input class="mm-input" id="mmManualArtist" placeholder="Ca sĩ..." required />` +
                `<input class="mm-input" id="mmManualUrl" placeholder="Dán link YouTube hoặc URL mp3..." style="flex-basis:100%" required />` +
                `<input class="mm-input" id="mmManualYear" type="number" min="1900" max="2035" placeholder="Năm (vd: 2013)" style="max-width:130px" />` +
                `<select class="mm-select mm-select-xs" id="mmManualGenre"><option value="pop">POP</option><option value="ballad">BALLAD</option><option value="rap">RAP</option><option value="indie">INDIE</option><option value="rnb">R&amp;B</option></select>` +
                `<select class="mm-select mm-select-xs" id="mmManualCountry"><option value="VN">VN</option><option value="US">US</option><option value="KR">KR</option><option value="GB">GB</option><option value="JP">JP</option></select>` +
                `<select class="mm-select mm-select-xs" id="mmManualEra"><option value="2020s">2020s</option><option value="2010s" selected>2010s</option><option value="2000s">2000s</option><option value="classic">Cổ điển</option></select>` +
                `<select class="mm-select mm-select-xs" id="mmManualDiff">${diffOpts("Unassigned")}</select>` +
                `<button type="button" class="mm-btn mm-btn-sm" id="mmAutoDetectBtn">✨ Tự nhận diện</button>` +
                `<button type="submit" class="mm-btn mm-btn-sm mm-btn-accent">+ Thêm &amp; Lưu</button></form></div>` +
                `<div class="mm-hint">Mọi bài hát thêm mới mặc định vào mục <b>Chưa xếp độ khó</b> — sang tab <b>🏷️ Xếp độ khó</b> để tick xếp nhanh.</div></div>` +
                `<div class="mm-col"><h3>B. Tìm bài hát online (iTunes / Deezer / Audius)</h3>` +
                `<form class="mm-row-form" id="mmSearchForm">` +
                `<input class="mm-input" id="mmSearchInput" placeholder="Ví dụ: Em của ngày hôm qua Sơn Tùng..." />` +
                `<select class="mm-select" id="mmSearchCountry"><option value="VN">VN</option><option value="US">US</option><option value="KR">KR</option><option value="GB">GB</option></select>` +
                `<button type="submit" class="mm-btn mm-btn-accent">Tìm</button></form>` +
                `<div class="mm-list" id="mmSearchResults"><div class="mm-empty">Tìm tên bài hát — tự nhận diện Năm/Thời đại, Thể loại &amp; Quốc gia.</div></div></div></div></div>` +
                `<div class="mm-panel" data-mm-panel="library">` +
                `<div class="mm-toolbar"><input class="mm-input" id="mmLibFilterText" placeholder="Tìm tên bài / ca sĩ trong kho..." />` +
                `<select class="mm-select" id="mmLibGroupBy"><option value="genre">Nhóm: Theo Thể loại</option><option value="era">Nhóm: Theo Thời đại</option><option value="country">Nhóm: Theo Quốc gia</option><option value="difficulty">Nhóm: Theo Độ khó</option><option value="none">Không nhóm</option></select>` +
                `<select class="mm-select" id="mmLibFilterGenre"><option value="all">Mọi thể loại</option><option value="pop">Pop</option><option value="ballad">Ballad</option><option value="rap">Rap</option><option value="indie">Indie</option><option value="rnb">R&amp;B</option></select>` +
                `<select class="mm-select" id="mmLibFilterEra"><option value="any">Mọi thời đại</option><option value="2020s">2020s</option><option value="2010s">2010s</option><option value="2000s">2000s</option><option value="classic">Cổ điển</option></select>` +
                `<select class="mm-select" id="mmLibFilterCountry"><option value="all">Mọi quốc gia</option><option value="VN">VN</option><option value="US">US</option><option value="KR">KR</option></select>` +
                `<select class="mm-select" id="mmLibFilterDiff"><option value="all">Mọi độ khó</option>${diffOpts("")}</select></div>` +
                `<div class="mm-list" id="mmLibraryList"></div></div>` +
                `<div class="mm-panel" data-mm-panel="assign">` +
                `<div class="mm-assign-bar"><div class="mm-assign-title"><span>1. Tick độ khó đích → 2. Tick 1 hoặc nhiều bài hát bên dưới</span><span class="mm-assign-mode-hint" id="mmAssignModeHint">Chưa chọn độ khó đích.</span></div>` +
                `<div class="mm-diff-targets" id="mmDiffTargets">${DIFF_OPTIONS.map((d) => `<label class="mm-target-label" data-diff="${d.id}"><input type="checkbox" class="mm-target-check" value="${d.id}" /><span>${esc(d.label)}</span></label>`).join("")}</div></div>` +
                `<div class="mm-toolbar"><input class="mm-input" id="mmAssignSearch" placeholder="Tìm bài hát cần xếp..." />` +
                `<select class="mm-select" id="mmAssignView"><option value="Unassigned" selected>Chỉ bài chưa xếp độ khó</option><option value="all">Tất cả bài hát</option><option value="Easy">Đang ở: Newbie</option><option value="Medium">Đang ở: Bình Thường</option><option value="Hard">Đang ở: Oldbie</option><option value="Expert">Đang ở: Khá Niche</option><option value="Impossible">Đang ở: E Là Không thể</option></select>` +
                `<select class="mm-select" id="mmAssignGenre"><option value="all">Mọi thể loại</option><option value="pop">Pop</option><option value="ballad">Ballad</option><option value="rap">Rap</option><option value="indie">Indie</option><option value="rnb">R&amp;B</option></select>` +
                `<select class="mm-select" id="mmAssignEra"><option value="any">Mọi thời đại</option><option value="2020s">2020s</option><option value="2010s">2010s</option><option value="2000s">2000s</option><option value="classic">Cổ điển</option></select>` +
                `<select class="mm-select" id="mmAssignCountry"><option value="all">Mọi quốc gia</option><option value="VN">VN</option><option value="US">US</option><option value="KR">KR</option></select>` +
                `<button type="button" class="mm-btn mm-btn-sm" id="mmSelectAllBtn">Chọn tất cả</button>` +
                `<button type="button" class="mm-btn mm-btn-sm" id="mmClearSelBtn">Bỏ chọn</button>` +
                `<button type="button" class="mm-btn mm-btn-sm" id="mmRefreshAssignBtn">Ẩn bài vừa xếp</button></div>` +
                `<div class="mm-list" id="mmAssignList"></div></div>` +
                `<div class="mm-status-bar" id="mmStatusBar"></div></div>`;

            document.body.appendChild(overlay);
            overlay.addEventListener("click", (e) => { if (e.target === overlay) closeModal(); });
            document.getElementById("mmCloseBtn").addEventListener("click", closeModal);
            overlay.querySelectorAll("[data-mm-tab]").forEach((btn) => btn.addEventListener("click", () => switchModalTab(btn.dataset.mmTab)));

            document.getElementById("mmLocalFilesInput").addEventListener("change", (e) => {
                const added = managerInstance.addLocalFiles(e.target.files, { country: document.getElementById("mmManualCountry").value, genre: document.getElementById("mmManualGenre").value, difficulty: "Unassigned" });
                refreshAllModalViews(); setModalStatus(added.length > 0 ? `Đã thêm & lưu ${added.length} bài từ máy!` : "Không chọn được file audio hợp lệ."); e.target.value = "";
            });
            document.getElementById("mmAutoDetectBtn").addEventListener("click", () => {
                const title = document.getElementById("mmManualTitle").value.trim(), artist = document.getElementById("mmManualArtist").value.trim(), yearVal = document.getElementById("mmManualYear").value.trim();
                const detected = autoClassifySong({ title, artist, releaseYear: yearVal ? Number(yearVal) : null }, document.getElementById("mmManualCountry").value);
                document.getElementById("mmManualGenre").value = detected.genre;
                const cEl = document.getElementById("mmManualCountry"); if (Array.from(cEl.options).some((o) => o.value === detected.country)) cEl.value = detected.country;
                if (yearVal) document.getElementById("mmManualEra").value = detected.era;
                setModalStatus(`Đã nhận diện: ${GENRE_LABELS[detected.genre]} • ${detected.country} • ${yearVal ? detected.era : document.getElementById("mmManualEra").value}`);
            });
            document.getElementById("mmManualYear").addEventListener("input", (e) => { const y = Number(e.target.value); if (y >= 1900 && y <= 2035) document.getElementById("mmManualEra").value = mapEraFromYear(y); });
            document.getElementById("mmManualForm").addEventListener("submit", (e) => {
                e.preventDefault();
                const title = document.getElementById("mmManualTitle").value.trim(), artist = document.getElementById("mmManualArtist").value.trim();
                const url = document.getElementById("mmManualUrl").value.trim(), yearVal = document.getElementById("mmManualYear").value.trim(), ytId = extractYoutubeId(url);
                const res = managerInstance.addSong({ title, artist, genre: document.getElementById("mmManualGenre").value, country: document.getElementById("mmManualCountry").value, era: document.getElementById("mmManualEra").value, releaseYear: yearVal ? Number(yearVal) : null, difficulty: document.getElementById("mmManualDiff").value, youtubeId: ytId || undefined, previewUrl: ytId ? "" : url });
                if (res.ok) { ["mmManualTitle", "mmManualArtist", "mmManualUrl", "mmManualYear"].forEach((id) => { document.getElementById(id).value = ""; }); refreshAllModalViews(); setModalStatus(`Đã lưu "${res.song.title}" (${GENRE_LABELS[res.song.genre]} • ${res.song.country} • ${res.song.era})!`); }
                else setModalStatus(res.reason);
            });
            document.getElementById("mmResetBtn").addEventListener("click", () => { managerInstance.resetToDefaultList(); assignedRecentlyIds.clear(); selectedAssignIds.clear(); refreshAllModalViews(); setModalStatus("Đã đồng bộ lại theo baihat.js."); });
            document.getElementById("mmExportBtn").addEventListener("click", () => {
                const blob = new Blob([managerInstance.exportSongsFileCode()], { type: "application/javascript;charset=utf-8" });
                const url = URL.createObjectURL(blob), a = document.createElement("a"); a.href = url; a.download = "baihat.js"; a.click(); URL.revokeObjectURL(url);
                setModalStatus("Đã tải xuống baihat.js mới!");
            });
            document.getElementById("mmHydrateBtn").addEventListener("click", async (e) => {
                const btn = e.currentTarget, pending = managerInstance.getUnresolvedSeeds();
                if (pending.length === 0) { setModalStatus("Toàn bộ bài trong baihat.js đã nạp xong!"); return; }
                btn.disabled = true;
                for (let i = 0; i < pending.length; i++) { setModalStatus(`Đang tải: ${i + 1}/${pending.length}...`); try { await managerInstance.hydrateSeed(pending[i]); } catch { } await new Promise((r) => setTimeout(r, 900)); }
                btn.disabled = false; refreshAllModalViews(); setModalStatus("Đã nạp xong dữ liệu nhạc thật!");
            });
            document.getElementById("mmRefreshAllBtn").addEventListener("click", async (e) => {
                const btn = e.currentTarget; btn.disabled = true;
                const count = await managerInstance.refreshAllLinks((idx, total) => setModalStatus(`Đang làm mới link: ${idx}/${total}...`));
                btn.disabled = false; refreshAllModalViews(); setModalStatus(`Đã làm mới xong ${count} link nhạc!`);
            });
            document.getElementById("mmSearchForm").addEventListener("submit", async (e) => {
                e.preventDefault();
                const term = document.getElementById("mmSearchInput").value.trim(), country = document.getElementById("mmSearchCountry").value, box = document.getElementById("mmSearchResults");
                if (!term) return;
                box.innerHTML = `<div class="mm-empty">Đang tìm "${esc(term)}"...</div>`;
                try {
                    const results = await managerInstance.searchItunes({ term, country, limit: 12 });
                    if (results.length === 0) { box.innerHTML = '<div class="mm-empty">Không tìm thấy bài hát có link nghe thử.</div>'; return; }
                    box.innerHTML = "";
                    results.forEach((track) => {
                        const exists = managerInstance.isDuplicate(track), row = document.createElement("div"); row.className = "mm-item";
                        row.innerHTML =
                            `<div class="mm-item-left"><img class="mm-cover" src="${esc(track.artwork)}" alt="" />` +
                            `<div class="mm-meta"><div class="mm-title">${esc(track.title)}</div>` +
                            `<div class="mm-sub"><span>${esc(track.artist)}</span>${track.releaseYear ? `<span>• ${track.releaseYear}</span>` : ""}<span>• ${esc(track.rawGenre)}</span></div>` +
                            `<div class="mm-tags">` +
                            `<select class="mm-select mm-select-xs" data-g>${["pop", "ballad", "rap", "indie", "rnb"].map((g) => `<option value="${g}"${track.genre === g ? " selected" : ""}>${g.toUpperCase()}</option>`).join("")}</select>` +
                            `<select class="mm-select mm-select-xs" data-c>${["VN", "US", "GB", "KR", "JP", "SE", "AU", "FR"].map((c) => `<option value="${c}"${track.country === c ? " selected" : ""}>${c}</option>`).join("")}</select>` +
                            `<select class="mm-select mm-select-xs" data-e>${["classic", "2000s", "2010s", "2020s"].map((er) => `<option value="${er}"${track.era === er ? " selected" : ""}>${er}</option>`).join("")}</select>` +
                            `<select class="mm-select mm-select-xs" data-d>${diffOpts("Unassigned")}</select></div></div></div>` +
                            `<div class="mm-actions"><button type="button" class="mm-btn mm-btn-sm" data-mm-preview="${esc(track.previewUrl)}">▶</button><button type="button" class="mm-btn mm-btn-sm mm-btn-accent" data-mm-add${exists ? " disabled" : ""}>${exists ? "Đã có" : "+ Thêm"}</button></div>`;
                        row.querySelector("[data-mm-preview]").addEventListener("click", () => toggleModalPreview(track.previewUrl));
                        const addBtn = row.querySelector("[data-mm-add]");
                        addBtn.addEventListener("click", () => {
                            const g = row.querySelector("[data-g]").value, c = row.querySelector("[data-c]").value, er = row.querySelector("[data-e]").value, d = row.querySelector("[data-d]").value;
                            const res = managerInstance.addSong({ ...track, genre: g, country: c, era: er, difficulty: d });
                            if (res.ok) { addBtn.textContent = "Đã lưu"; addBtn.disabled = true; refreshTabCounts(); setModalStatus(`Đã tự lưu "${track.title}" (${GENRE_LABELS[g]} • ${c} • ${er} • ${DIFF_LABEL_MAP[d]})!`); }
                            else setModalStatus(res.reason);
                        });
                        box.appendChild(row);
                    });
                    refreshModalPreviewButtons();
                } catch (err) { box.innerHTML = `<div class="mm-empty">${esc(err.message)}</div>`; }
            });
            ["mmLibFilterText", "mmLibGroupBy", "mmLibFilterGenre", "mmLibFilterEra", "mmLibFilterCountry", "mmLibFilterDiff"].forEach((id) => {
                document.getElementById(id).addEventListener(id === "mmLibFilterText" ? "input" : "change", renderModalLibrary);
            });
            overlay.querySelectorAll(".mm-target-check").forEach((chk) => {
                chk.addEventListener("change", () => {
                    if (chk.checked) {
                        overlay.querySelectorAll(".mm-target-check").forEach((other) => { if (other !== chk) other.checked = false; });
                        assignTargetDiff = chk.value; updateTargetDiffUI();
                        if (selectedAssignIds.size > 0) { applyDifficultyToIds(Array.from(selectedAssignIds), chk.value); selectedAssignIds.clear(); renderAssignBoard(); }
                    } else { assignTargetDiff = ""; updateTargetDiffUI(); }
                });
            });
            ["mmAssignSearch", "mmAssignView", "mmAssignGenre", "mmAssignEra", "mmAssignCountry"].forEach((id) => {
                document.getElementById(id).addEventListener(id === "mmAssignSearch" ? "input" : "change", () => { if (id === "mmAssignView") assignedRecentlyIds.clear(); renderAssignBoard(); });
            });
            document.getElementById("mmSelectAllBtn").addEventListener("click", () => {
                const list = getFilteredAssignSongs();
                if (assignTargetDiff && list.length > 0) { applyDifficultyToIds(list.map((s) => s.id), assignTargetDiff); renderAssignBoard(); return; }
                list.forEach((s) => selectedAssignIds.add(s.id)); renderAssignBoard();
            });
            document.getElementById("mmClearSelBtn").addEventListener("click", () => { selectedAssignIds.clear(); renderAssignBoard(); });
            document.getElementById("mmRefreshAssignBtn").addEventListener("click", () => { assignedRecentlyIds.clear(); renderAssignBoard(); });
        }
        document.getElementById("musicManagerModal").classList.add("is-open");
        refreshTabCounts(); updateTargetDiffUI(); switchModalTab(initialTab || activeModalTab);
    }

    function closeModal() { if (previewAudio) { previewAudio.pause(); previewPlayingUrl = ""; } document.getElementById("musicManagerModal")?.classList.remove("is-open"); }
    function toggleModalPreview(url) {
        if (!previewAudio || !url) return;
        if (previewPlayingUrl === url && !previewAudio.paused) { previewAudio.pause(); previewPlayingUrl = ""; refreshModalPreviewButtons(); return; }
        previewPlayingUrl = url; previewAudio.src = url; previewAudio.play().catch(() => setModalStatus("Không phát được preview này.")); refreshModalPreviewButtons();
    }
    function refreshModalPreviewButtons() {
        const playing = previewAudio && !previewAudio.paused;
        document.querySelectorAll("[data-mm-preview]").forEach((btn) => { btn.textContent = playing && btn.dataset.mmPreview === previewPlayingUrl ? "■" : "▶"; });
    }
    function updateTargetDiffUI() {
        document.querySelectorAll(".mm-target-label").forEach((lbl) => { const act = lbl.dataset.diff === assignTargetDiff; lbl.classList.toggle("is-active", act); const inp = lbl.querySelector("input"); if (inp) inp.checked = act; });
        const hint = document.getElementById("mmAssignModeHint");
        if (!hint) return;
        hint.textContent = assignTargetDiff ? `Đang chọn: ${DIFF_LABEL_MAP[assignTargetDiff]} — tick vào bài hát nào là tự xếp ngay!` : selectedAssignIds.size > 0 ? `Đã chọn ${selectedAssignIds.size} bài — tick 1 ô độ khó để xếp hàng loạt!` : "Chưa chọn độ khó đích (bạn có thể tick chọn nhiều bài trước).";
    }
    function applyDifficultyToIds(ids, targetDiff) {
        if (!ids || ids.length === 0) return;
        const res = managerInstance.batchUpdateDifficulty(ids, targetDiff); if (res.count === 0) return;
        lastUndoSnapshot = res.previous; res.previous.forEach(({ id }) => assignedRecentlyIds.set(id, targetDiff));
        refreshTabCounts(); setModalStatus(`Đã xếp ${res.count} bài vào "${DIFF_LABEL_MAP[targetDiff] || targetDiff}" (đã tự lưu).`, true);
    }
    function getFilteredAssignSongs() {
        const view = document.getElementById("mmAssignView")?.value || "Unassigned", genre = document.getElementById("mmAssignGenre")?.value || "all";
        const era = document.getElementById("mmAssignEra")?.value || "any", country = document.getElementById("mmAssignCountry")?.value || "all";
        const q = normalizeText(document.getElementById("mmAssignSearch")?.value || "");
        return managerInstance.getAllSongs().filter((s) => {
            if (!(view === "all" || s.difficulty === view || (view === "Unassigned" && assignedRecentlyIds.has(s.id)))) return false;
            if (genre !== "all" && s.genre !== genre) return false;
            if (era !== "any" && s.era !== era) return false;
            if (!managerInstance._matchCountry(s.country, country)) return false;
            if (q && !normalizeText(s.title + " " + s.artist).includes(q)) return false;
            return true;
        });
    }
    function renderAssignBoard() {
        const listEl = document.getElementById("mmAssignList"); if (!listEl) return;
        const items = getFilteredAssignSongs(); listEl.innerHTML = ""; updateTargetDiffUI();
        if (items.length === 0) {
            const view = document.getElementById("mmAssignView")?.value || "Unassigned";
            listEl.innerHTML = view === "Unassigned" ? '<div class="mm-empty">🎉 Tất cả bài hát đều đã được xếp độ khó!</div>' : '<div class="mm-empty">Không có bài hát nào khớp bộ lọc.</div>';
            return;
        }
        items.forEach((song) => {
            const justAssigned = assignedRecentlyIds.has(song.id), isSelected = selectedAssignIds.has(song.id);
            const row = document.createElement("div"); row.className = `mm-item mm-row-clickable${isSelected ? " is-selected" : ""}${justAssigned ? " is-assigned" : ""}`;
            row.innerHTML =
                `<div class="mm-item-left"><label class="mm-check-wrap"><input type="checkbox" class="mm-song-check"${isSelected || justAssigned ? " checked" : ""} /></label>` +
                `${song.artwork ? `<img class="mm-cover" src="${esc(song.artwork)}" alt="" />` : `<div class="mm-cover">♪</div>`}` +
                `<div class="mm-meta"><div class="mm-title">${esc(song.title)}</div>` +
                `<div class="mm-sub"><span>${esc(song.artist)}</span>${song.releaseYear ? `<span>• ${song.releaseYear}</span>` : ""}</div>` +
                `<div class="mm-tags"><span class="mm-chip">${esc((GENRE_LABELS[song.genre] || song.genre).toUpperCase())}</span><span class="mm-chip">${esc(song.country)}</span><span class="mm-chip">${esc(song.era)}</span><span class="mm-chip mm-chip-diff-${esc(song.difficulty)}">${justAssigned ? "✓ → " : ""}${esc(DIFF_LABEL_MAP[song.difficulty] || song.difficulty)}</span></div></div></div>` +
                `<div class="mm-actions">${song.previewUrl ? `<button type="button" class="mm-btn mm-btn-sm" data-mm-preview="${esc(song.previewUrl)}">▶</button>` : `<span class="mm-chip">YT</span>`}</div>`;
            row.querySelector("[data-mm-preview]")?.addEventListener("click", (e) => { e.stopPropagation(); toggleModalPreview(song.previewUrl); });
            const handlePick = () => { if (assignTargetDiff) { applyDifficultyToIds([song.id], assignTargetDiff); selectedAssignIds.delete(song.id); } else { selectedAssignIds.has(song.id) ? selectedAssignIds.delete(song.id) : selectedAssignIds.add(song.id); } renderAssignBoard(); };
            row.querySelector(".mm-song-check").addEventListener("click", (e) => { e.stopPropagation(); handlePick(); });
            row.addEventListener("click", (e) => { if (!e.target.closest("button") && !e.target.closest("label")) handlePick(); });
            listEl.appendChild(row);
        });
        refreshModalPreviewButtons();
    }
    function createLibraryRow(song) {
        const row = document.createElement("div"); row.className = "mm-item";
        row.innerHTML =
            `<div class="mm-item-left">${song.artwork ? `<img class="mm-cover" src="${esc(song.artwork)}" alt="" />` : `<div class="mm-cover">♪</div>`}` +
            `<div class="mm-meta"><div class="mm-title">${esc(song.title)}</div>` +
            `<div class="mm-sub"><span>${esc(song.artist)}</span>${song.releaseYear ? `<span>• ${song.releaseYear}</span>` : ""}</div>` +
            `<div class="mm-tags">` +
            `<select class="mm-select mm-select-xs" data-field="genre">${["pop", "ballad", "rap", "indie", "rnb"].map((g) => `<option value="${g}"${song.genre === g ? " selected" : ""}>${g.toUpperCase()}</option>`).join("")}</select>` +
            `<select class="mm-select mm-select-xs" data-field="country">${["VN", "US", "GB", "KR", "JP", "SE", "AU", "FR", "CA"].map((c) => `<option value="${c}"${song.country === c ? " selected" : ""}>${c}</option>`).join("")}</select>` +
            `<select class="mm-select mm-select-xs" data-field="era">${["classic", "2000s", "2010s", "2020s"].map((er) => `<option value="${er}"${song.era === er ? " selected" : ""}>${er}</option>`).join("")}</select>` +
            `<select class="mm-select mm-select-xs" data-field="difficulty">${diffOpts(song.difficulty)}</select></div></div></div>` +
            `<div class="mm-actions">${song.previewUrl ? `<button type="button" class="mm-btn mm-btn-sm" data-mm-preview="${esc(song.previewUrl)}">▶</button>` : `<span class="mm-chip">YT</span>`}<button type="button" class="mm-btn mm-btn-sm mm-btn-danger" data-mm-del>Xóa</button></div>`;
        row.querySelector("[data-mm-preview]")?.addEventListener("click", () => toggleModalPreview(song.previewUrl));
        row.querySelector("[data-mm-del]").addEventListener("click", () => { managerInstance.removeSong(song.id); refreshAllModalViews(); setModalStatus(`Đã xóa "${song.title}".`); });
        row.querySelectorAll("[data-field]").forEach((sel) => {
            sel.addEventListener("change", () => { managerInstance.updateSong(song.id, { [sel.dataset.field]: sel.value }); refreshTabCounts(); setModalStatus(`Đã cập nhật & tự lưu "${song.title}".`); if (sel.dataset.field === document.getElementById("mmLibGroupBy")?.value) renderModalLibrary(); });
        });
        return row;
    }
    function renderModalLibrary() {
        const listEl = document.getElementById("mmLibraryList"); if (!listEl) return; refreshTabCounts();
        const genre = document.getElementById("mmLibFilterGenre").value, era = document.getElementById("mmLibFilterEra").value;
        const country = document.getElementById("mmLibFilterCountry").value, difficulty = document.getElementById("mmLibFilterDiff").value;
        const search = document.getElementById("mmLibFilterText").value, groupBy = document.getElementById("mmLibGroupBy").value;
        const filtered = managerInstance.filterSongs({ genre, era, country, difficulty, search });
        const unresolved = managerInstance.getUnresolvedSeeds().filter((seed) => !search.trim() && (genre === "all" || seed.genre === genre) && (era === "any" || seed.era === era) && (difficulty === "all" || normalizeDifficulty(seed.difficulty, "Unassigned") === difficulty) && managerInstance._matchCountry(seed.country, country));
        listEl.innerHTML = "";
        if (filtered.length === 0 && unresolved.length === 0) { listEl.innerHTML = '<div class="mm-empty">Chưa có bài hát nào khớp bộ lọc.</div>'; return; }
        if (groupBy === "none") filtered.forEach((s) => listEl.appendChild(createLibraryRow(s)));
        else {
            const orderMap = { genre: ["pop", "ballad", "rap", "indie", "rnb"], era: ["2020s", "2010s", "2000s", "classic"], difficulty: ["Unassigned", "Easy", "Medium", "Hard", "Expert", "Impossible"] };
            const labelFor = (k) => groupBy === "genre" ? (GENRE_LABELS[k] || k) : groupBy === "era" ? (ERA_LABELS[k] || k) : groupBy === "country" ? (COUNTRY_LABELS[k] || k) : groupBy === "difficulty" ? (DIFF_LABEL_MAP[k] || k) : k;
            const buckets = new Map(); filtered.forEach((s) => { const k = s[groupBy] || "Khác"; if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(s); });
            const preset = orderMap[groupBy] || [];
            Array.from(buckets.keys()).sort((a, b) => { const ia = preset.indexOf(a), ib = preset.indexOf(b); return ia !== -1 && ib !== -1 ? ia - ib : ia !== -1 ? -1 : ib !== -1 ? 1 : String(a).localeCompare(String(b), "vi"); })
                .forEach((k) => { const g = buckets.get(k), hdr = document.createElement("div"); hdr.className = "mm-group-header"; hdr.innerHTML = `<span>${esc(labelFor(k))}</span><span class="mm-group-count">${g.length} bài</span>`; listEl.appendChild(hdr); g.forEach((s) => listEl.appendChild(createLibraryRow(s))); });
        }
        if (unresolved.length > 0) {
            const hdr = document.createElement("div"); hdr.className = "mm-group-header"; hdr.innerHTML = `<span>Chờ nạp từ baihat.js</span><span class="mm-group-count">${unresolved.length} bài</span>`; listEl.appendChild(hdr);
            unresolved.forEach((seed) => {
                const row = document.createElement("div"); row.className = "mm-item";
                row.innerHTML = `<div class="mm-item-left"><div class="mm-cover">♪</div><div class="mm-meta"><div class="mm-title">${esc(seed.term)}</div><div class="mm-sub">${esc(seed.genre)} • ${esc(seed.country)} • ${esc(seed.era)} • Chờ nạp</div></div></div><div class="mm-actions"><button type="button" class="mm-btn mm-btn-sm mm-btn-accent" data-mm-hyd>Nạp</button><button type="button" class="mm-btn mm-btn-sm mm-btn-danger" data-mm-dels>Xóa</button></div>`;
                row.querySelector("[data-mm-hyd]").addEventListener("click", async (e) => { e.target.disabled = true; await managerInstance.hydrateSeed(seed); refreshAllModalViews(); });
                row.querySelector("[data-mm-dels]").addEventListener("click", () => { managerInstance.removeUnresolvedSeed(seed.seedKey); refreshAllModalViews(); });
                listEl.appendChild(row);
            });
        }
        refreshModalPreviewButtons();
    }

    global.MusicManager = MusicManager;
    global.MusicPlayer = MusicPlayer;
    global.musicManager = managerInstance;
    global.musicPlayer = playerInstance;
    global.openMusicManagerModal = openMusicManagerModal;
})(window);
