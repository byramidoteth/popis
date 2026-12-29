(() => {
  // src/lookup.js
  var CYRILLIC = {
    \u0430: "a",
    \u0431: "b",
    \u0432: "v",
    \u0433: "g",
    \u0434: "d",
    \u0453: "g",
    \u0452: "d",
    \u0435: "e",
    \u0436: "z",
    \u0437: "z",
    \u0455: "z",
    \u0438: "i",
    \u0439: "i",
    \u0458: "j",
    \u043A: "k",
    \u043B: "l",
    \u0459: "l",
    \u043C: "m",
    \u043D: "n",
    \u045A: "n",
    \u043E: "o",
    \u043F: "p",
    \u0440: "r",
    \u0441: "s",
    \u0442: "t",
    \u045C: "k",
    \u045B: "c",
    \u0443: "u",
    \u0444: "f",
    \u0445: "h",
    \u0446: "c",
    \u0447: "c",
    \u045F: "x",
    \u0448: "s",
    \u0449: "s",
    \u044A: "",
    \u044B: "i",
    \u044C: "",
    \u044D: "e",
    \u044E: "u",
    \u044F: "a"
  };
  var LATIN = { \u00EB: "e", \u00E7: "c", \u0161: "s", \u010D: "c", \u0107: "c", \u017E: "z", \u0111: "d", w: "v", q: "k" };
  var DIGRAPHS = [["sh", "s"], ["ch", "c"], ["zh", "z"], ["xh", "x"], ["nj", "n"], ["lj", "l"]];
  function fold(text) {
    let out = "";
    for (const ch of String(text ?? "").toLowerCase()) {
      if (ch in CYRILLIC) out += CYRILLIC[ch];
      else if (ch in LATIN) out += LATIN[ch];
      else out += ch;
    }
    for (const [from, to] of DIGRAPHS) out = out.split(from).join(to);
    return out.replace(/[jy]/g, "i").replace(/[^a-z0-9]+/g, " ").trim();
  }
  function normalizeCode(raw) {
    return String(raw ?? "").trim().toUpperCase();
  }
  function variants(key) {
    const out = [key];
    if (/^\d{12}$/.test(key)) out.push("0" + key);
    if (/^0\d{12}$/.test(key)) out.push(key.slice(1));
    return out;
  }
  function createIndex(rows) {
    const byKey = /* @__PURE__ */ new Map();
    const articles = rows.map(([code, name, unit, barcodes]) => {
      const article = { code: String(code), name: String(name), unit: String(unit || ""), barcodes: (barcodes || []).map(String) };
      for (const key of [article.code, ...article.barcodes]) {
        const normal = normalizeCode(key);
        if (normal && !byKey.has(normal)) byKey.set(normal, article);
      }
      const name_ = fold(article.name);
      return { article, name: name_, hay: [name_, fold(article.code), ...article.barcodes.map(fold)].join(" ") };
    });
    function find(raw) {
      const key = normalizeCode(raw);
      if (!key) return null;
      for (const candidate of variants(key)) {
        const hit = byKey.get(candidate);
        if (hit) return hit;
      }
      return null;
    }
    function search(query, limit = 20) {
      const folded = fold(query);
      if (folded.replace(/ /g, "").length < 2) return [];
      const words = folded.split(" ");
      const hits = [];
      for (const item of articles) {
        if (!words.every((w2) => item.hay.includes(w2))) continue;
        const rank = item.name.startsWith(words[0]) ? 0 : (" " + item.name).includes(" " + words[0]) ? 1 : 2;
        hits.push({ rank, item });
      }
      hits.sort((a2, b2) => a2.rank - b2.rank || a2.item.name.localeCompare(b2.item.name));
      return hits.slice(0, limit).map((h2) => h2.item.article);
    }
    return { size: articles.length, find, search };
  }

  // src/qty.js
  var MAX_QTY = 1e6;
  function parseQty(input) {
    const text = String(input ?? "").trim();
    if (!/^(\d+([.,]\d*)?|[.,]\d+)$/.test(text)) return null;
    const value = Math.round(Number(text.replace(",", ".")) * 1e3) / 1e3;
    if (!(value > 0) || value > MAX_QTY) return null;
    return value;
  }

  // src/store.js
  var PREFIX = "popis.";
  function createStore(storage) {
    return {
      get(key, fallback = null) {
        try {
          const raw = storage.getItem(PREFIX + key);
          return raw === null || raw === void 0 ? fallback : JSON.parse(raw);
        } catch (err) {
          return fallback;
        }
      },
      set(key, value) {
        try {
          storage.setItem(PREFIX + key, JSON.stringify(value));
          return true;
        } catch (err) {
          return false;
        }
      },
      remove(key) {
        try {
          storage.removeItem(PREFIX + key);
        } catch (err) {
        }
      }
    };
  }

  // src/api.js
  var KNOWN = ["bad_pin", "busy", "bad_request", "server"];
  var ApiError = class extends Error {
    constructor(code) {
      super(code);
      this.name = "ApiError";
      this.code = code;
    }
  };
  function createApi({ url, pin, fetchImpl, timeoutMs = 2e4 }) {
    const doFetch = fetchImpl || ((...args) => fetch(...args));
    const pinOf = typeof pin === "function" ? pin : () => pin;
    async function call(action, payload = {}) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response;
      try {
        response = await doFetch(url, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ action, pin: pinOf(), ...payload }),
          redirect: "follow",
          signal: controller.signal
        });
      } catch (err) {
        throw new ApiError("network");
      } finally {
        clearTimeout(timer);
      }
      if (!response.ok) throw new ApiError("server");
      let data;
      try {
        data = await response.json();
      } catch (err) {
        throw new ApiError("server");
      }
      if (!data || data.ok !== true) throw new ApiError(data && KNOWN.includes(data.error) ? data.error : "server");
      return data;
    }
    return { call };
  }

  // src/sync.js
  var BATCH = 50;
  var MAX_PULL_ROUNDS = 100;
  function newId() {
    const c2 = globalThis.crypto;
    if (c2 && typeof c2.randomUUID === "function") return c2.randomUUID();
    const bytes = new Uint8Array(16);
    if (c2 && typeof c2.getRandomValues === "function") c2.getRandomValues(bytes);
    else for (let i2 = 0; i2 < bytes.length; i2++) bytes[i2] = Math.floor(Math.random() * 256);
    return Date.now().toString(16) + "-" + Array.from(bytes, (b2) => b2.toString(16).padStart(2, "0")).join("");
  }
  function createSync({ api: api2, store: store2 }) {
    let queue = store2.get("queue", []);
    let refusedList = store2.get("refused", []);
    let rows = [];
    let storageFailed = false;
    let flushing = null;
    const listeners = [];
    const notify = () => listeners.forEach((fn) => fn());
    const persist = () => {
      const ok = store2.set("queue", queue) && store2.set("refused", refusedList);
      storageFailed = !ok;
    };
    function enqueue(draft) {
      const entry = { ...draft, id: newId() };
      queue = [...queue, entry];
      persist();
      notify();
      return entry;
    }
    async function sendAll() {
      let sent = 0;
      while (queue.length) {
        const batch = queue.slice(0, BATCH);
        const { results } = await api2.call("add", { entries: batch });
        const answered = new Map(results.map((r2) => [r2.id, r2]));
        const stillWaiting = [];
        for (const entry of queue) {
          const result = answered.get(entry.id);
          if (!result || !batch.includes(entry)) stillWaiting.push(entry);
          else if (result.error) refusedList = [...refusedList, entry];
          else sent += 1;
        }
        const progressed = stillWaiting.length < queue.length;
        queue = stillWaiting;
        persist();
        notify();
        if (!progressed) break;
      }
      return sent;
    }
    function flush() {
      if (!flushing) {
        flushing = sendAll().finally(() => {
          flushing = null;
        });
      }
      return flushing;
    }
    async function pull() {
      for (let round = 0; round < MAX_PULL_ROUNDS; round++) {
        const answer = await api2.call("entries", { after: rows.length });
        if (answer.total < rows.length) {
          rows = [];
          continue;
        }
        if (answer.rows.length) rows = rows.concat(answer.rows);
        if (rows.length >= answer.total || !answer.rows.length) break;
      }
      notify();
    }
    return {
      enqueue,
      flush,
      pull,
      pending: () => queue.slice(),
      refused: () => refusedList.slice(),
      clearRefused() {
        refusedList = [];
        persist();
        notify();
      },
      entries: () => rows,
      degraded: () => storageFailed,
      onChange(fn) {
        listeners.push(fn);
      }
    };
  }

  // node_modules/barcode-detector/dist/es/zxing-exported.js
  var e = [
    [
      "All",
      "*",
      "*",
      "     ",
      0,
      "All"
    ],
    [
      "AllReadable",
      "*",
      "r",
      "     ",
      0,
      "All Readable"
    ],
    [
      "AllCreatable",
      "*",
      "w",
      "     ",
      0,
      "All Creatable"
    ],
    [
      "AllLinear",
      "*",
      "l",
      "     ",
      0,
      "All Linear"
    ],
    [
      "AllMatrix",
      "*",
      "m",
      "     ",
      0,
      "All Matrix"
    ],
    [
      "AllGS1",
      "*",
      "G",
      "     ",
      0,
      "All GS1"
    ],
    [
      "AllRetail",
      "*",
      "R",
      "     ",
      0,
      "All Retail"
    ],
    [
      "AllIndustrial",
      "*",
      "I",
      "     ",
      0,
      "All Industrial"
    ],
    [
      "Codabar",
      "F",
      " ",
      "lrw  ",
      18,
      "Codabar"
    ],
    [
      "Code39",
      "A",
      " ",
      "lrw I",
      8,
      "Code 39"
    ],
    [
      "Code39Std",
      "A",
      "s",
      "lrw I",
      8,
      "Code 39 Standard"
    ],
    [
      "Code39Ext",
      "A",
      "e",
      "lr  I",
      9,
      "Code 39 Extended"
    ],
    [
      "Code32",
      "A",
      "2",
      "lr  I",
      129,
      "Code 32"
    ],
    [
      "PZN",
      "A",
      "p",
      "lr  I",
      52,
      "Pharmazentralnummer"
    ],
    [
      "Code93",
      "G",
      " ",
      "lrw I",
      25,
      "Code 93"
    ],
    [
      "Code128",
      "C",
      " ",
      "lrwGI",
      20,
      "Code 128"
    ],
    [
      "ITF",
      "I",
      " ",
      "lrw I",
      3,
      "ITF"
    ],
    [
      "ITF14",
      "I",
      "4",
      "lr  I",
      89,
      "ITF-14"
    ],
    [
      "DataBar",
      "e",
      " ",
      "lr GR",
      29,
      "DataBar"
    ],
    [
      "DataBarOmni",
      "e",
      "o",
      "lr GR",
      29,
      "DataBar Omni"
    ],
    [
      "DataBarStk",
      "e",
      "s",
      "lr GR",
      79,
      "DataBar Stacked"
    ],
    [
      "DataBarStkOmni",
      "e",
      "O",
      "lr GR",
      80,
      "DataBar Stacked Omni"
    ],
    [
      "DataBarLtd",
      "e",
      "l",
      "lr GR",
      30,
      "DataBar Limited"
    ],
    [
      "DataBarExp",
      "e",
      "e",
      "lr GR",
      31,
      "DataBar Expanded"
    ],
    [
      "DataBarExpStk",
      "e",
      "E",
      "lr GR",
      81,
      "DataBar Expanded Stacked"
    ],
    [
      "EANUPC",
      "E",
      " ",
      "lr  R",
      15,
      "EAN/UPC"
    ],
    [
      "EAN13",
      "E",
      "1",
      "lrw R",
      15,
      "EAN-13"
    ],
    [
      "EAN8",
      "E",
      "8",
      "lrw R",
      10,
      "EAN-8"
    ],
    [
      "EAN5",
      "E",
      "5",
      "l   R",
      12,
      "EAN-5"
    ],
    [
      "EAN2",
      "E",
      "2",
      "l   R",
      11,
      "EAN-2"
    ],
    [
      "ISBN",
      "E",
      "i",
      "lr  R",
      69,
      "ISBN"
    ],
    [
      "UPCA",
      "E",
      "a",
      "lrw R",
      34,
      "UPC-A"
    ],
    [
      "UPCE",
      "E",
      "e",
      "lrw R",
      37,
      "UPC-E"
    ],
    [
      "Telepen",
      "B",
      " ",
      "lr  I",
      32,
      "Telepen"
    ],
    [
      "TelepenAlpha",
      "B",
      "0",
      "lr  I",
      32,
      "Telepen Alpha"
    ],
    [
      "TelepenNumeric",
      "B",
      "1",
      "lr  I",
      87,
      "Telepen Numeric"
    ],
    [
      "OtherBarcode",
      "X",
      " ",
      " r   ",
      0,
      "Other barcode"
    ],
    [
      "DXFilmEdge",
      "X",
      "x",
      "lr   ",
      147,
      "DX Film Edge"
    ],
    [
      "PDF417",
      "L",
      " ",
      "mrw  ",
      55,
      "PDF417"
    ],
    [
      "CompactPDF417",
      "L",
      "c",
      "mr   ",
      56,
      "Compact PDF417"
    ],
    [
      "MicroPDF417",
      "L",
      "m",
      "mr   ",
      84,
      "MicroPDF417"
    ],
    [
      "Aztec",
      "z",
      " ",
      "mr G ",
      92,
      "Aztec"
    ],
    [
      "AztecCode",
      "z",
      "c",
      "mrwG ",
      92,
      "Aztec Code"
    ],
    [
      "AztecRune",
      "z",
      "r",
      "mr   ",
      128,
      "Aztec Rune"
    ],
    [
      "QRCode",
      "Q",
      " ",
      "mrwG ",
      58,
      "QR Code"
    ],
    [
      "QRCodeModel1",
      "Q",
      "1",
      "mr   ",
      0,
      "QR Code Model 1"
    ],
    [
      "QRCodeModel2",
      "Q",
      "2",
      "mr   ",
      58,
      "QR Code Model 2"
    ],
    [
      "MicroQRCode",
      "Q",
      "m",
      "mr   ",
      97,
      "Micro QR Code"
    ],
    [
      "RMQRCode",
      "Q",
      "r",
      "mr G ",
      145,
      "rMQR Code"
    ],
    [
      "DataMatrix",
      "d",
      " ",
      "mrwG ",
      71,
      "Data Matrix"
    ],
    [
      "MaxiCode",
      "U",
      " ",
      "mr   ",
      57,
      "MaxiCode"
    ]
  ];
  var t = {
    DataBarExpanded: "DataBarExp",
    DataBarLimited: "DataBarLtd",
    "Linear-Codes": "AllLinear",
    "Matrix-Codes": "AllMatrix",
    Any: "All",
    rMQRCode: "RMQRCode"
  };
  e.map((e2) => e2[5]), e.filter((e2) => e2[1] === "*").map((e2) => e2[0]), e.filter((e2) => e2[1] !== "*").map((e2) => e2[0]), e.filter((e2) => e2[2] === " ").map((e2) => e2[0]), e.filter((e2) => e2[3][0] === "l").map((e2) => e2[0]), e.filter((e2) => e2[3][0] === "m").map((e2) => e2[0]), e.filter((e2) => e2[3][1] === "r").map((e2) => e2[0]), e.filter((e2) => e2[3][2] === "w" || e2[4] !== 0).map((e2) => e2[0]), e.filter((e2) => e2[3][3] === "G").map((e2) => e2[0]), e.filter((e2) => e2[3][4] === "R").map((e2) => e2[0]), e.filter((e2) => e2[3][4] === "I").map((e2) => e2[0]);
  function n(e2) {
    var n2;
    return (n2 = t[e2]) == null ? e2 : n2;
  }
  function r(e2) {
    return e2.map(n).join(",");
  }
  var i = [
    "LocalAverage",
    "GlobalHistogram",
    "FixedThreshold",
    "BoolCast"
  ];
  function a(e2) {
    return i.indexOf(e2);
  }
  var o = /* @__PURE__ */ "Unknown.ASCII.ISO8859_1.ISO8859_2.ISO8859_3.ISO8859_4.ISO8859_5.ISO8859_6.ISO8859_7.ISO8859_8.ISO8859_9.ISO8859_10.ISO8859_11.ISO8859_13.ISO8859_14.ISO8859_15.ISO8859_16.Cp437.Cp1250.Cp1251.Cp1252.Cp1256.Shift_JIS.Big5.GB2312.GB18030.EUC_JP.EUC_KR.UTF16BE.UTF8.UTF16LE.UTF32BE.UTF32LE.BINARY".split(".");
  function s(e2) {
    return e2 === "UnicodeBig" ? o.indexOf("UTF16BE") : o.indexOf(e2);
  }
  var c = [
    "Text",
    "Binary",
    "Mixed",
    "GS1",
    "ISO15434",
    "UnknownECI"
  ];
  function l(e2) {
    return c[e2];
  }
  var u = [
    "Ignore",
    "Read",
    "Require"
  ];
  function d(e2) {
    return u.indexOf(e2);
  }
  var f = [
    "Plain",
    "ECI",
    "HRI",
    "Escaped",
    "Hex",
    "HexECI"
  ];
  function p(e2) {
    return f.indexOf(e2);
  }
  function m(e2, t2, n2) {
    return t2 in e2 ? Object.defineProperty(e2, t2, {
      value: n2,
      enumerable: true,
      configurable: true,
      writable: true
    }) : e2[t2] = n2, e2;
  }
  function h(e2) {
    for (var t2 = 1; t2 < arguments.length; t2++) {
      var n2 = arguments[t2] == null ? {} : arguments[t2], r2 = Object.keys(n2);
      typeof Object.getOwnPropertySymbols == "function" && (r2 = r2.concat(Object.getOwnPropertySymbols(n2).filter(function(e3) {
        return Object.getOwnPropertyDescriptor(n2, e3).enumerable;
      }))), r2.forEach(function(t3) {
        m(e2, t3, n2[t3]);
      });
    }
    return e2;
  }
  function g(e2, t2) {
    var n2 = Object.keys(e2);
    if (Object.getOwnPropertySymbols) {
      var r2 = Object.getOwnPropertySymbols(e2);
      t2 && (r2 = r2.filter(function(t3) {
        return Object.getOwnPropertyDescriptor(e2, t3).enumerable;
      })), n2.push.apply(n2, r2);
    }
    return n2;
  }
  function _(e2, t2) {
    return t2 = t2 == null ? {} : t2, Object.getOwnPropertyDescriptors ? Object.defineProperties(e2, Object.getOwnPropertyDescriptors(t2)) : g(Object(t2)).forEach(function(n2) {
      Object.defineProperty(e2, n2, Object.getOwnPropertyDescriptor(t2, n2));
    }), e2;
  }
  var v = {
    formats: [],
    tryHarder: true,
    tryRotate: true,
    tryInvert: true,
    tryDownscale: true,
    tryDenoise: false,
    binarizer: "LocalAverage",
    isPure: false,
    downscaleFactor: 3,
    downscaleThreshold: 500,
    minLineCount: 2,
    maxNumberOfSymbols: 255,
    validateOptionalChecksum: false,
    returnErrors: false,
    eanAddOnSymbol: "Ignore",
    textMode: "HRI",
    characterSet: "Unknown",
    tryCode39ExtendedMode: true
  };
  function ee(e2) {
    var t2;
    return _(h({}, e2), {
      formats: r(e2.formats),
      binarizer: a(e2.binarizer),
      eanAddOnSymbol: d(e2.eanAddOnSymbol),
      textMode: p(e2.textMode),
      characterSet: s(e2.characterSet),
      tryCode39ExtendedMode: (t2 = e2.tryCode39ExtendedMode) == null || t2
    });
  }
  function te(e2, t2, n2) {
    return t2 in e2 ? Object.defineProperty(e2, t2, {
      value: n2,
      enumerable: true,
      configurable: true,
      writable: true
    }) : e2[t2] = n2, e2;
  }
  function ne(e2) {
    for (var t2 = 1; t2 < arguments.length; t2++) {
      var n2 = arguments[t2] == null ? {} : arguments[t2], r2 = Object.keys(n2);
      typeof Object.getOwnPropertySymbols == "function" && (r2 = r2.concat(Object.getOwnPropertySymbols(n2).filter(function(e3) {
        return Object.getOwnPropertyDescriptor(n2, e3).enumerable;
      }))), r2.forEach(function(t3) {
        te(e2, t3, n2[t3]);
      });
    }
    return e2;
  }
  function re(e2, t2) {
    var n2 = Object.keys(e2);
    if (Object.getOwnPropertySymbols) {
      var r2 = Object.getOwnPropertySymbols(e2);
      t2 && (r2 = r2.filter(function(t3) {
        return Object.getOwnPropertyDescriptor(e2, t3).enumerable;
      })), n2.push.apply(n2, r2);
    }
    return n2;
  }
  function y(e2, t2) {
    return t2 = t2 == null ? {} : t2, Object.getOwnPropertyDescriptors ? Object.defineProperties(e2, Object.getOwnPropertyDescriptors(t2)) : re(Object(t2)).forEach(function(n2) {
      Object.defineProperty(e2, n2, Object.getOwnPropertyDescriptor(t2, n2));
    }), e2;
  }
  function b(e2) {
    return y(ne({}, e2), {
      orientation: e2.rotation,
      format: e2.format,
      symbology: e2.symbology,
      contentType: l(e2.contentType)
    });
  }
  var ie = {
    format: "QRCode",
    readerInit: false,
    forceSquareDataMatrix: false,
    ecLevel: "",
    scale: 1,
    sizeHint: 0,
    rotate: 0,
    invert: false,
    withHRT: false,
    withQuietZones: true,
    addHRT: false,
    addQuietZones: true,
    options: ""
  };
  function ae(e2, t2) {
    let n2 = e2.byteLength >> 2;
    for (let r2 = 0; r2 < n2; r2 += 1024) {
      let i2 = Math.min(r2 + 1024, n2);
      for (let n3 = r2; n3 < i2; n3++) {
        let r3 = n3 << 2;
        t2[n3] = 306 * e2[r3] + 601 * e2[r3 + 1] + 117 * e2[r3 + 2] + 512 >> 10;
      }
    }
  }
  function oe(e2, t2) {
    (t2 == null || t2 > e2.length) && (t2 = e2.length);
    for (var n2 = 0, r2 = Array(t2); n2 < t2; n2++) r2[n2] = e2[n2];
    return r2;
  }
  function se(e2) {
    if (Array.isArray(e2)) return e2;
  }
  function ce(e2, t2, n2) {
    return t2 in e2 ? Object.defineProperty(e2, t2, {
      value: n2,
      enumerable: true,
      configurable: true,
      writable: true
    }) : e2[t2] = n2, e2;
  }
  function le(e2, t2) {
    var n2 = e2 == null ? null : typeof Symbol < "u" && e2[Symbol.iterator] || e2["@@iterator"];
    if (n2 != null) {
      var r2 = [], i2 = true, a2 = false, o2, s2;
      try {
        for (n2 = n2.call(e2); !(i2 = (o2 = n2.next()).done) && (r2.push(o2.value), !(t2 && r2.length === t2)); i2 = true) ;
      } catch (e3) {
        a2 = true, s2 = e3;
      } finally {
        try {
          !i2 && n2.return != null && n2.return();
        } finally {
          if (a2) throw s2;
        }
      }
      return r2;
    }
  }
  function ue() {
    throw TypeError("Invalid attempt to destructure non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method.");
  }
  function x(e2) {
    for (var t2 = 1; t2 < arguments.length; t2++) {
      var n2 = arguments[t2] == null ? {} : arguments[t2], r2 = Object.keys(n2);
      typeof Object.getOwnPropertySymbols == "function" && (r2 = r2.concat(Object.getOwnPropertySymbols(n2).filter(function(e3) {
        return Object.getOwnPropertyDescriptor(n2, e3).enumerable;
      }))), r2.forEach(function(t3) {
        ce(e2, t3, n2[t3]);
      });
    }
    return e2;
  }
  function de(e2, t2) {
    return se(e2) || le(e2, t2) || fe(e2, t2) || ue();
  }
  function fe(e2, t2) {
    if (e2) {
      if (typeof e2 == "string") return oe(e2, t2);
      var n2 = Object.prototype.toString.call(e2).slice(8, -1);
      if (n2 === "Object" && e2.constructor && (n2 = e2.constructor.name), n2 === "Map" || n2 === "Set") return Array.from(e2);
      if (n2 === "Arguments" || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(n2)) return oe(e2, t2);
    }
  }
  var C = { locateFile: (e2, t2) => {
    let n2 = e2.match(/_(.+?)\.wasm$/);
    return n2 ? `https://fastly.jsdelivr.net/npm/zxing-wasm@3.1.9/dist/${n2[1]}/${e2}` : t2 + e2;
  } };
  var w = /* @__PURE__ */ new WeakMap();
  function me(e2, t2) {
    return Object.is(e2, t2) || Object.keys(e2).length === Object.keys(t2).length && Object.keys(e2).every((n2) => Object.prototype.hasOwnProperty.call(t2, n2) && e2[n2] === t2[n2]);
  }
  function T(e2) {
    let t2 = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : {}, n2 = t2.overrides, r2 = t2.equalityFn, i2 = r2 === void 0 ? me : r2, a2 = t2.fireImmediately, o2 = a2 !== void 0 && a2;
    var s2;
    let c2 = de((s2 = w.get(e2)) == null ? [C] : s2, 2), l2 = c2[0], u2 = c2[1], d2 = n2 == null ? l2 : n2, f2;
    if (o2) {
      if (u2 && (f2 = i2(l2, d2))) return u2;
      let t3 = e2(x({}, d2));
      return w.set(e2, [d2, t3]), t3;
    }
    (f2 == null ? i2(l2, d2) : f2) || w.set(e2, [d2]);
  }
  async function he(e2, t2) {
    let n2 = x({}, v, arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : v), r2 = await T(e2, { fireImmediately: true }), i2, a2 = ee(n2);
    if ("width" in t2 && "height" in t2 && "data" in t2) {
      let e3 = t2.width, n3 = t2.height, o2 = t2.data.buffer === r2.HEAPU8.buffer ? t2.data.slice() : t2.data, s2 = o2.byteLength / 4, c2 = r2._malloc(s2);
      if (!c2) throw Error(`Failed to allocate ${s2} bytes in WASM memory`);
      try {
        ae(o2, r2.HEAPU8.subarray(c2, c2 + s2)), i2 = r2.readBarcodesFromPixmap(c2, e3, n3, a2);
      } finally {
        r2._free(c2);
      }
    } else {
      let e3;
      if ("buffer" in t2) e3 = t2;
      else if ("byteLength" in t2) e3 = new Uint8Array(t2);
      else if ("size" in t2) {
        let n4 = typeof t2.arrayBuffer == "function" ? await t2.arrayBuffer() : await new Promise((e4, n5) => {
          let r3 = new FileReader();
          r3.onload = () => e4(r3.result), r3.onerror = () => n5(r3.error), r3.onabort = () => n5(new DOMException("File reading aborted", "AbortError")), r3.readAsArrayBuffer(t2);
        });
        e3 = new Uint8Array(n4);
      } else throw TypeError("Invalid input type");
      let n3 = r2._malloc(e3.byteLength);
      if (!n3) throw Error(`Failed to allocate ${e3.byteLength} bytes in WASM memory`);
      try {
        r2.HEAPU8.set(e3, n3), i2 = r2.readBarcodesFromImage(n3, e3.byteLength, a2);
      } finally {
        r2._free(n3);
      }
    }
    try {
      let e3 = [], t3 = i2.size();
      for (let n3 = 0; n3 < t3; ++n3) e3.push(b(i2.get(n3)));
      return e3;
    } finally {
      i2.delete();
    }
  }
  function D(e2, t2, n2) {
    return t2 in e2 ? Object.defineProperty(e2, t2, {
      value: n2,
      enumerable: true,
      configurable: true,
      writable: true
    }) : e2[t2] = n2, e2;
  }
  function ge(e2) {
    for (var t2 = 1; t2 < arguments.length; t2++) {
      var n2 = arguments[t2] == null ? {} : arguments[t2], r2 = Object.keys(n2);
      typeof Object.getOwnPropertySymbols == "function" && (r2 = r2.concat(Object.getOwnPropertySymbols(n2).filter(function(e3) {
        return Object.getOwnPropertyDescriptor(n2, e3).enumerable;
      }))), r2.forEach(function(t3) {
        D(e2, t3, n2[t3]);
      });
    }
    return e2;
  }
  function O(e2, t2) {
    var n2 = Object.keys(e2);
    if (Object.getOwnPropertySymbols) {
      var r2 = Object.getOwnPropertySymbols(e2);
      t2 && (r2 = r2.filter(function(t3) {
        return Object.getOwnPropertyDescriptor(e2, t3).enumerable;
      })), n2.push.apply(n2, r2);
    }
    return n2;
  }
  function k(e2, t2) {
    return t2 = t2 == null ? {} : t2, Object.getOwnPropertyDescriptors ? Object.defineProperties(e2, Object.getOwnPropertyDescriptors(t2)) : O(Object(t2)).forEach(function(n2) {
      Object.defineProperty(e2, n2, Object.getOwnPropertyDescriptor(t2, n2));
    }), e2;
  }
  k(ge({}, v), { formats: [...v.formats] });
  function _e(e2, t2, n2) {
    return t2 in e2 ? Object.defineProperty(e2, t2, {
      value: n2,
      enumerable: true,
      configurable: true,
      writable: true
    }) : e2[t2] = n2, e2;
  }
  function ve(e2) {
    for (var t2 = 1; t2 < arguments.length; t2++) {
      var n2 = arguments[t2] == null ? {} : arguments[t2], r2 = Object.keys(n2);
      typeof Object.getOwnPropertySymbols == "function" && (r2 = r2.concat(Object.getOwnPropertySymbols(n2).filter(function(e3) {
        return Object.getOwnPropertyDescriptor(n2, e3).enumerable;
      }))), r2.forEach(function(t3) {
        _e(e2, t3, n2[t3]);
      });
    }
    return e2;
  }
  ve({}, ie);
  function ye(e2, t2) {
    (t2 == null || t2 > e2.length) && (t2 = e2.length);
    for (var n2 = 0, r2 = Array(t2); n2 < t2; n2++) r2[n2] = e2[n2];
    return r2;
  }
  function A(e2) {
    if (Array.isArray(e2)) return e2;
  }
  function be(e2, t2, n2) {
    return t2 in e2 ? Object.defineProperty(e2, t2, {
      value: n2,
      enumerable: true,
      configurable: true,
      writable: true
    }) : e2[t2] = n2, e2;
  }
  function xe(e2) {
    if (typeof Symbol < "u" && e2[Symbol.iterator] != null || e2["@@iterator"] != null) return Array.from(e2);
  }
  function Se(e2, t2) {
    var n2 = e2 == null ? null : typeof Symbol < "u" && e2[Symbol.iterator] || e2["@@iterator"];
    if (n2 != null) {
      var r2 = [], i2 = true, a2 = false, o2, s2;
      try {
        for (n2 = n2.call(e2); !(i2 = (o2 = n2.next()).done) && (r2.push(o2.value), !(t2 && r2.length === t2)); i2 = true) ;
      } catch (e3) {
        a2 = true, s2 = e3;
      } finally {
        try {
          !i2 && n2.return != null && n2.return();
        } finally {
          if (a2) throw s2;
        }
      }
      return r2;
    }
  }
  function j() {
    throw TypeError("Invalid attempt to destructure non-iterable instance.\nIn order to be iterable, non-array objects must have a [Symbol.iterator]() method.");
  }
  function Ce(e2, t2) {
    return A(e2) || Se(e2, t2) || M(e2, t2) || j();
  }
  function we(e2) {
    return A(e2) || xe(e2) || M(e2) || j();
  }
  function M(e2, t2) {
    if (e2) {
      if (typeof e2 == "string") return ye(e2, t2);
      var n2 = Object.prototype.toString.call(e2).slice(8, -1);
      if (n2 === "Object" && e2.constructor && (n2 = e2.constructor.name), n2 === "Map" || n2 === "Set") return Array.from(e2);
      if (n2 === "Arguments" || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(n2)) return ye(e2, t2);
    }
  }
  async function N() {
    let e2 = arguments.length > 0 && arguments[0] !== void 0 ? arguments[0] : {};
    var t2, n2, r2 = e2, i2 = !!globalThis.window, a2 = !!globalThis.WorkerGlobalScope;
    (n2 = globalThis.process) != null && (t2 = n2.versions) != null && t2.node && globalThis.process;
    var o2 = (e3, t3) => {
      throw t3;
    }, s2 = void 0, c2 = "";
    function l2(e3) {
      return r2.locateFile ? r2.locateFile(e3, c2) : c2 + e3;
    }
    var u2, d2;
    if (i2 || a2 || typeof fetch == "function") {
      try {
        c2 = new URL(".", s2).href;
      } catch {
      }
      a2 && (d2 = (e3) => {
        var t3 = new XMLHttpRequest();
        return t3.open("GET", e3, false), t3.responseType = "arraybuffer", t3.send(null), new Uint8Array(t3.response);
      }), u2 = async (e3) => {
        var t3 = await fetch(e3, { credentials: "same-origin" });
        if (t3.ok) return t3.arrayBuffer();
        throw Error(t3.status + " : " + t3.url);
      };
    }
    console.log.bind(console);
    var f2 = console.error.bind(console), p2, m2 = false, h2;
    class g2 {
    }
    class _2 extends g2 {
      constructor(e3) {
        super(), this.excPtr = e3;
      }
    }
    function v2() {
      return yn.buffer;
    }
    function ee2() {
      var e3;
      if (!(x2 != null && (e3 = x2.buffer) != null && e3.resizable)) {
        var t3 = v2();
        x2 = new Int8Array(t3), yt = new Int16Array(t3), r2.HEAPU8 = B2 = new Uint8Array(t3), X = new Uint16Array(t3), bt = new Int32Array(t3), E = new Uint32Array(t3), gt = new Float32Array(t3), _t = new Float64Array(t3);
      }
    }
    function te2() {
      var e3 = r2.preRun;
      e3 && (typeof e3 == "function" && (e3 = [e3]), pe2.push(...e3)), de2(pe2);
    }
    function ne2() {
      Cn.sa();
    }
    function re2() {
      var e3 = r2.postRun;
      e3 && (typeof e3 == "function" && (e3 = [e3]), fe2.push(...e3)), de2(fe2);
    }
    function y2(e3) {
      var t3;
      throw (t3 = r2.onAbort) == null || t3.call(r2, e3), e3 = `Aborted(${e3})`, f2(e3), m2 = true, e3 += ". Build with -sASSERTIONS for more info.", new WebAssembly.RuntimeError(e3);
    }
    var b2;
    function ie2() {
      return l2("zxing_reader.wasm");
    }
    function ae2(e3) {
      if (e3 == b2 && p2) return new Uint8Array(p2);
      if (d2) return d2(e3);
      throw "both async and sync fetching of the wasm failed";
    }
    async function oe2(e3) {
      if (!p2) try {
        return await u2(e3);
      } catch {
      }
      return ae2(e3);
    }
    async function se2(e3, t3) {
      try {
        var n3 = await oe2(e3);
        return await WebAssembly.instantiate(n3, t3);
      } catch (e4) {
        f2(`failed to asynchronously prepare wasm: ${e4}`), y2(e4);
      }
    }
    async function ce2(e3, t3, n3) {
      if (!e3) try {
        var r3 = fetch(t3, { credentials: "same-origin" });
        return await WebAssembly.instantiateStreaming(r3, n3);
      } catch (e4) {
        f2(`wasm streaming compile failed: ${e4}`), f2("falling back to ArrayBuffer instantiation");
      }
      return se2(t3, n3);
    }
    function le2() {
      return { a: Sn };
    }
    class ue2 {
      constructor(e3) {
        be(this, "name", "ExitStatus"), this.message = `Program terminated with exit(${e3})`, this.status = e3;
      }
    }
    var x2, de2 = (e3) => {
      for (; e3.length > 0; ) e3.shift()(r2);
    }, fe2 = [], pe2 = [], S2 = true, C2 = (e3) => fn(e3), w2 = () => mn(), me2 = [], T2 = (e3) => {
      var t3 = me2[e3];
      return t3 || (me2[e3] = t3 = bn.get(e3)), t3;
    }, E;
    class he2 {
      set_type(e3) {
        E[this.ptr + 4 >> 2] = e3;
      }
      get_type() {
        return E[this.ptr + 4 >> 2];
      }
      set_destructor(e3) {
        E[this.ptr + 8 >> 2] = e3;
      }
      get_destructor() {
        return E[this.ptr + 8 >> 2];
      }
      set_caught(e3) {
        e3 = +!!e3, x2[this.ptr + 12] = e3;
      }
      get_caught() {
        return x2[this.ptr + 12] != 0;
      }
      set_rethrown(e3) {
        e3 = +!!e3, x2[this.ptr + 13] = e3;
      }
      get_rethrown() {
        return x2[this.ptr + 13] != 0;
      }
      init(e3, t3) {
        this.set_adjusted_ptr(0), this.set_type(e3), this.set_destructor(t3);
      }
      set_adjusted_ptr(e3) {
        E[this.ptr + 16 >> 2] = e3;
      }
      get_adjusted_ptr() {
        return E[this.ptr + 16 >> 2];
      }
      constructor(e3) {
        this.excPtr = e3, this.ptr = e3 - 24;
      }
    }
    var D2 = [], ge2 = 0, O2 = null, k2 = (e3) => dn(e3), _e2 = (e3) => {
      var t3 = O2 == null ? void 0 : O2.excPtr;
      if (!t3) return k2(0), 0;
      var n3 = new he2(t3);
      n3.set_adjusted_ptr(t3);
      var r3 = n3.get_type();
      if (!r3) return k2(0), t3;
      for (var i3 of e3) {
        if (!i3 || i3 === r3) break;
        var a3 = n3.ptr + 16;
        if (_n(i3, r3, a3)) return k2(i3), t3;
      }
      return k2(r3), t3;
    }, ve2 = (e3) => {
      throw e3;
    }, ye2 = (e3) => {
      throw e3;
    };
    function A2(e3) {
      return this.fromWireType(E[e3 >> 2]);
    }
    var xe2 = (e3) => {
      for (; e3.length; ) {
        var t3 = e3.pop();
        e3.pop()(t3);
      }
    }, Se2 = (e3) => pn(e3), j2 = {}, M2 = {}, N2 = {};
    class P2 extends Error {
      constructor(e3) {
        super(e3), this.name = "BindingError";
      }
    }
    var F2 = (e3) => {
      throw new P2(e3);
    }, I2 = {};
    function Te2(e3, t3) {
      let n3 = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : {};
      var r3 = t3.name;
      if (e3 || F2(`type "${r3}" must have a positive integer typeid pointer`), N2[e3]) {
        if (n3.ignoreDuplicateRegistrations) return;
        F2(`Cannot register type '${r3}' twice`);
      }
      if (N2[e3] = t3, delete I2[e3], M2[e3]) {
        var i3 = M2[e3];
        delete M2[e3], i3.forEach((e4) => e4());
      }
    }
    function L2(e3, t3) {
      return Te2(e3, t3, arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : {});
    }
    class Ee2 extends Error {
      constructor(e3) {
        super(e3), this.name = "InternalError";
      }
    }
    var R2 = (e3) => {
      throw new Ee2(e3);
    }, z2 = (e3, t3, n3) => {
      e3.forEach((e4) => I2[e4] = t3);
      function r3(t4) {
        var r4 = n3(t4);
        r4.length !== e3.length && R2("Mismatched type converter count");
        for (var i4 = 0; i4 < e3.length; ++i4) L2(e3[i4], r4[i4]);
      }
      var i3 = Array(t3.length), a3 = [], o3 = 0;
      for (let e4 of t3.entries()) {
        let t4 = Ce(e4, 2), n4 = t4[0], u3 = t4[1];
        if (N2[u3]) i3[n4] = N2[u3];
        else {
          var s3, c3, l3;
          a3.push(u3), ((l3 = (s3 = M2)[c3 = u3]) == null ? s3[c3] = [] : l3).push(() => {
            i3[n4] = N2[u3], ++o3, o3 === a3.length && r3(i3);
          });
        }
      }
      a3.length === 0 && r3(i3);
    }, B2, De2 = (e3, t3) => B2.fill(0, e3, e3 + t3), Oe2 = {}, V2 = (e3) => {
      var t3 = e3, n3 = e3 >= 1024 && e3 < 195912;
      if (n3) {
        var r3 = Oe2[t3];
        if (r3 != null) return r3;
      }
      for (var i3 = ""; ; ) {
        var a3 = B2[e3++];
        if (!a3) break;
        i3 += String.fromCharCode(a3);
      }
      return n3 && (Oe2[t3] = i3), i3;
    }, H2 = false, ke2 = () => {
    }, Ae2 = (e3) => {
      e3.smartPtr ? e3.smartPtrType.rawDestructor(e3.smartPtr) : e3.ptrType.registeredClass.rawDestructor(e3.ptr);
    }, je2 = (e3) => {
      --e3.count.value, e3.count.value === 0 && Ae2(e3);
    }, U2 = (e3) => globalThis.FinalizationRegistry ? (H2 = new FinalizationRegistry((e4) => {
      je2(e4.$$);
    }), U2 = (e4) => {
      var t3 = e4.$$;
      if (t3.smartPtr) {
        var n3 = { $$: t3 };
        H2.register(e4, n3, e4);
      }
      return e4;
    }, ke2 = (e4) => H2.unregister(e4), U2(e3)) : (U2 = (e4) => e4, e3), Me2 = [], Ne2 = (e3) => ({
      count: e3.count,
      deleteScheduled: e3.deleteScheduled,
      preservePointerOnDelete: e3.preservePointerOnDelete,
      ptr: e3.ptr,
      ptrType: e3.ptrType,
      smartPtr: e3.smartPtr,
      smartPtrType: e3.smartPtrType
    }), Pe2 = (e3) => {
      F2((function(e4) {
        return e4.$$.ptrType.registeredClass.name;
      })(e3) + " instance already deleted");
    };
    function W2() {
    }
    function Fe2(e3, t3, n3, r3, i3, a3, o3, s3) {
      this.name = e3, this.constructor = t3, this.instancePrototype = n3, this.rawDestructor = r3, this.baseClass = i3, this.getActualType = a3, this.upcast = o3, this.downcast = s3, this.pureVirtualFunctions = [];
    }
    var Ie2 = (e3) => {
      if (e3 === null) return "null";
      var t3 = typeof e3;
      return t3 === "object" || t3 === "array" || t3 === "function" ? e3.toString() : "" + e3;
    }, Le2 = (e3, t3, n3) => {
      for (; t3 !== n3; ) t3.upcast || F2(`Expected null or instance of ${n3.name}, got an instance of ${t3.name}`), e3 = t3.upcast(e3), t3 = t3.baseClass;
      return e3;
    };
    function Re2(e3, t3) {
      if (t3 === null) return this.isReference && F2(`null is not a valid ${this.name}`), 0;
      t3.$$ || F2(`Cannot pass "${Ie2(t3)}" as a ${this.name}`), t3.$$.ptr || F2(`Cannot pass deleted object as a pointer of type ${this.name}`);
      var n3 = t3.$$.ptrType.registeredClass;
      return Le2(t3.$$.ptr, n3, this.registeredClass);
    }
    var ze2 = [], G2 = [
      0,
      1,
      ,
      1,
      null,
      1,
      true,
      1,
      false,
      1
    ], K2 = {
      toValue: (e3) => (e3 || F2(`Cannot use deleted val. handle = ${e3}`), G2[e3]),
      toHandle: (e3) => {
        switch (e3) {
          case void 0:
            return 2;
          case null:
            return 4;
          case true:
            return 6;
          case false:
            return 8;
          default: {
            let t3 = ze2.pop() || G2.length;
            return G2[t3] = e3, G2[t3 + 1] = 1, t3;
          }
        }
      }
    };
    function Be2(e3, t3) {
      var n3;
      if (t3 === null) return this.isReference && F2(`null is not a valid ${this.name}`), this.isSmartPointer ? (n3 = this.rawConstructor(), e3 !== null && e3.push(this.rawDestructor, n3), n3) : 0;
      t3 && t3.$$ || F2(`Cannot pass "${Ie2(t3)}" as a ${this.name}`), t3.$$.ptr || F2(`Cannot pass deleted object as a pointer of type ${this.name}`), !this.isConst && t3.$$.ptrType.isConst && F2(`Cannot convert argument of type ${t3.$$.smartPtrType ? t3.$$.smartPtrType.name : t3.$$.ptrType.name} to parameter type ${this.name}`);
      var r3 = t3.$$.ptrType.registeredClass;
      if (n3 = Le2(t3.$$.ptr, r3, this.registeredClass), this.isSmartPointer) switch (t3.$$.smartPtr === void 0 && F2("Passing raw pointer to smart pointer is illegal"), this.sharingPolicy) {
        case 0:
          t3.$$.smartPtrType === this ? n3 = t3.$$.smartPtr : F2(`Cannot convert argument of type ${t3.$$.smartPtrType ? t3.$$.smartPtrType.name : t3.$$.ptrType.name} to parameter type ${this.name}`);
          break;
        case 1:
          n3 = t3.$$.smartPtr;
          break;
        case 2:
          if (t3.$$.smartPtrType === this) n3 = t3.$$.smartPtr;
          else {
            var i3 = t3.clone();
            n3 = this.rawShare(n3, K2.toHandle(() => i3.delete())), e3 !== null && e3.push(this.rawDestructor, n3);
          }
          break;
        default:
          F2("Unsupported sharing policy");
      }
      return n3;
    }
    var Ve2 = (e3, t3, n3) => {
      if (t3 === n3) return e3;
      if (n3.baseClass === void 0) return null;
      var r3 = Ve2(e3, t3, n3.baseClass);
      return r3 === null ? null : n3.downcast(r3);
    }, He2 = (e3, t3) => {
      for (t3 === void 0 && F2("ptr should not be undefined"); e3.baseClass; ) t3 = e3.upcast(t3), e3 = e3.baseClass;
      return t3;
    }, Ue2 = /* @__PURE__ */ new Map(), We2 = (e3, t3) => (t3 = He2(e3, t3), Ue2.get(t3)), q2 = (e3, t3) => (t3.ptrType && t3.ptr || R2("makeClassHandle requires ptr and ptrType"), !!t3.smartPtrType != !!t3.smartPtr && R2("Both smartPtrType and smartPtr must be specified"), t3.count = { value: 1 }, U2(Object.create(e3, { $$: {
      value: t3,
      writable: true
    } }))), Ge2 = {};
    function Ke2(e3) {
      var t3 = this.getPointee(e3);
      if (!t3) return this.destructor(e3), null;
      var n3 = We2(this.registeredClass, t3);
      if (n3 !== void 0) {
        if (n3.$$.count.value === 0) return n3.$$.ptr = t3, n3.$$.smartPtr = e3, n3.clone();
        var r3 = n3.clone();
        return this.destructor(e3), r3;
      }
      function i3() {
        return this.isSmartPointer ? q2(this.registeredClass.instancePrototype, {
          ptrType: this.pointeeType,
          ptr: t3,
          smartPtrType: this,
          smartPtr: e3
        }) : q2(this.registeredClass.instancePrototype, {
          ptrType: this,
          ptr: e3
        });
      }
      var a3 = Ge2[this.registeredClass.getActualType(t3)];
      if (!a3) return i3.call(this);
      var o3 = this.isConst ? a3.constPointerType : a3.pointerType, s3 = Ve2(t3, this.registeredClass, o3.registeredClass);
      return s3 === null ? i3.call(this) : this.isSmartPointer ? q2(o3.registeredClass.instancePrototype, {
        ptrType: o3,
        ptr: s3,
        smartPtrType: this,
        smartPtr: e3
      }) : q2(o3.registeredClass.instancePrototype, {
        ptrType: o3,
        ptr: s3
      });
    }
    function qe2(e3, t3) {
      if (t3 === null) return this.isReference && F2(`null is not a valid ${this.name}`), 0;
      t3.$$ || F2(`Cannot pass "${Ie2(t3)}" as a ${this.name}`), t3.$$.ptr || F2(`Cannot pass deleted object as a pointer of type ${this.name}`), t3.$$.ptrType.isConst && F2(`Cannot convert argument of type ${t3.$$.ptrType.name} to parameter type ${this.name}`);
      var n3 = t3.$$.ptrType.registeredClass;
      return Le2(t3.$$.ptr, n3, this.registeredClass);
    }
    function J2(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3, u3) {
      this.name = e3, this.registeredClass = t3, this.isReference = n3, this.isConst = r3, this.isSmartPointer = i3, this.pointeeType = a3, this.sharingPolicy = o3, this.rawGetPointee = s3, this.rawConstructor = c3, this.rawShare = l3, this.rawDestructor = u3, !i3 && t3.baseClass === void 0 ? this.toWireType = r3 ? Re2 : qe2 : (this.toWireType = Be2, i3 && (this.usesDestructor = true));
    }
    var Je2 = (e3, t3) => Object.defineProperty(t3, "name", { value: e3 }), Ye = {}, Xe = (e3, t3, n3) => (e3 = e3.replace(/p/g, "i"), (0, Ye[e3])(t3, ...n3)), Ze = function(e3, t3) {
      let n3 = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : [];
      return e3.includes("j") ? Xe(e3, t3, n3) : /* @__PURE__ */ (function(e4) {
        return e4;
      })(T2(t3)(...n3));
    }, Qe = (e3, t3) => function() {
      return Ze(e3, t3, [...arguments]);
    }, Y = (e3, t3) => {
      e3 = V2(e3);
      var n3 = (function() {
        return e3.includes("j") ? Qe(e3, t3) : T2(t3);
      })();
      return typeof n3 != "function" && F2(`unknown function pointer with signature ${e3}: ${t3}`), n3;
    }, $e = (e3, t3, n3) => {
      if (e3[t3].overloadTable === void 0) {
        var r3 = e3[t3];
        e3[t3] = function() {
          var r4 = [...arguments];
          return e3[t3].overloadTable[r4.length] || F2(`Function '${n3}' called with an invalid number of arguments (${r4.length}) - expects one of (${e3[t3].overloadTable})!`), e3[t3].overloadTable[r4.length].apply(this, r4);
        }, e3[t3].overloadTable = [], e3[t3].overloadTable[r3.argCount] = r3;
      }
    }, et = (e3, t3) => Object.prototype.hasOwnProperty.call(e3, t3), tt = (e3, t3, n3) => {
      et(r2, e3) ? ((n3 === void 0 || r2[e3].overloadTable !== void 0 && r2[e3].overloadTable[n3] !== void 0) && F2(`Cannot register public name '${e3}' twice`), $e(r2, e3, e3), r2[e3].overloadTable[n3] && F2(`Cannot register multiple overloads of a function with the same number of arguments (${n3})!`), r2[e3].overloadTable[n3] = t3) : (r2[e3] = t3, r2[e3].argCount = n3);
    }, nt = (e3) => {
      e3 = e3.replace(/[^a-zA-Z0-9_]/g, "$");
      var t3 = e3.charCodeAt(0);
      return t3 >= 48 && t3 <= 57 ? `_${e3}` : e3;
    }, rt = (e3, t3, n3) => {
      et(r2, e3) || R2("Replacing nonexistent public symbol"), r2[e3].overloadTable !== void 0 && n3 !== void 0 ? r2[e3].overloadTable[n3] = t3 : (r2[e3] = t3, r2[e3].argCount = n3);
    };
    class it extends Error {
    }
    var at = (e3) => {
      var t3 = on(e3), n3 = V2(t3);
      return cn(t3), n3;
    }, ot = (e3, t3) => {
      var n3 = [], r3 = {};
      throw t3.forEach(function e4(t4) {
        r3[t4] || N2[t4] || (I2[t4] ? I2[t4].forEach(e4) : (n3.push(t4), r3[t4] = true));
      }), new it(`${e3}: ` + n3.map(at).join([", "]));
    };
    function st(e3) {
      for (var t3 = 1; t3 < e3.length; ++t3) if (e3[t3] !== null && e3[t3].argStackAlloc) return true;
      return false;
    }
    var ct = {
      ftfd3: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3) {
        return function(e4, t4, o4) {
          var u3 = [], d3 = n3(r3, s3(u3, e4), c3(u3, t4), l3(u3, o4));
          return i3(u3), a3(d3);
        };
      },
      ftfd4: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3, u3) {
        return function(e4, t4, o4, d3) {
          var f3 = [], p3 = n3(r3, s3(f3, e4), c3(f3, t4), l3(f3, o4), u3(f3, d3));
          return i3(f3), a3(p3);
        };
      },
      ftfn0: function(e3, t3, n3, r3, i3, a3) {
        return function() {
          return a3(n3(r3));
        };
      },
      ftfn3: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3) {
        return function(e4, t4, i4) {
          return a3(n3(r3, s3(null, e4), c3(null, t4), l3(null, i4)));
        };
      },
      ftfn4: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3, u3) {
        return function(e4, t4, i4, o4) {
          return a3(n3(r3, s3(null, e4), c3(null, t4), l3(null, i4), u3(null, o4)));
        };
      },
      ftfs3: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3, u3, d3) {
        return function(e4, t4, i4) {
          var o4 = s3(), f3 = n3(r3, l3(null, e4), u3(null, t4), d3(null, i4));
          return c3(o4), a3(f3);
        };
      },
      ftfs4: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3, u3, d3, f3) {
        return function(e4, t4, i4, o4) {
          var p3 = s3(), m3 = n3(r3, l3(null, e4), u3(null, t4), d3(null, i4), f3(null, o4));
          return c3(p3), a3(m3);
        };
      },
      tffd1: function(e3, t3, n3, r3, i3, a3, o3, s3) {
        return function(e4) {
          var t4 = [];
          n3(r3, o3(t4, this), s3(t4, e4)), i3(t4);
        };
      },
      tffd2: function(e3, t3, n3, r3, i3, a3, o3, s3, c3) {
        return function(e4, t4) {
          var a4 = [];
          n3(r3, o3(a4, this), s3(a4, e4), c3(a4, t4)), i3(a4);
        };
      },
      tffn1: function(e3, t3, n3, r3, i3, a3, o3, s3) {
        return function(e4) {
          n3(r3, o3(null, this), s3(null, e4));
        };
      },
      tffn2: function(e3, t3, n3, r3, i3, a3, o3, s3, c3) {
        return function(e4, t4) {
          n3(r3, o3(null, this), s3(null, e4), c3(null, t4));
        };
      },
      tffs1: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3) {
        return function(e4) {
          var t4 = s3();
          n3(r3, o3(null, this), l3(null, e4)), c3(t4);
        };
      },
      tffs2: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3, u3) {
        return function(e4, t4) {
          var i4 = s3();
          n3(r3, o3(null, this), l3(null, e4), u3(null, t4)), c3(i4);
        };
      },
      ttfd1: function(e3, t3, n3, r3, i3, a3, o3, s3) {
        return function(e4) {
          var t4 = [], c3 = n3(r3, o3(t4, this), s3(t4, e4));
          return i3(t4), a3(c3);
        };
      },
      ttfd2: function(e3, t3, n3, r3, i3, a3, o3, s3, c3) {
        return function(e4, t4) {
          var l3 = [], u3 = n3(r3, o3(l3, this), s3(l3, e4), c3(l3, t4));
          return i3(l3), a3(u3);
        };
      },
      ttfn0: function(e3, t3, n3, r3, i3, a3, o3) {
        return function() {
          return a3(n3(r3, o3(null, this)));
        };
      },
      ttfn1: function(e3, t3, n3, r3, i3, a3, o3, s3) {
        return function(e4) {
          return a3(n3(r3, o3(null, this), s3(null, e4)));
        };
      },
      ttfn2: function(e3, t3, n3, r3, i3, a3, o3, s3, c3) {
        return function(e4, t4) {
          return a3(n3(r3, o3(null, this), s3(null, e4), c3(null, t4)));
        };
      },
      ttfs1: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3) {
        return function(e4) {
          var t4 = s3(), i4 = n3(r3, o3(null, this), l3(null, e4));
          return c3(t4), a3(i4);
        };
      },
      ttfs2: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3, u3) {
        return function(e4, t4) {
          var i4 = s3(), d3 = n3(r3, o3(null, this), l3(null, e4), u3(null, t4));
          return c3(i4), a3(d3);
        };
      }
    };
    function lt(e3) {
      for (var t3, n3 = 1; n3 < e3.length; ++n3) if ((t3 = e3[n3]) != null && t3.usesDestructor) return true;
      return false;
    }
    function ut(e3, t3, n3, r3, i3, a3) {
      var o3 = t3.length;
      o3 < 2 && F2("argTypes array size mismatch! Must at least get return value and receiver (this) types!");
      var s3 = t3[1] !== null && n3 !== null, c3 = lt(t3), l3 = st(t3), u3 = l3 && !a3 && !c3;
      l3 && !u3 && (c3 = true);
      var d3 = !t3[0].isVoid, f3 = o3 - 2, p3 = t3[0], m3 = t3[1], h3 = [
        e3,
        F2,
        r3,
        i3,
        xe2,
        p3.fromWireType.bind(p3),
        m3 == null ? void 0 : m3.toWireType.bind(m3)
      ];
      u3 && h3.push(w2, C2);
      for (var g3 = 2; g3 < o3; ++g3) {
        var _3 = t3[g3];
        h3.push(_3.toWireType.bind(_3));
      }
      return Je2(e3, (0, ct[`${s3 ? "t" : "f"}${d3 ? "t" : "f"}${a3 ? "t" : "f"}${u3 ? "s" : c3 ? "d" : "n"}${f3}`])(...h3));
    }
    var dt = (e3, t3) => {
      for (var n3 = [], r3 = 0; r3 < e3; r3++) n3.push(E[t3 + r3 * 4 >> 2]);
      return n3;
    }, ft = (e3) => {
      e3 = e3.trim();
      let t3 = e3.indexOf("(");
      return t3 === -1 ? e3 : e3.slice(0, t3);
    }, pt = [], mt = (e3) => {
      if (e3 > 9 && --G2[e3 + 1] === 0) {
        var t3 = G2[e3];
        G2[e3] = void 0;
        var n3 = pt[e3];
        n3 && (pt[e3] = void 0, n3(t3)), ze2.push(e3);
      }
    }, ht = {
      name: "emscripten::val",
      fromWireType: (e3) => {
        var t3 = K2.toValue(e3);
        return mt(e3), t3;
      },
      toWireType: (e3, t3) => K2.toHandle(t3),
      readValueFromPointer: A2
    }, gt, _t, vt = (e3, t3) => {
      switch (t3) {
        case 4:
          return function(e4) {
            return this.fromWireType(gt[e4 >> 2]);
          };
        case 8:
          return function(e4) {
            return this.fromWireType(_t[e4 >> 3]);
          };
        default:
          throw TypeError(`invalid float width (${t3}): ${e3}`);
      }
    }, yt, bt, X, xt = (e3, t3, n3) => {
      switch (t3) {
        case 1:
          return n3 ? (e4) => x2[e4] : (e4) => B2[e4];
        case 2:
          return n3 ? (e4) => yt[e4 >> 1] : (e4) => X[e4 >> 1];
        case 4:
          return n3 ? (e4) => bt[e4 >> 2] : (e4) => E[e4 >> 2];
        default:
          throw TypeError(`invalid integer width (${t3}): ${e3}`);
      }
    }, St = (e3, t3, n3) => {
      let r3 = (e4, t4) => {
        let n4 = 0;
        return {
          next() {
            if (n4 >= e4) return { done: true };
            let r4 = n4;
            return n4++, {
              value: t4(r4),
              done: false
            };
          },
          [Symbol.iterator]() {
            return this;
          }
        };
      };
      e3[Symbol.iterator] || (e3[Symbol.iterator] = function() {
        let e4 = this[t3]();
        return r3(e4, (e5) => this[n3](e5));
      });
    }, Ct = Object.assign({ optional: true }, ht), wt = globalThis.TextDecoder && new TextDecoder(), Tt = (e3, t3, n3, r3) => {
      var i3 = t3 + n3;
      if (r3) return i3;
      for (; e3[t3] && !(t3 >= i3); ) ++t3;
      return t3;
    }, Et = function(e3) {
      let t3 = arguments.length > 1 && arguments[1] !== void 0 ? arguments[1] : 0, n3 = arguments.length > 2 ? arguments[2] : void 0, r3 = arguments.length > 3 ? arguments[3] : void 0;
      var i3 = Tt(e3, t3, n3, r3);
      if (i3 - t3 > 16 && e3.buffer && wt) return wt.decode(e3.subarray(t3, i3));
      for (var a3 = ""; t3 < i3; ) {
        var o3 = e3[t3++];
        if (!(o3 & 128)) a3 += String.fromCharCode(o3);
        else {
          var s3 = e3[t3++] & 63;
          if ((o3 & 224) == 192) a3 += String.fromCharCode((o3 & 31) << 6 | s3);
          else {
            var c3 = e3[t3++] & 63;
            if (o3 = (o3 & 240) == 224 ? (o3 & 15) << 12 | s3 << 6 | c3 : (o3 & 7) << 18 | s3 << 12 | c3 << 6 | e3[t3++] & 63, o3 < 65536) a3 += String.fromCharCode(o3);
            else {
              var l3 = o3 - 65536;
              a3 += String.fromCharCode(55296 | l3 >> 10, 56320 | l3 & 1023);
            }
          }
        }
      }
      return a3;
    }, Dt = {}, Ot = (e3, t3, n3) => {
      var r3 = t3 == null && e3 >= 1024 && e3 < 195912;
      if (r3) {
        var i3 = Dt[e3];
        if (i3 != null) return i3;
      }
      return i3 = e3 ? Et(B2, e3, t3, n3) : "", r3 && (Dt[e3] = i3), i3;
    }, kt = (e3) => {
      for (var t3 = 0, n3 = 0; n3 < e3.length; ++n3) {
        var r3 = e3.codePointAt(n3);
        r3 <= 127 ? t3++ : r3 <= 2047 ? t3 += 2 : r3 <= 65535 ? t3 += 3 : (t3 += 4, n3++);
      }
      return t3;
    }, At = (e3, t3, n3, r3) => {
      if (!(r3 > 0)) return 0;
      for (var i3 = n3, a3 = n3 + r3 - 1, o3 = 0; o3 < e3.length; ++o3) {
        var s3 = e3.codePointAt(o3);
        if (s3 <= 127) {
          if (n3 >= a3) break;
          t3[n3++] = s3;
        } else if (s3 <= 2047) {
          if (n3 + 1 >= a3) break;
          t3[n3++] = 192 | s3 >> 6, t3[n3++] = 128 | s3 & 63;
        } else if (s3 <= 65535) {
          if (n3 + 2 >= a3) break;
          t3[n3++] = 224 | s3 >> 12, t3[n3++] = 128 | s3 >> 6 & 63, t3[n3++] = 128 | s3 & 63;
        } else {
          if (n3 + 3 >= a3) break;
          t3[n3++] = 240 | s3 >> 18, t3[n3++] = 128 | s3 >> 12 & 63, t3[n3++] = 128 | s3 >> 6 & 63, t3[n3++] = 128 | s3 & 63, o3++;
        }
      }
      return t3[n3] = 0, n3 - i3;
    }, jt = (e3, t3, n3) => At(e3, B2, t3, n3), Mt = globalThis.TextDecoder ? new TextDecoder("utf-16le") : void 0, Nt = (e3, t3, n3) => {
      var r3 = e3 >> 1, i3 = Tt(X, r3, Math.floor(t3 / 2), n3);
      if (i3 - r3 > 16 && Mt) return Mt.decode(X.subarray(r3, i3));
      for (var a3 = "", o3 = r3; o3 < i3; ++o3) {
        var s3 = X[o3];
        a3 += String.fromCharCode(s3);
      }
      return a3;
    }, Pt = (e3, t3, n3) => {
      for (var r3 = "", i3 = e3 >> 2, a3 = 0; !(a3 * 4 + 4 > t3); a3++) {
        var o3 = E[i3 + a3];
        if (!o3 && !n3) break;
        r3 += String.fromCodePoint(o3);
      }
      return r3;
    }, Ft = (e3) => e3.length * 2, It = (e3) => {
      for (var t3 = 0, n3 = 0; n3 < e3.length; ++n3) e3.codePointAt(n3) > 65535 && n3++, t3 += 4;
      return t3;
    }, Lt = function(e3, t3) {
      let n3 = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : 2147483647;
      if (n3 < 2) return 0;
      n3 -= 2;
      for (var r3 = t3, i3 = n3 < e3.length * 2 ? Math.floor(n3 / 2) : e3.length, a3 = 0; a3 < i3; ++a3) {
        var o3 = e3.charCodeAt(a3);
        yt[t3 >> 1] = o3, t3 += 2;
      }
      return yt[t3 >> 1] = 0, t3 - r3;
    }, Rt = function(e3, t3) {
      let n3 = arguments.length > 2 && arguments[2] !== void 0 ? arguments[2] : 2147483647;
      if (n3 < 4) return 0;
      for (var r3 = t3, i3 = r3 + n3 - 4, a3 = 0; a3 < e3.length; ++a3) {
        var o3 = e3.codePointAt(a3);
        if (o3 > 65535 && a3++, bt[t3 >> 2] = o3, t3 += 4, t3 + 4 > i3) break;
      }
      return bt[t3 >> 2] = 0, t3 - r3;
    }, zt = 0, Bt = [], Vt = (e3) => {
      var t3 = Bt.length;
      return Bt.push(e3), t3;
    }, Ht = (e3, t3, n3) => {
      var r3 = [], i3 = e3(r3, n3);
      return r3.length && (E[t3 >> 2] = K2.toHandle(r3)), i3;
    }, Ut = {
      "2t1": (e3, t3) => (n3, r3, i3, a3) => Ht(e3, i3, new (K2.toValue(n3))(t3(a3))),
      "3t1": (e3, t3) => (n3, r3, i3, a3) => Ht(e3, i3, t3(a3))
    }, Wt = (e3, t3) => {
      var n3 = N2[e3];
      return n3 === void 0 && F2(`${t3} has unknown type ${at(e3)}`), n3;
    }, Gt = (e3, t3) => {
      for (var n3 = Array(e3), r3 = 0; r3 < e3; ++r3) n3[r3] = Wt(E[t3 + r3 * 4 >> 2], `parameter ${r3}`);
      return n3;
    }, Kt = (e3) => K2.toValue(E[e3 >> 2]), qt = {}, Jt = (e3) => {
      var t3 = qt[e3];
      return t3 === void 0 ? V2(e3) : t3;
    }, Yt = (e3) => {
      if (e3 instanceof ue2 || e3 == "unwind") return h2;
      o2(0, e3);
    }, Xt = () => S2 || zt > 0, Zt = (e3) => {
      if (h2 = e3, !Xt()) {
        var t3;
        (t3 = r2.onExit) == null || t3.call(r2, e3), m2 = true;
      }
      o2(0, new ue2(e3));
    }, Qt = () => {
      if (!Xt()) try {
        an(h2);
      } catch (e3) {
        Yt(e3);
      }
    }, $t = function(e3) {
      var t3 = [...arguments].slice(1);
      if (!m2) try {
        return e3(...t3);
      } catch (e4) {
        Yt(e4);
      } finally {
        Qt();
      }
    }, Z = /* @__PURE__ */ new Map(), en = () => performance.now(), tn = (e3, t3) => Math.ceil(e3 / t3) * t3, nn = () => 2147483648, rn = (e3) => {
      var t3 = (e3 - yn.buffer.byteLength + 65535) / 65536 | 0;
      try {
        return yn.grow(t3), ee2(), 1;
      } catch {
      }
    }, an = (e3) => {
      h2 = e3, Zt(e3);
    };
    (() => {
      let e3 = W2.prototype;
      Object.assign(e3, {
        isAliasOf(e4) {
          if (!(this instanceof W2) || !(e4 instanceof W2)) return false;
          var t4 = this.$$.ptrType.registeredClass, n3 = this.$$.ptr;
          e4.$$ = e4.$$;
          for (var r3 = e4.$$.ptrType.registeredClass, i3 = e4.$$.ptr; t4.baseClass; ) n3 = t4.upcast(n3), t4 = t4.baseClass;
          for (; r3.baseClass; ) i3 = r3.upcast(i3), r3 = r3.baseClass;
          return t4 === r3 && n3 === i3;
        },
        clone() {
          if (this.$$.ptr || Pe2(this), this.$$.preservePointerOnDelete) return this.$$.count.value += 1, this;
          var e4 = U2(Object.create(Object.getPrototypeOf(this), { $$: { value: Ne2(this.$$) } }));
          return e4.$$.count.value += 1, e4.$$.deleteScheduled = false, e4;
        },
        delete() {
          this.$$.ptr || Pe2(this), this.$$.deleteScheduled && !this.$$.preservePointerOnDelete && F2("Object already scheduled for deletion"), ke2(this), je2(this.$$), this.$$.preservePointerOnDelete || (this.$$.smartPtr = void 0, this.$$.ptr = void 0);
        },
        isDeleted() {
          return !this.$$.ptr;
        },
        deleteLater() {
          return this.$$.ptr || Pe2(this), this.$$.deleteScheduled && !this.$$.preservePointerOnDelete && F2("Object already scheduled for deletion"), Me2.push(this), Me2.length, this.$$.deleteScheduled = true, this;
        }
      });
      let t3 = Symbol.dispose;
      t3 && (e3[t3] = e3.delete);
    })(), Object.assign(J2.prototype, {
      getPointee(e3) {
        return this.rawGetPointee && (e3 = this.rawGetPointee(e3)), e3;
      },
      destructor(e3) {
        var t3, n3;
        (t3 = (n3 = this).rawDestructor) == null || t3.call(n3, e3);
      },
      readValueFromPointer: A2,
      fromWireType: Ke2
    }), r2.noExitRuntime && (S2 = r2.noExitRuntime), r2.print && r2.print, r2.printErr && (f2 = r2.printErr), r2.wasmBinary && (p2 = r2.wasmBinary), r2.arguments && r2.arguments, r2.thisProgram && r2.thisProgram;
    var Q = r2.preInit;
    if (Q) for (typeof Q == "function" && (r2.preInit = Q = [Q]); Q.length > 0; ) Q.shift()();
    var on, sn, cn, ln, un, $2, dn, fn, pn, mn, hn, gn, _n, vn, yn, bn;
    function xn(e3) {
      on = e3.ta, sn = r2._malloc = e3.ua, cn = r2._free = e3.va, ln = e3.wa, un = e3.ya, $2 = e3.za, dn = e3.Aa, fn = e3.Ba, pn = e3.Ca, mn = e3.Da, hn = e3.Ea, gn = e3.Fa, _n = e3.Ga, vn = Ye.iiij = e3.Ha, yn = e3.ra, bn = e3.xa;
    }
    var Sn = {
      ba: (e3, t3) => T2(e3)(t3),
      t: (e3) => {
        var t3 = new he2(e3);
        return t3.get_caught() || (t3.set_caught(true), ge2--), t3.set_rethrown(false), D2.push(t3), ln(e3);
      },
      K: () => {
        $2(0, 0);
        var e3 = D2.pop();
        gn(e3.excPtr), O2 = null;
      },
      a: () => _e2([]),
      i: (e3) => _e2([e3]),
      m: (e3, t3) => _e2([e3, t3]),
      ga: () => {
        D2.length || y2("no exception to throw");
        var e3 = D2[D2.length - 1], t3 = e3.excPtr;
        e3.set_rethrown(true), e3.set_caught(false), ge2++, hn(t3), t3 = O2 = new _2(t3), ve2(t3);
      },
      s: (e3, t3, n3) => {
        new he2(e3).init(t3, n3), hn(e3), e3 = O2 = new _2(e3), ge2++, ve2(e3);
      },
      e: (e3) => {
        e3 = O2 == null ? O2 = new _2(e3) : O2, ye2(e3);
      },
      fa: () => y2(""),
      U: (e3) => {
        var t3 = j2[e3];
        delete j2[e3];
        let n3 = t3.rawConstructor, r3 = t3.rawDestructor, i3 = t3.valueSize, a3 = t3.isTrivial, o3 = t3.fields;
        var s3 = o3.map((e4) => e4.getterReturnTypeID).concat(o3.map((e4) => e4.setterArgumentTypeID));
        z2([e3], s3, (e4) => {
          var s4 = {};
          for (var c3 of o3.entries()) {
            let t4 = Ce(c3, 2), n4 = t4[0], r4 = t4[1], i4 = e4[n4], a4 = e4[n4 + o3.length], u3 = r4.getter, d3 = r4.getterContext, f3 = r4.setter, p3 = r4.setterContext;
            var l3 = !a4.usesDestructor && !a4.argStackAlloc ? (e5, t5) => f3(p3, e5, a4.toWireType(null, t5)) : (e5, t5) => {
              var n5 = [];
              f3(p3, e5, a4.toWireType(n5, t5)), xe2(n5);
            };
            s4[r4.fieldName] = {
              read: (e5) => i4.fromWireType(u3(d3, e5)),
              write: l3,
              optional: i4.optional
            };
          }
          return [{
            name: t3.name,
            fromWireType: (e5) => {
              var t4 = {};
              for (var n4 in s4) t4[n4] = s4[n4].read(e5);
              return r3(e5), t4;
            },
            toWireType: (e5, t4) => {
              for (var o4 in s4) if (!(o4 in t4) && !s4[o4].optional) throw TypeError(`Missing field: "${o4}"`);
              var c4;
              for (o4 in a3 && !e5 ? (c4 = Se2(i3), De2(c4, i3)) : (c4 = n3(), e5 && e5.push(r3, c4)), s4) s4[o4].write(c4, t4[o4]);
              return c4;
            },
            readValueFromPointer: A2,
            usesDestructor: !a3,
            argStackAlloc: a3
          }];
        });
      },
      X: () => {
      },
      ja: (e3, t3, n3, r3) => {
        t3 = V2(t3), L2(e3, {
          name: t3,
          fromWireType: function(e4) {
            return !!e4;
          },
          toWireType: function(e4, t4) {
            return t4 ? n3 : r3;
          },
          readValueFromPointer: function(e4) {
            return this.fromWireType(B2[e4]);
          }
        });
      },
      qa: (e3, t3, n3, r3, i3, a3, o3, s3, c3, l3, u3, d3, f3) => {
        u3 = V2(u3), a3 = Y(i3, a3), s3 && (s3 = Y(o3, s3)), l3 && (l3 = Y(c3, l3)), f3 = Y(d3, f3);
        var p3 = nt(u3);
        tt(p3, function() {
          ot(`Cannot construct ${u3} due to unbound types`, [r3]);
        }), z2([
          e3,
          t3,
          n3
        ], r3 ? [r3] : [], (t4) => {
          t4 = t4[0];
          var n4, i4;
          r3 ? (n4 = t4.registeredClass, i4 = n4.instancePrototype) : i4 = W2.prototype;
          var o4 = Je2(u3, function() {
            var e4 = [...arguments];
            if (Object.getPrototypeOf(this) !== c4) throw new P2(`Use 'new' to construct ${u3}`);
            if (d4.constructor_body === void 0) throw new P2(`${u3} has no accessible constructor`);
            var t5 = d4.constructor_body[e4.length];
            if (t5 === void 0) throw new P2(`Tried to invoke ctor of ${u3} with invalid number of parameters (${e4.length}) - expected (${Object.keys(d4.constructor_body).toString()}) parameters instead!`);
            return t5.apply(this, e4);
          }), c4 = Object.create(i4, { constructor: { value: o4 } });
          o4.prototype = c4;
          var d4 = new Fe2(u3, o4, c4, f3, n4, a3, s3, l3);
          if (d4.baseClass) {
            var m3;
            (m3 = d4.baseClass).__derivedClasses != null || (m3.__derivedClasses = []), d4.baseClass.__derivedClasses.push(d4);
          }
          var h3 = new J2(u3, d4, true, false, false), g3 = new J2(u3 + "*", d4, false, false, false), _3 = new J2(u3 + " const*", d4, false, true, false);
          return Ge2[e3] = {
            pointerType: g3,
            constPointerType: _3
          }, rt(p3, o4), [
            h3,
            g3,
            _3
          ];
        });
      },
      pa: (e3, t3, n3, r3, i3, a3) => {
        var o3 = dt(t3, n3);
        i3 = Y(r3, i3), z2([], [e3], (e4) => {
          e4 = e4[0];
          var n4 = `constructor ${e4.name}`;
          if (e4.registeredClass.constructor_body === void 0 && (e4.registeredClass.constructor_body = []), e4.registeredClass.constructor_body[t3 - 1] !== void 0) throw new P2(`Cannot register multiple constructors with identical number of parameters (${t3 - 1}) for class '${e4.name}'! Overload resolution is currently only performed using the parameter count, not actual type info!`);
          return e4.registeredClass.constructor_body[t3 - 1] = () => {
            ot(`Cannot construct ${e4.name} due to unbound types`, o3);
          }, z2([], o3, (r4) => (r4.splice(1, 0, null), e4.registeredClass.constructor_body[t3 - 1] = ut(n4, r4, null, i3, a3), [])), [];
        });
      },
      G: (e3, t3, n3, r3, i3, a3, o3, s3, c3) => {
        var l3 = dt(n3, r3);
        t3 = V2(t3), t3 = ft(t3), a3 = Y(i3, a3), z2([], [e3], (e4) => {
          e4 = e4[0];
          var r4 = `${e4.name}.${t3}`;
          t3.startsWith("@@") && (t3 = Symbol[t3.substring(2)]), s3 && e4.registeredClass.pureVirtualFunctions.push(t3);
          function i4() {
            ot(`Cannot call ${r4} due to unbound types`, l3);
          }
          var u3 = e4.registeredClass.instancePrototype, d3 = u3[t3];
          return d3 === void 0 || d3.overloadTable === void 0 && d3.className !== e4.name && d3.argCount === n3 - 2 ? (i4.argCount = n3 - 2, i4.className = e4.name, u3[t3] = i4) : ($e(u3, t3, r4), u3[t3].overloadTable[n3 - 2] = i4), z2([], l3, (i5) => {
            var s4 = ut(r4, i5, e4, a3, o3, c3);
            return u3[t3].overloadTable === void 0 ? (s4.argCount = n3 - 2, u3[t3] = s4) : u3[t3].overloadTable[n3 - 2] = s4, [];
          }), [];
        });
      },
      ha: (e3) => L2(e3, ht),
      R: (e3, t3, n3) => {
        t3 = V2(t3), L2(e3, {
          name: t3,
          fromWireType: (e4) => e4,
          toWireType: (e4, t4) => t4,
          readValueFromPointer: vt(t3, n3)
        });
      },
      S: (e3, t3, n3, r3, i3, a3, o3) => {
        var s3 = dt(t3, n3);
        e3 = V2(e3), e3 = ft(e3), i3 = Y(r3, i3), tt(e3, function() {
          ot(`Cannot call ${e3} due to unbound types`, s3);
        }, t3 - 1), z2([], s3, (n4) => {
          var r4 = [n4[0], null].concat(n4.slice(1));
          return rt(e3, ut(e3, r4, null, i3, a3, o3), t3 - 1), [];
        });
      },
      y: (e3, t3, n3, r3, i3) => {
        t3 = V2(t3);
        let a3 = r3 === 0, o3 = (e4) => e4;
        if (a3) {
          var s3 = 32 - 8 * n3;
          o3 = (e4) => e4 << s3 >>> s3, i3 = o3(i3);
        }
        L2(e3, {
          name: t3,
          fromWireType: o3,
          toWireType: (e4, t4) => t4,
          readValueFromPointer: xt(t3, n3, r3 !== 0)
        });
      },
      la: (e3, t3, n3, r3) => {
        n3 = V2(n3), r3 = V2(r3), z2([], [e3, t3], (e4) => (St(e4[0].registeredClass.instancePrototype, n3, r3), []));
      },
      u: (e3, t3, n3) => {
        var r3 = [
          Int8Array,
          Uint8Array,
          Int16Array,
          Uint16Array,
          Int32Array,
          Uint32Array,
          Float32Array,
          Float64Array,
          Uint8ClampedArray
        ][t3];
        function i3(e4) {
          var t4 = E[e4 >> 2], n4 = E[e4 + 4 >> 2];
          return new r3(x2.buffer, n4, t4);
        }
        n3 = V2(n3), L2(e3, {
          name: n3,
          fromWireType: i3,
          readValueFromPointer: i3
        }, { ignoreDuplicateRegistrations: true });
      },
      T: (e3) => {
        L2(e3, Ct);
      },
      ia: (e3, t3) => {
        t3 = V2(t3), L2(e3, {
          name: t3,
          fromWireType(e4) {
            var t4 = E[e4 >> 2], n3 = Ot(e4 + 4, t4, true);
            return cn(e4), n3;
          },
          toWireType(e4, t4) {
            t4 instanceof ArrayBuffer && (t4 = new Uint8Array(t4));
            var n3, r3 = typeof t4 == "string";
            r3 || ArrayBuffer.isView(t4) && t4.BYTES_PER_ELEMENT == 1 || F2("Cannot pass non-string to std::string"), n3 = r3 ? kt(t4) : t4.length;
            var i3 = sn(4 + n3 + 1), a3 = i3 + 4;
            return E[i3 >> 2] = n3, r3 ? jt(t4, a3, n3 + 1) : B2.set(t4, a3), i3;
          },
          readValueFromPointer: A2
        });
      },
      M: (e3, t3, n3) => {
        n3 = V2(n3);
        var r3, i3, a3;
        t3 === 2 ? (r3 = Nt, i3 = Lt, a3 = Ft) : (r3 = Pt, i3 = Rt, a3 = It), L2(e3, {
          name: n3,
          fromWireType: (e4) => {
            var n4 = E[e4 >> 2], i4 = r3(e4 + 4, n4 * t3, true);
            return cn(e4), i4;
          },
          toWireType: (e4, r4) => {
            typeof r4 != "string" && F2(`Cannot pass non-string to C++ string type ${n3}`);
            var o3 = a3(r4), s3 = sn(4 + o3 + t3);
            return E[s3 >> 2] = o3 / t3, i3(r4, s3 + 4, o3 + t3), s3;
          },
          readValueFromPointer: A2
        });
      },
      D: (e3, t3, n3, r3, i3, a3, o3, s3) => {
        j2[e3] = {
          name: V2(t3),
          rawConstructor: Y(n3, r3),
          rawDestructor: Y(i3, a3),
          valueSize: o3,
          isTrivial: !!s3,
          fields: []
        };
      },
      W: (e3, t3, n3, r3, i3, a3, o3, s3, c3, l3) => {
        j2[e3].fields.push({
          fieldName: V2(t3),
          getterReturnTypeID: n3,
          getter: Y(r3, i3),
          getterContext: a3,
          setterArgumentTypeID: o3,
          setter: Y(s3, c3),
          setterContext: l3
        });
      },
      ka: (e3, t3) => {
        t3 = V2(t3), L2(e3, {
          isVoid: true,
          name: t3,
          fromWireType: () => {
          },
          toWireType: () => {
          }
        });
      },
      ea: () => {
        S2 = false, zt = 0;
      },
      oa: (e3, t3, n3) => {
        var r3 = we(Gt(e3, t3)), i3 = r3[0], a3 = r3.slice(1), o3 = a3.map((e4) => e4 == ht ? Kt : e4.readValueFromPointer.bind(e4));
        e3--;
        var s3 = (0, Ut[`${n3}${i3.isVoid ? "f" : "t"}${e3}`])(...i3.isVoid ? o3 : [i3.toWireType.bind(i3), ...o3]);
        return Vt(Je2(`methodCaller<(${a3.map((e4) => e4.name)}) => ${i3.name}>`, s3));
      },
      ca: mt,
      C: (e3) => e3 ? (e3 = Jt(e3), K2.toHandle(globalThis[e3])) : K2.toHandle(globalThis),
      Q: (e3) => {
        e3 > 9 && (G2[e3 + 1] += 1);
      },
      na: (e3, t3, n3, r3, i3) => Bt[e3](t3, n3, r3, i3),
      ma: (e3) => {
        xe2(K2.toValue(e3)), mt(e3);
      },
      $: (e3, t3) => {
        if (Z.has(e3) && (clearTimeout(Z.get(e3)), Z.delete(e3)), !t3) return 0;
        var n3 = setTimeout(() => {
          Z.delete(e3), $t(un, e3, en());
        }, t3);
        return Z.set(e3, n3), 0;
      },
      aa: (e3) => {
        var t3 = B2.length;
        e3 >>>= 0;
        var n3 = nn();
        if (e3 > n3) return false;
        for (var r3 = 1; r3 <= 4; r3 *= 2) {
          var i3 = t3 * (1 + 0.2 / r3);
          if (i3 = Math.min(i3, e3 + 100663296), rn(Math.min(n3, tn(Math.max(e3, i3), 65536)))) return true;
        }
        return false;
      },
      _: function(e3, t3, n3) {
        var r3 = w2();
        try {
          return T2(e3)(t3, n3);
        } catch (e4) {
          if (C2(r3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      J: function(e3, t3, n3, r3, i3) {
        var a3 = w2();
        try {
          return T2(e3)(t3, n3, r3, i3);
        } catch (e4) {
          if (C2(a3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      O: function(e3, t3, n3, r3) {
        var i3 = w2();
        try {
          return T2(e3)(t3, n3, r3);
        } catch (e4) {
          if (C2(i3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      B: function(e3, t3, n3, r3, i3, a3) {
        var o3 = w2();
        try {
          return T2(e3)(t3, n3, r3, i3, a3);
        } catch (e4) {
          if (C2(o3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      b: function(e3, t3) {
        var n3 = w2();
        try {
          return T2(e3)(t3);
        } catch (e4) {
          if (C2(n3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      A: function(e3, t3, n3, r3) {
        var i3 = w2();
        try {
          return T2(e3)(t3, n3, r3);
        } catch (e4) {
          if (C2(i3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      h: function(e3, t3, n3) {
        var r3 = w2();
        try {
          return T2(e3)(t3, n3);
        } catch (e4) {
          if (C2(r3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      E: function(e3, t3, n3, r3, i3) {
        var a3 = w2();
        try {
          return T2(e3)(t3, n3, r3, i3);
        } catch (e4) {
          if (C2(a3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      g: function(e3, t3, n3, r3) {
        var i3 = w2();
        try {
          return T2(e3)(t3, n3, r3);
        } catch (e4) {
          if (C2(i3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      k: function(e3, t3, n3, r3, i3) {
        var a3 = w2();
        try {
          return T2(e3)(t3, n3, r3, i3);
        } catch (e4) {
          if (C2(a3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      n: function(e3, t3, n3, r3, i3, a3) {
        var o3 = w2();
        try {
          return T2(e3)(t3, n3, r3, i3, a3);
        } catch (e4) {
          if (C2(o3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      L: function(e3, t3, n3, r3, i3, a3, o3) {
        var s3 = w2();
        try {
          return T2(e3)(t3, n3, r3, i3, a3, o3);
        } catch (e4) {
          if (C2(s3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      P: function(e3, t3, n3, r3, i3, a3, o3) {
        var s3 = w2();
        try {
          return T2(e3)(t3, n3, r3, i3, a3, o3);
        } catch (e4) {
          if (C2(s3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      F: function(e3, t3, n3, r3, i3, a3, o3, s3) {
        var c3 = w2();
        try {
          return T2(e3)(t3, n3, r3, i3, a3, o3, s3);
        } catch (e4) {
          if (C2(c3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      z: function(e3, t3, n3, r3, i3, a3, o3, s3, c3) {
        var l3 = w2();
        try {
          return T2(e3)(t3, n3, r3, i3, a3, o3, s3, c3);
        } catch (e4) {
          if (C2(l3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      V: function(e3, t3, n3, r3, i3) {
        var a3 = w2();
        try {
          return vn(e3, t3, n3, r3, i3);
        } catch (e4) {
          if (C2(a3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      c: function(e3) {
        var t3 = w2();
        try {
          T2(e3)();
        } catch (e4) {
          if (C2(t3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      j: function(e3, t3) {
        var n3 = w2();
        try {
          T2(e3)(t3);
        } catch (e4) {
          if (C2(n3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      Y: function(e3, t3, n3) {
        var r3 = w2();
        try {
          T2(e3)(t3, n3);
        } catch (e4) {
          if (C2(r3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      d: function(e3, t3, n3) {
        var r3 = w2();
        try {
          T2(e3)(t3, n3);
        } catch (e4) {
          if (C2(r3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      N: function(e3, t3, n3, r3, i3, a3, o3, s3, c3) {
        var l3 = w2();
        try {
          T2(e3)(t3, n3, r3, i3, a3, o3, s3, c3);
        } catch (e4) {
          if (C2(l3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      H: function(e3, t3, n3, r3, i3) {
        var a3 = w2();
        try {
          T2(e3)(t3, n3, r3, i3);
        } catch (e4) {
          if (C2(a3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      f: function(e3, t3, n3, r3) {
        var i3 = w2();
        try {
          T2(e3)(t3, n3, r3);
        } catch (e4) {
          if (C2(i3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      I: function(e3, t3, n3, r3, i3, a3, o3) {
        var s3 = w2();
        try {
          T2(e3)(t3, n3, r3, i3, a3, o3);
        } catch (e4) {
          if (C2(s3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      l: function(e3, t3, n3, r3, i3) {
        var a3 = w2();
        try {
          T2(e3)(t3, n3, r3, i3);
        } catch (e4) {
          if (C2(a3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      Z: function(e3, t3, n3, r3, i3, a3, o3, s3) {
        var c3 = w2();
        try {
          T2(e3)(t3, n3, r3, i3, a3, o3, s3);
        } catch (e4) {
          if (C2(c3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      o: function(e3, t3, n3, r3, i3, a3) {
        var o3 = w2();
        try {
          T2(e3)(t3, n3, r3, i3, a3);
        } catch (e4) {
          if (C2(o3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      r: function(e3, t3, n3, r3, i3, a3, o3) {
        var s3 = w2();
        try {
          T2(e3)(t3, n3, r3, i3, a3, o3);
        } catch (e4) {
          if (C2(s3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      x: function(e3, t3, n3, r3, i3, a3, o3, s3) {
        var c3 = w2();
        try {
          T2(e3)(t3, n3, r3, i3, a3, o3, s3);
        } catch (e4) {
          if (C2(c3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      q: function(e3, t3, n3, r3, i3, a3, o3, s3, c3) {
        var l3 = w2();
        try {
          T2(e3)(t3, n3, r3, i3, a3, o3, s3, c3);
        } catch (e4) {
          if (C2(l3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      v: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3) {
        var u3 = w2();
        try {
          T2(e3)(t3, n3, r3, i3, a3, o3, s3, c3, l3);
        } catch (e4) {
          if (C2(u3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      p: function(e3, t3, n3, r3, i3, a3, o3, s3, c3, l3, u3) {
        var d3 = w2();
        try {
          T2(e3)(t3, n3, r3, i3, a3, o3, s3, c3, l3, u3);
        } catch (e4) {
          if (C2(d3), !(e4 instanceof g2)) throw e4;
          $2(1, 0);
        }
      },
      w: (e3) => e3,
      da: Zt
    }, Cn = await (async function() {
      function e3(e4) {
        return Cn = e4.exports, xn(Cn), ee2(), Cn;
      }
      var t3 = le2(), n3 = r2.instantiateWasm;
      if (n3) return new Promise((r3) => {
        n3(t3, (t4, n4) => {
          r3(e3(t4));
        });
      });
      b2 != null || (b2 = ie2());
      var i3 = await ce2(p2, b2, t3);
      return i3.module, e3(i3.instance);
    })();
    return await (async function() {
      var e3;
      te2();
      var t3 = r2.setStatus;
      t3 && (t3("Running..."), await new Promise((e4) => setTimeout(e4, 1)), setTimeout(t3, 1, "")), m2 || (ne2(), (e3 = r2.onRuntimeInitialized) == null || e3.call(r2), re2());
    })(), r2;
  }
  function P(e2) {
    return T(N, e2);
  }
  async function Te(e2, t2) {
    return he(N, e2, t2);
  }
  var Ee = [
    ["aztec", "Aztec"],
    ["aztec_code", "AztecCode"],
    ["aztec_rune", "AztecRune"],
    ["code_128", "Code128"],
    ["code_39", "Code39"],
    ["code_39_standard", "Code39Std"],
    ["code_39_extended", "Code39Ext"],
    ["code_32", "Code32"],
    ["pzn", "PZN"],
    ["code_93", "Code93"],
    ["codabar", "Codabar"],
    ["databar", "DataBar"],
    ["databar_omni", "DataBarOmni"],
    ["databar_stacked", "DataBarStk"],
    ["databar_stacked_omni", "DataBarStkOmni"],
    ["databar_expanded", "DataBarExp"],
    ["databar_expanded_stacked", "DataBarExpStk"],
    ["databar_limited", "DataBarLtd"],
    ["data_matrix", "DataMatrix"],
    ["dx_film_edge", "DXFilmEdge"],
    ["ean_13", "EAN13"],
    ["ean_upc", "EANUPC"],
    ["isbn", "ISBN"],
    ["ean_8", "EAN8"],
    ["itf", "ITF"],
    ["itf_14", "ITF14"],
    ["maxi_code", "MaxiCode"],
    ["micro_qr_code", "MicroQRCode"],
    ["pdf417", "PDF417"],
    ["compact_pdf417", "CompactPDF417"],
    ["micro_pdf417", "MicroPDF417"],
    ["qr_code", "QRCode"],
    ["qr_code_model_1", "QRCodeModel1"],
    ["qr_code_model_2", "QRCodeModel2"],
    ["rm_qr_code", "RMQRCode"],
    ["upc_a", "UPCA"],
    ["upc_e", "UPCE"],
    ["telepen", "Telepen"],
    ["telepen_alpha", "TelepenAlpha"],
    ["telepen_numeric", "TelepenNumeric"],
    ["other_barcode", "OtherBarcode"],
    ["linear_codes", "AllLinear"],
    ["matrix_codes", "AllMatrix"],
    ["gs1_codes", "AllGS1"],
    ["retail_codes", "AllRetail"],
    ["industrial_codes", "AllIndustrial"],
    ["any", "All"]
  ];
  var R = [...Ee, ["unknown"]].map((e2) => e2[0]);
  var z = new Map(Ee);
  function B(e2) {
    for (let [t2, n2] of z) if (e2 === n2) return t2;
    return "unknown";
  }
  function De(e2) {
    if (Oe(e2)) return {
      width: e2.naturalWidth,
      height: e2.naturalHeight
    };
    if (V(e2)) return {
      width: e2.width.baseVal.value,
      height: e2.height.baseVal.value
    };
    if (H(e2)) return {
      width: e2.videoWidth,
      height: e2.videoHeight
    };
    if (Ae(e2)) return {
      width: e2.width,
      height: e2.height
    };
    if (U(e2)) return {
      width: e2.displayWidth,
      height: e2.displayHeight
    };
    if (ke(e2) || je(e2)) return {
      width: e2.width,
      height: e2.height
    };
    throw TypeError("The provided value is not of type '(Blob or HTMLCanvasElement or HTMLImageElement or HTMLVideoElement or ImageBitmap or ImageData or OffscreenCanvas or SVGImageElement or VideoFrame)'.");
  }
  function Oe(e2) {
    try {
      var t2;
      return e2 instanceof (e2 == null || (t2 = e2.ownerDocument) == null || (t2 = t2.defaultView) == null ? void 0 : t2.HTMLImageElement);
    } catch {
      return false;
    }
  }
  function V(e2) {
    try {
      var t2;
      return e2 instanceof (e2 == null || (t2 = e2.ownerDocument) == null || (t2 = t2.defaultView) == null ? void 0 : t2.SVGImageElement);
    } catch {
      return false;
    }
  }
  function H(e2) {
    try {
      var t2;
      return e2 instanceof (e2 == null || (t2 = e2.ownerDocument) == null || (t2 = t2.defaultView) == null ? void 0 : t2.HTMLVideoElement);
    } catch {
      return false;
    }
  }
  function ke(e2) {
    try {
      var t2;
      return e2 instanceof (e2 == null || (t2 = e2.ownerDocument) == null || (t2 = t2.defaultView) == null ? void 0 : t2.HTMLCanvasElement);
    } catch {
      return false;
    }
  }
  function Ae(e2) {
    try {
      return e2 instanceof ImageBitmap || Object.prototype.toString.call(e2) === "[object ImageBitmap]";
    } catch {
      return false;
    }
  }
  function je(e2) {
    try {
      return e2 instanceof OffscreenCanvas || Object.prototype.toString.call(e2) === "[object OffscreenCanvas]";
    } catch {
      return false;
    }
  }
  function U(e2) {
    try {
      return e2 instanceof VideoFrame || Object.prototype.toString.call(e2) === "[object VideoFrame]";
    } catch {
      return false;
    }
  }
  function Me(e2) {
    try {
      return e2 instanceof Blob || Object.prototype.toString.call(e2) === "[object Blob]";
    } catch {
      return false;
    }
  }
  function Ne(e2) {
    try {
      return e2 instanceof ImageData || Object.prototype.toString.call(e2) === "[object ImageData]";
    } catch {
      return false;
    }
  }
  function Pe(e2, t2) {
    try {
      let n2 = new OffscreenCanvas(e2, t2);
      if (n2.getContext("2d") instanceof OffscreenCanvasRenderingContext2D) return n2;
      throw void 0;
    } catch {
      let n2 = document.createElement("canvas");
      return n2.width = e2, n2.height = t2, n2;
    }
  }
  async function W(e2) {
    if (Oe(e2) && !await Re(e2)) throw new DOMException("Failed to load or decode HTMLImageElement.", "InvalidStateError");
    if (V(e2) && !await ze(e2)) throw new DOMException("Failed to load or decode SVGImageElement.", "InvalidStateError");
    if (U(e2) && G(e2)) throw new DOMException("VideoFrame is closed.", "InvalidStateError");
    if (H(e2) && (e2.readyState === 0 || e2.readyState === 1)) throw new DOMException("Invalid element or state.", "InvalidStateError");
    if (Ae(e2) && Be(e2)) throw new DOMException("The image source is detached.", "InvalidStateError");
    let { width: t2, height: n2 } = De(e2);
    if (t2 === 0 || n2 === 0) return null;
    let r2 = Pe(t2, n2).getContext("2d");
    r2.drawImage(e2, 0, 0);
    try {
      return r2.getImageData(0, 0, t2, n2);
    } catch {
      throw new DOMException("Source would taint origin.", "SecurityError");
    }
  }
  async function Fe(e2) {
    let t2;
    try {
      t2 = await createImageBitmap(e2);
    } catch {
      try {
        if (globalThis.Image) {
          t2 = new Image();
          let n2 = "";
          try {
            n2 = URL.createObjectURL(e2), t2.src = n2, await t2.decode();
          } finally {
            URL.revokeObjectURL(n2);
          }
        } else return e2;
      } catch {
        throw new DOMException("Failed to load or decode Blob.", "InvalidStateError");
      }
    }
    try {
      return await W(t2);
    } finally {
      Ae(t2) && t2.close();
    }
  }
  function Ie(e2) {
    let { width: t2, height: n2 } = e2;
    if (t2 === 0 || n2 === 0) return null;
    let r2 = e2.getContext("2d");
    try {
      return r2.getImageData(0, 0, t2, n2);
    } catch {
      throw new DOMException("Source would taint origin.", "SecurityError");
    }
  }
  async function Le(e2) {
    if (Me(e2)) return await Fe(e2);
    if (Ne(e2)) {
      if (K(e2)) throw new DOMException("The image data has been detached.", "InvalidStateError");
      return e2;
    }
    return ke(e2) || je(e2) ? Ie(e2) : await W(e2);
  }
  async function Re(e2) {
    try {
      return await e2.decode(), true;
    } catch {
      return false;
    }
  }
  async function ze(e2) {
    try {
      var t2;
      return await ((t2 = e2.decode) == null ? void 0 : t2.call(e2)), true;
    } catch {
      return false;
    }
  }
  function G(e2) {
    return e2.format === null;
  }
  function K(e2) {
    return e2.data.buffer.byteLength === 0;
  }
  function Be(e2) {
    return e2.width === 0 && e2.height === 0;
  }
  function Ve(e2, t2) {
    return He(e2) ? new DOMException(`${t2}: ${e2.message}`, e2.name) : Ue(e2) ? new e2.constructor(`${t2}: ${e2.message}`) : /* @__PURE__ */ Error(`${t2}: ${e2}`);
  }
  function He(e2) {
    return e2 instanceof DOMException || Object.prototype.toString.call(e2) === "[object DOMException]";
  }
  function Ue(e2) {
    return e2 instanceof Error || Object.prototype.toString.call(e2) === "[object Error]";
  }
  function We(e2, t2) {
    if (t2.has(e2)) throw TypeError("Cannot initialize the same private elements twice on an object");
  }
  function q(e2, t2, n2) {
    We(e2, t2), t2.set(e2, n2);
  }
  function Ge(e2, t2, n2) {
    if (typeof e2 == "function" ? e2 === t2 : e2.has(t2)) return arguments.length < 3 ? t2 : n2;
    throw TypeError("Private element is not present on this object");
  }
  function Ke(e2, t2, n2) {
    return e2.set(Ge(e2, t2), n2), n2;
  }
  function qe(e2, t2) {
    return e2.get(Ge(e2, t2));
  }
  var J = /* @__PURE__ */ new WeakMap();
  var Je = class {
    constructor(e2 = {}) {
      q(this, J, void 0);
      try {
        var t2;
        let n2 = e2 == null || (t2 = e2.formats) == null ? void 0 : t2.filter((e3) => e3 !== "unknown");
        if ((n2 == null ? void 0 : n2.length) === 0) throw TypeError("Hint option provided, but is empty.");
        for (let e3 of n2 == null ? [] : n2) if (!z.has(e3)) throw TypeError(`Failed to read the 'formats' property from 'BarcodeDetectorOptions': The provided value '${e3}' is not a valid enum value of type BarcodeFormat.`);
        Ke(J, this, n2 == null ? [] : n2), P({ fireImmediately: true }).catch(() => {
        });
      } catch (e3) {
        throw Ve(e3, "Failed to construct 'BarcodeDetector'");
      }
    }
    static async getSupportedFormats() {
      return R.filter((e2) => e2 !== "unknown");
    }
    async detect(e2) {
      try {
        let t2 = await Le(e2);
        if (t2 === null) return [];
        let n2, r2 = {
          textMode: "Plain",
          formats: qe(J, this).map((e3) => z.get(e3))
        };
        try {
          n2 = await Te(t2, r2);
        } catch (e3) {
          throw console.error(e3), new DOMException("Barcode detection service unavailable.", "NotSupportedError");
        }
        return n2.map((e3) => {
          let { topLeft: { x: t3, y: n3 }, topRight: { x: r3, y: i2 }, bottomLeft: { x: a2, y: o2 }, bottomRight: { x: s2, y: c2 } } = e3.position, l2 = Math.min(t3, r3, a2, s2), u2 = Math.min(n3, i2, o2, c2), d2 = Math.max(t3, r3, a2, s2), f2 = Math.max(n3, i2, o2, c2);
          return {
            boundingBox: new DOMRectReadOnly(l2, u2, d2 - l2, f2 - u2),
            rawValue: e3.text,
            format: B(e3.format),
            cornerPoints: [
              {
                x: t3,
                y: n3
              },
              {
                x: r3,
                y: i2
              },
              {
                x: s2,
                y: c2
              },
              {
                x: a2,
                y: o2
              }
            ]
          };
        });
      } catch (e3) {
        throw Ve(e3, "Failed to execute 'detect' on 'BarcodeDetector'");
      }
    }
  };

  // src/scanner.js
  var FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "code_39", "itf", "qr_code"];
  var SCAN_EVERY_MS = 120;
  var wasmPrepared = false;
  async function pickDetector() {
    const Native = globalThis.BarcodeDetector;
    if (Native && typeof Native.getSupportedFormats === "function") {
      try {
        const supported = await Native.getSupportedFormats();
        if (supported.includes("ean_13")) return new Native({ formats: FORMATS.filter((f2) => supported.includes(f2)) });
      } catch (err) {
      }
    }
    if (!wasmPrepared) {
      const wasmUrl = new URL("vendor/zxing_reader.wasm", document.baseURI).href;
      P({ overrides: { locateFile: (file, prefix) => file.endsWith(".wasm") ? wasmUrl : prefix + file } });
      wasmPrepared = true;
    }
    return new Je({ formats: FORMATS });
  }
  function createScanner({ video, onCode }) {
    let stream = null;
    let running = false;
    let timer = null;
    let lastValue = null;
    async function tick(detector) {
      if (!running) return;
      try {
        if (video.readyState >= 2) {
          const found = await detector.detect(video);
          const value = found.length ? String(found[0].rawValue).trim() : null;
          if (running && value && value === lastValue) {
            stop();
            onCode(value);
            return;
          }
          lastValue = value || null;
        }
      } catch (err) {
      }
      if (running) timer = setTimeout(() => tick(detector), SCAN_EVERY_MS);
    }
    async function start2() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new DOMException("no camera api", "NotSupportedError");
      }
      running = true;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }
        });
        if (!running) return release();
        video.srcObject = stream;
        await video.play();
        const detector = await pickDetector();
        tick(detector);
      } catch (err) {
        stop();
        throw err;
      }
    }
    function release() {
      if (stream) stream.getTracks().forEach((track) => track.stop());
      stream = null;
      video.srcObject = null;
    }
    function stop() {
      running = false;
      clearTimeout(timer);
      lastValue = null;
      release();
    }
    return { start: start2, stop };
  }

  // src/scanner-ui.js
  var CAMERA_MESSAGES = {
    NotAllowedError: "Kamera nuk u lejua. Lejoje kamer\xEBn p\xEBr k\xEBt\xEB faqe, ose shkruaje barkodin me dor\xEB.",
    NotFoundError: "Ky telefon nuk ka kamer\xEB q\xEB mund t\xEB p\xEBrdoret. Shkruaje barkodin me dor\xEB.",
    NotSupportedError: "Ky shfletues nuk e hap dot kamer\xEBn. Shkruaje barkodin me dor\xEB."
  };
  var CAMERA_FALLBACK = "Kamera nuk u hap. Provo p\xEBrs\xEBri, ose shkruaje barkodin me dor\xEB.";
  var active = null;
  function openScanner({ onCode, onError }) {
    if (active) return;
    const overlay = document.getElementById("scanner");
    const close = () => {
      if (!active) return;
      active.stop();
      active = null;
      overlay.hidden = true;
      closeButton.removeEventListener("click", close);
    };
    const closeButton = document.getElementById("scan-close");
    active = createScanner({
      video: document.getElementById("scan-video"),
      onCode(code) {
        close();
        onCode(code);
      }
    });
    overlay.hidden = false;
    closeButton.addEventListener("click", close);
    active.start().catch((err) => {
      close();
      onError(CAMERA_MESSAGES[err && err.name] || CAMERA_FALLBACK);
    });
  }

  // src/main.js
  var $ = (id) => document.getElementById(id);
  var show = (el, on = true) => {
    el.hidden = !on;
  };
  var MESSAGES = {
    bad_pin: "Kodi i hyrjes nuk \xEBsht\xEB i sakt\xEB.",
    network: "Nuk ka lidhje me internetin. Provo p\xEBrs\xEBri.",
    server: "Serveri nuk u p\xEBrgjigj. Provo p\xEBrs\xEBri pas pak.",
    busy: "Serveri \xEBsht\xEB i z\xEBn\xEB. Provo p\xEBrs\xEBri pas pak.",
    bad_request: "Serveri nuk e pranoi k\xEBrkes\xEBn."
  };
  var LIST_STEP = 200;
  var SEND_EVERY_MS = 15e3;
  var LIST_EVERY_MS = 2e4;
  function safeStorage() {
    try {
      const storage = window.localStorage;
      storage.setItem("popis.probe", "1");
      storage.removeItem("popis.probe");
      return storage;
    } catch (err) {
      const memory = /* @__PURE__ */ new Map();
      return {
        getItem: (k2) => memory.has(k2) ? memory.get(k2) : null,
        setItem: (k2, v2) => {
          memory.set(k2, String(v2));
        },
        removeItem: (k2) => {
          memory.delete(k2);
        }
      };
    }
  }
  var store = createStore(safeStorage());
  var settings = store.get("settings", null);
  var api = createApi({ url: window.POPIS_API_URL, pin: () => settings ? settings.pin : "" });
  var sync = createSync({ api, store });
  var index = null;
  var current = { article: null, fromBarcode: false, confirmedNew: false };
  var lastViaCamera = false;
  var listLimit = LIST_STEP;
  var listOpen = false;
  var listState = "idle";
  var online = true;
  var toastTimer = null;
  function showSetup(message) {
    show($("view-main"), false);
    show($("view-setup"));
    show($("who"), false);
    $("setup-name").value = settings ? settings.name : "";
    $("setup-pin").value = "";
    $("setup-error").textContent = message || "";
    show($("setup-error"), !!message);
  }
  function showMain() {
    show($("view-setup"), false);
    show($("view-main"));
    $("who").textContent = settings.name;
    show($("who"));
    resetForm();
    refreshStatus();
  }
  function useArticles(rows) {
    index = createIndex(rows);
  }
  async function loadArticles() {
    const { articles } = await api.call("articles");
    store.set("articles", articles);
    useArticles(articles);
  }
  $("setup-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const name = $("setup-name").value.trim();
    const pin = $("setup-pin").value.trim();
    const fail = (text) => {
      $("setup-error").textContent = text;
      show($("setup-error"));
    };
    if (!name) return fail("Shkruaj emrin t\xEBnd.");
    if (!pin) return fail("Shkruaj kodin e hyrjes.");
    const previous = settings;
    settings = { name, pin };
    $("setup-go").disabled = true;
    show($("setup-error"), false);
    try {
      await loadArticles();
      store.set("settings", settings);
      showMain();
      sendNow();
    } catch (err) {
      settings = previous;
      fail(MESSAGES[err.code] || MESSAGES.server);
    } finally {
      $("setup-go").disabled = false;
    }
  });
  $("who").addEventListener("click", () => showSetup());
  function fitName() {
    const field = $("name");
    field.style.height = "auto";
    field.style.height = field.scrollHeight + 2 + "px";
  }
  function setArticle(article, { fromBarcode }) {
    current = { article, fromBarcode, confirmedNew: false };
    $("name").value = article.name;
    $("name").readOnly = true;
    fitName();
    $("unit").textContent = article.unit;
    $("article-code").textContent = "Shifra " + article.code;
    show($("article-code"));
    show($("suggestions"), false);
    show($("notice"), false);
    show($("error"), false);
    if (!$("barcode").value.trim()) $("barcode").value = article.barcodes[0] || article.code;
  }
  function clearArticle() {
    current = { article: null, fromBarcode: false, confirmedNew: false };
    $("name").value = "";
    $("name").readOnly = false;
    fitName();
    $("unit").textContent = "";
    show($("article-code"), false);
  }
  function notice(text) {
    $("notice").textContent = text;
    show($("notice"), !!text);
  }
  function resolveBarcode({ commit, moveFocus = false }) {
    const raw = $("barcode").value.trim();
    if (!raw) {
      if (current.fromBarcode) clearArticle();
      notice("");
      return;
    }
    const hit = index.find(raw);
    if (hit) {
      setArticle(hit, { fromBarcode: true });
      if (moveFocus) $("qty").focus();
      return;
    }
    if (current.fromBarcode) clearArticle();
    if (commit && !current.article) {
      notice("Ky barkod nuk \xEBsht\xEB n\xEB databaz\xEB. Zgjidh artikullin te Emri, ose shkruaj emrin dhe do t\xEB ruhet si \xABi ri\xBB.");
      if (moveFocus) $("name").focus();
    }
  }
  $("barcode").addEventListener("input", () => {
    lastViaCamera = false;
    resolveBarcode({ commit: false });
  });
  $("barcode").addEventListener("change", () => resolveBarcode({ commit: true }));
  $("barcode").addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    resolveBarcode({ commit: true, moveFocus: true });
  });
  function renderSuggestions() {
    const box = $("suggestions");
    box.textContent = "";
    if (current.article) return show(box, false);
    const hits = index.search($("name").value, 8);
    if (!hits.length) return show(box, false);
    for (const article of hits) {
      const button = document.createElement("button");
      button.type = "button";
      button.dataset.code = article.code;
      const name = document.createElement("span");
      name.className = "s-name";
      name.textContent = article.name;
      const meta = document.createElement("span");
      meta.className = "s-meta";
      const code = document.createElement("span");
      code.textContent = "Shifra " + article.code;
      const unit = document.createElement("span");
      unit.textContent = article.unit;
      meta.append(code, unit);
      button.append(name, meta);
      button.addEventListener("click", () => {
        setArticle(article, { fromBarcode: false });
        $("qty").focus();
      });
      box.append(button);
    }
    const fresh = document.createElement("button");
    fresh.type = "button";
    fresh.dataset.new = "1";
    fresh.textContent = "Asnj\xEB nga k\xEBta: artikull i ri";
    fresh.addEventListener("click", () => {
      current.confirmedNew = true;
      show(box, false);
      show($("error"), false);
      notice("Do t\xEB ruhet si \xABi ri\xBB me emrin q\xEB shkrove.");
      $("qty").focus();
    });
    box.append(fresh);
    show(box);
  }
  $("name").addEventListener("input", () => {
    fitName();
    if (current.article) return;
    current.confirmedNew = false;
    renderSuggestions();
  });
  $("name").addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    $("qty").focus();
  });
  function formError(text) {
    $("error").textContent = text;
    show($("error"));
  }
  function resetForm() {
    for (const id of ["barcode", "qty", "note"]) $(id).value = "";
    clearArticle();
    notice("");
    show($("suggestions"), false);
    show($("error"), false);
  }
  function showToast() {
    const toast = $("toast");
    show(toast, false);
    void toast.offsetWidth;
    show(toast);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => show(toast, false), 2200);
  }
  $("form").addEventListener("submit", (event) => {
    event.preventDefault();
    if (!index) return;
    resolveBarcode({ commit: false });
    const typedName = $("name").value.trim();
    if (!$("barcode").value.trim() && !typedName && !$("qty").value.trim()) {
      return $("barcode").focus();
    }
    if (!current.article) {
      if (!typedName) return formError("Shkruaj emrin e artikullit.");
      if (!current.confirmedNew && index.search(typedName, 1).length) {
        renderSuggestions();
        return formError("Zgjidh artikullin nga lista ose shtyp \xABAsnj\xEB nga k\xEBta: artikull i ri\xBB.");
      }
    }
    const qty = parseQty($("qty").value);
    if (qty === null) {
      $("qty").focus();
      return formError("Shkruaj sasin\xEB: nj\xEB num\xEBr m\xEB i madh se 0.");
    }
    const barcode = $("barcode").value.trim();
    const note = $("note").value.trim();
    const article = current.article;
    sync.enqueue(article ? { barcode: barcode || article.barcodes[0] || article.code, code: article.code, name: article.name, unit: article.unit, qty, note, isNew: false, who: settings.name } : { barcode, code: "", name: typedName, unit: "", qty, note, isNew: true, who: settings.name });
    showToast();
    resetForm();
    (lastViaCamera ? $("scan") : $("barcode")).focus();
    sendNow();
  });
  $("clear").addEventListener("click", () => {
    resetForm();
    $("barcode").focus();
  });
  $("scan").addEventListener("click", () => {
    openScanner({
      onCode(code) {
        lastViaCamera = true;
        resetForm();
        $("barcode").value = code;
        resolveBarcode({ commit: true, moveFocus: true });
      },
      onError(text) {
        formError(text);
      }
    });
  });
  function refreshStatus() {
    const waiting = sync.pending().length;
    $("pending").textContent = waiting + " n\xEB pritje";
    show($("pending"), waiting > 0);
    const up = online && navigator.onLine !== false;
    $("net").textContent = up ? "Online" : "Pa internet";
    $("net").dataset.state = up ? "on" : "off";
    show($("storage-warning"), sync.degraded());
  }
  async function sendNow() {
    if (!settings || !sync.pending().length) return refreshStatus();
    try {
      await sync.flush();
      online = true;
      if (listOpen) pullList();
    } catch (err) {
      if (err.code === "bad_pin") showSetup("Kodi i hyrjes \xEBsht\xEB ndryshuar. Shkruaje p\xEBrs\xEBri.");
      else if (err.code === "network") online = false;
    }
    refreshStatus();
  }
  $("pending").addEventListener("click", sendNow);
  window.addEventListener("online", () => {
    online = true;
    sendNow();
  });
  window.addEventListener("offline", () => {
    online = false;
    refreshStatus();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) sendNow();
  });
  setInterval(sendNow, SEND_EVERY_MS);
  sync.onChange(() => {
    refreshStatus();
    if (listOpen) renderList();
  });
  var formatQty = (value) => String(value).replace(".", ",");
  function listItem({ name, barcode, qty, unit, note, meta, tags }) {
    const li = document.createElement("li");
    const top = document.createElement("div");
    top.className = "item__top";
    const title = document.createElement("span");
    title.className = "item__name";
    title.textContent = name;
    for (const [kind, text] of tags) {
      const tag = document.createElement("span");
      tag.className = "tag tag--" + kind;
      tag.textContent = text;
      title.append(tag);
    }
    const amount = document.createElement("span");
    amount.className = "item__qty";
    amount.textContent = formatQty(qty) + " ";
    const small = document.createElement("small");
    small.textContent = unit;
    amount.append(small);
    top.append(title, amount);
    const line = document.createElement("div");
    line.className = "item__meta";
    line.textContent = [barcode, meta].filter(Boolean).join("  ");
    li.append(top, line);
    if (note) {
      const extra = document.createElement("div");
      extra.className = "item__note";
      extra.textContent = note;
      li.append(extra);
    }
    return li;
  }
  function renderList() {
    const list = $("list");
    const query = fold($("list-search").value);
    const matches = (parts) => !query || fold(parts.join(" ")).includes(query);
    const items = [];
    for (const e2 of sync.pending().slice().reverse()) {
      if (matches([e2.name, e2.barcode, e2.code, e2.note, e2.who])) {
        items.push({ name: e2.name, barcode: e2.barcode, qty: e2.qty, unit: e2.unit, note: e2.note, meta: e2.who, tags: [["wait", "n\xEB pritje"], ...e2.isNew ? [["new", "i ri"]] : []] });
      }
    }
    for (const e2 of sync.refused().slice().reverse()) {
      if (matches([e2.name, e2.barcode, e2.note])) {
        items.push({ name: e2.name, barcode: e2.barcode, qty: e2.qty, unit: e2.unit, note: e2.note, meta: e2.who, tags: [["refused", "nuk u pranua"]] });
      }
    }
    const rows = sync.entries();
    for (let i2 = rows.length - 1; i2 >= 0; i2--) {
      const [nr, barcode, name, qty, note, code, unit, isNew, who, at] = rows[i2];
      if (matches([name, barcode, code, note, who])) {
        items.push({ name, barcode, qty, unit, note, meta: ["Nr. " + nr, who, at].filter(Boolean).join(", "), tags: isNew ? [["new", "i ri"]] : [] });
      }
    }
    list.textContent = "";
    for (const item of items.slice(0, listLimit)) list.append(listItem(item));
    if (!items.length) {
      const empty = document.createElement("li");
      empty.className = "empty";
      empty.textContent = listState === "loading" ? "Duke ngarkuar list\xEBn\u2026" : listState === "error" ? "Lista nuk u ngarkua. Kontrollo internetin." : query ? "Asnj\xEB regjistrim nuk p\xEBrputhet me k\xEBrkimin." : "Ende nuk ka regjistrime.";
      list.append(empty);
    }
    show($("list-more"), items.length > listLimit);
    const total = rows.length + sync.pending().length;
    $("list-count").textContent = listState === "error" ? "Lista mund t\xEB mos jet\xEB e plot\xEB: nuk ka lidhje." : total ? total + (total === 1 ? " regjistrim gjithsej" : " regjistrime gjithsej") : "";
  }
  async function pullList() {
    if (!settings) return;
    if (!sync.entries().length) listState = "loading";
    renderList();
    try {
      await sync.pull();
      listState = "idle";
      online = true;
    } catch (err) {
      listState = "error";
      if (err.code === "network") online = false;
    }
    refreshStatus();
    renderList();
  }
  function selectTab(name) {
    listOpen = name === "list";
    $("tab-register").setAttribute("aria-selected", String(!listOpen));
    $("tab-list").setAttribute("aria-selected", String(listOpen));
    show($("panel-register"), !listOpen);
    show($("panel-list"), listOpen);
    if (listOpen) {
      listLimit = LIST_STEP;
      pullList();
    }
  }
  $("tab-register").addEventListener("click", () => selectTab("register"));
  $("tab-list").addEventListener("click", () => selectTab("list"));
  $("list-search").addEventListener("input", () => {
    listLimit = LIST_STEP;
    renderList();
  });
  $("list-more").addEventListener("click", () => {
    listLimit += LIST_STEP;
    renderList();
  });
  setInterval(() => {
    if (listOpen && !document.hidden) pullList();
  }, LIST_EVERY_MS);
  function start() {
    const cached = store.get("articles", null);
    if (settings && cached) {
      useArticles(cached);
      showMain();
      sendNow();
      loadArticles().catch((err) => {
        if (err.code === "bad_pin") showSetup("Kodi i hyrjes \xEBsht\xEB ndryshuar. Shkruaje p\xEBrs\xEBri.");
      });
    } else {
      showSetup();
    }
    refreshStatus();
  }
  start();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {
    });
  }
})();
