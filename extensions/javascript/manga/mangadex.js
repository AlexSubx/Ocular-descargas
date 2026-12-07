const mangayomiSources = [{
  "name": "MangaDex",
  "lang": "all",
  "baseUrl": "https://mangadex.org",
  "apiUrl": "https://api.mangadex.org",
  "iconUrl": "https://mangadex.org/favicon.ico",
  "typeSource": "single",
  "itemType": 0,
  "isNsfw": false,
  "version": "1.1.0",
  "dateFormat": "",
  "dateFormatLocale": "",
  "pkgPath": "manga/mangadex.js"
}];

// Extensión de ejemplo de Ocular: usa la API pública y oficial de MangaDex
// (https://api.mangadex.org/docs/). Formato compatible con Mangayomi.
class DefaultExtension extends MProvider {
  constructor() {
    super();
    this.client = new Client();
  }

  get api() { return "https://api.mangadex.org"; }

  // MangaDex pide que las apps no se hagan pasar por un navegador.
  get h() { return { "User-Agent": "Ocular (+https://github.com/AlexSubx/Ocular-descargas)" }; }

  lang() { return new SharedPreferences().get("lang") || "es"; }

  ratings() {
    const r = ["contentRating[]=safe", "contentRating[]=suggestive"];
    if (new SharedPreferences().get("adult")) r.push("contentRating[]=erotica", "contentRating[]=pornographic");
    return r.join("&");
  }

  getHeaders(url) { return { "Referer": "https://mangadex.org/", ...this.h }; }

  async list(order, page, title) {
    const limit = 24;
    const q = [
      `limit=${limit}`,
      `offset=${(page - 1) * limit}`,
      "includes[]=cover_art",
      `availableTranslatedLanguage[]=${this.lang()}`,
      this.ratings(),
      order,
    ];
    if (title) q.push("title=" + encodeURIComponent(title));
    const res = await this.client.get(`${this.api}/manga?${q.join("&")}`, this.h);
    const j = JSON.parse(res.body);
    const list = (j.data || []).map(m => ({
      name: this.title(m.attributes),
      link: m.id,
      imageUrl: this.cover(m),
    }));
    return { list, hasNextPage: (j.offset || 0) + limit < (j.total || 0) };
  }

  title(a) {
    const t = a.title || {};
    const alt = (a.altTitles || []).find(x => x[this.lang()] || x[this.lang().split("-")[0]]);
    return t.en || t["ja-ro"] || Object.values(t)[0] || (alt && Object.values(alt)[0]) || "";
  }

  cover(m) {
    const c = (m.relationships || []).find(r => r.type === "cover_art");
    const f = c && c.attributes && c.attributes.fileName;
    return f ? `https://uploads.mangadex.org/covers/${m.id}/${f}.512.jpg` : "";
  }

  async getPopular(page) { return this.list("order[followedCount]=desc", page); }
  get supportsLatest() { return true; }
  async getLatestUpdates(page) { return this.list("order[latestUploadedChapter]=desc", page); }
  async search(query, page, filters) { return this.list("order[relevance]=desc", page, query); }

  async getDetail(url) {
    const id = url.substringAfterLast("/");
    const res = await this.client.get(`${this.api}/manga/${id}?includes[]=cover_art&includes[]=author&includes[]=artist`, this.h);
    const m = JSON.parse(res.body).data;
    const a = m.attributes;
    const desc = a.description || {};
    const people = type => (m.relationships || []).filter(r => r.type === type && r.attributes).map(r => r.attributes.name);
    const status = { ongoing: 0, completed: 1, hiatus: 2, cancelled: 3 }[a.status];
    const chapters = [];
    const limit = 500;
    for (let offset = 0; offset < 10000; offset += limit) {
      const q = [
        `limit=${limit}`, `offset=${offset}`, `translatedLanguage[]=${this.lang()}`,
        "order[volume]=desc", "order[chapter]=desc", "includes[]=scanlation_group", this.ratings(),
      ].join("&");
      const f = JSON.parse((await this.client.get(`${this.api}/manga/${id}/feed?${q}`, this.h)).body);
      for (const c of f.data || []) {
        const at = c.attributes;
        // Los capítulos con licencia oficial (p. ej. MANGA Plus) no están en MangaDex: solo
        // enlazan a la web oficial. Se dan como "external" para abrirlos allí.
        const external = !!at.externalUrl;
        if (!external && at.pages === 0) continue;
        const group = (c.relationships || []).find(r => r.type === "scanlation_group");
        const num = at.chapter ? `Cap. ${at.chapter}` : "Oneshot";
        chapters.push({
          name: at.title ? `${num} - ${at.title}` : num,
          url: external ? at.externalUrl : c.id,
          external,
          dateUpload: String(new Date(at.publishAt || at.createdAt).getTime()),
          scanlator: group && group.attributes ? group.attributes.name : "",
        });
      }
      if (offset + limit >= (f.total || 0)) break;
    }
    return {
      name: this.title(a),
      imageUrl: this.cover(m),
      description: desc[this.lang()] || desc[this.lang().split("-")[0]] || desc.en || "",
      author: [...new Set([...people("author"), ...people("artist")])].join(", "),
      genre: (a.tags || []).map(t => (t.attributes.name || {}).en).filter(Boolean),
      status: status === undefined ? 5 : status,
      webUrl: `https://mangadex.org/title/${id}`,
      chapters,
    };
  }

  async getPageList(url) {
    const id = url.substringAfterLast("/");
    const j = JSON.parse((await this.client.get(`${this.api}/at-home/server/${id}`, this.h)).body);
    const ch = j.chapter;
    const hq = new SharedPreferences().get("quality") !== "data-saver";
    const files = hq ? ch.data : ch.dataSaver;
    return files.map(f => `${j.baseUrl}/${hq ? "data" : "data-saver"}/${ch.hash}/${f}`);
  }

  getSourcePreferences() {
    return [
      {
        key: "lang",
        listPreference: {
          title: "Idioma de los capítulos",
          summary: "",
          valueIndex: 0,
          entries: ["Español (España)", "Español (Latinoamérica)", "English"],
          entryValues: ["es", "es-la", "en"],
        },
      },
      {
        key: "quality",
        listPreference: {
          title: "Calidad de las imágenes",
          summary: "",
          valueIndex: 0,
          entries: ["Original", "Ahorro de datos"],
          entryValues: ["data", "data-saver"],
        },
      },
      {
        key: "adult",
        switchPreferenceCompat: { title: "Mostrar contenido +18", summary: "", value: false },
      },
    ];
  }
}
