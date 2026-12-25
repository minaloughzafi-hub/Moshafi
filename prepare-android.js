// Usage:
//   node prepare-android.js web    -> builds ./www (index, text, font, icon)
//   node prepare-android.js patch  -> patches ./android after `npx cap add android`
//
// The Warsh text and font come from the King Fahd Glorious Quran Printing
// Complex (KFGQPC), via the public mirror thetruetruth/quran-data-kfgqpc.
// They are downloaded while building and are not stored in this repository.
// To use your own verified text instead, put a file named quran-warsh.json
// next to this script (see README note in index.html "حول").

const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const WWW = path.join(ROOT, "www");
const ANDROID = path.join(ROOT, "android");
const REPO = "thetruetruth/quran-data-kfgqpc";
const log = (...a) => console.log("[prepare]", ...a);

async function get(url, binary) {
  const headers = { "User-Agent": "mushaf-warsh-build" };
  if (url.startsWith("https://api.github.com") && process.env.GITHUB_TOKEN) {
    headers.Authorization = "Bearer " + process.env.GITHUB_TOKEN;
  }
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers });
      if (!r.ok) throw new Error(r.status + " " + url);
      return binary ? Buffer.from(await r.arrayBuffer()) : await r.text();
    } catch (e) {
      err = e;
      await new Promise((res) => setTimeout(res, 1500));
    }
  }
  throw err;
}

// ---------- text ----------
function findArray(o) {
  if (Array.isArray(o)) return o;
  if (o && typeof o === "object") {
    for (const k of Object.keys(o)) {
      const r = findArray(o[k]);
      if (r && r.length > 1000) return r;
    }
  }
  return null;
}

// remove a trailing verse-end sign / verse number if the source includes one
function clean(t) {
  return String(t)
    .replace(/[\s\u06DD\uFD3E\uFD3F0-9\u0660-\u0669\u06F0-\u06F9]+$/, "")
    .trim();
}

// -> [[sura, aya, text, juz], ...] or null if the data does not look complete
function normalize(raw) {
  if (raw && Array.isArray(raw.v) && Array.isArray(raw.v[0])) {
    return raw.v.length >= 6000 ? raw.v : null; // already in compact form
  }
  const arr = findArray(raw);
  if (!arr) return null;
  const out = [];
  for (const it of arr) {
    const s = +(it.sura_no ?? it.sura ?? it.surah ?? it.chapter ?? it.sura_id);
    const a = +(it.aya_no ?? it.aya ?? it.ayah ?? it.verse ?? it.aya_id);
    const t = it.aya_text ?? it.text ?? it.ayah_text ?? it.verse_text;
    const j = +(it.jozz ?? it.juz ?? it.part ?? 0) || 0;
    if (!(s >= 1 && s <= 114 && a >= 1) || typeof t !== "string" || !t.trim()) continue;
    out.push([s, a, clean(t), j]);
  }
  out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  const suras = new Set(out.map((x) => x[0]));
  return out.length >= 6000 && suras.size === 114 ? out : null;
}

async function loadText() {
  const local = path.join(ROOT, "quran-warsh.json");
  if (fs.existsSync(local)) {
    const n = normalize(JSON.parse(fs.readFileSync(local, "utf8")));
    if (n) {
      log("using local quran-warsh.json,", n.length, "ayat");
      return n;
    }
    log("local quran-warsh.json is not in a recognised format, ignoring it");
  }

  let candidates = [];
  try {
    const tree = JSON.parse(
      await get(`https://api.github.com/repos/${REPO}/git/trees/main?recursive=1`)
    );
    candidates = tree.tree
      .filter((f) => f.type === "blob" && /^warsh\/.*\.json$/i.test(f.path))
      .map((f) => f.path)
      .sort((a, b) => /data/i.test(b) - /data/i.test(a));
  } catch (e) {
    log("could not list the repository:", e.message);
  }
  if (!candidates.length) candidates = ["warsh/data/warshData_v2-1.json"];
  log("candidate files:", candidates.join(", "));

  for (const p of candidates) {
    for (const base of [
      `https://cdn.jsdelivr.net/gh/${REPO}@main/`,
      `https://raw.githubusercontent.com/${REPO}/main/`,
    ]) {
      try {
        const n = normalize(JSON.parse(await get(base + p)));
        if (n) {
          log("text loaded from", base + p, "-", n.length, "ayat");
          return n;
        }
      } catch (e) {
        log("skip", base + p, "-", e.message);
      }
    }
  }
  throw new Error(
    "Could not get the Warsh text. Put a verified quran-warsh.json next to prepare-android.js " +
      '(array of {"sura_no","aya_no","aya_text","jozz"}) and run the build again.'
  );
}

// ---------- font ----------
async function loadFont() {
  for (const base of [
    `https://cdn.jsdelivr.net/gh/${REPO}@main/`,
    `https://raw.githubusercontent.com/${REPO}/main/`,
  ]) {
    try {
      const buf = await get(base + "warsh/font/warsh.10.woff2", true);
      if (buf.length > 10000) return buf;
    } catch (e) {
      log("skip font", base, "-", e.message);
    }
  }
  throw new Error("Could not download the Warsh font (warsh.10.woff2).");
}

// ---------- extra fonts (optional, a failed download is skipped) ----------
const FS = "https://cdn.jsdelivr.net/npm/@fontsource/";
const EXTRA_FONTS = [
  { id: "amiri-quran", name: "الأميري قرآن", url: FS + "amiri-quran@5/files/amiri-quran-arabic-400-normal.woff2" },
  { id: "scheherazade", name: "شهرزاد الجديد", url: FS + "scheherazade-new@5/files/scheherazade-new-arabic-400-normal.woff2" },
  { id: "noto-naskh", name: "نوتو نسخ", url: FS + "noto-naskh-arabic@5/files/noto-naskh-arabic-arabic-400-normal.woff2" },
  { id: "harmattan", name: "حرمان — مغربي برواية ورش المبسطة (SIL)", url: FS + "harmattan@5/files/harmattan-arabic-400-normal.woff2" },
  { id: "markazi", name: "مركزي — نسخ مغربي حديث (Markazi Text)", url: FS + "markazi-text@5/files/markazi-text-arabic-400-normal.woff2", url2: FS + "markazi-text@5/files/markazi-text-arabic-wght-normal.woff2" },
  { id: "lateef", name: "لطيف (Lateef)", url: FS + "lateef@5/files/lateef-arabic-400-normal.woff2" },
  { id: "amiri", name: "أميري (Amiri)", url: FS + "amiri@5/files/amiri-arabic-400-normal.woff2" },
  { id: "aref-ruqaa", name: "رقعة عارف (Aref Ruqaa)", url: FS + "aref-ruqaa@5/files/aref-ruqaa-arabic-400-normal.woff2" },
  { id: "rakkas", name: "ركّاس (Rakkas)", url: FS + "rakkas@5/files/rakkas-arabic-400-normal.woff2" },
  { id: "reem-kufi", name: "ريم كوفي (Reem Kufi)", url: FS + "reem-kufi@5/files/reem-kufi-arabic-400-normal.woff2", url2: FS + "reem-kufi@5/files/reem-kufi-arabic-wght-normal.woff2" },
];

// خطوط مغربية تُضاف يدويًا: ضع ملفات الخطوط في مجلد fonts-extra/ بجانب هذا
// السكربت وسيُضمَّن أي ملف woff2 / ttf / otf تلقائيًا في التطبيق.
//   AALMAGHRIBI.ttf            -> المصحف المحمدي الرقمي
//   Almaghribi-Warsh-Quran.otf -> مؤسسة محمد السادس لنشر المصحف الشريف
const EXTRA_DIR = path.join(ROOT, "fonts-extra");
function localExtraFonts() {
  const known = [
    [/aalmaghribi/i, "AALMAGHRIBI — المصحف المحمدي الرقمي (خط مغربي)"],
    [/(almaghribi|warsh[-_ ]?quran)/i, "Almaghribi Warsh Quran — المغربي ورش (خط مغربي)"],
  ];
  const out = [];
  // fonts-extra/ takes any font; next to this script only the Maghribi fonts
  for (const [dir, onlyKnown] of [[EXTRA_DIR, false], [ROOT, true]]) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!/\.(woff2|ttf|otf)$/i.test(f) || /^custom-font\./i.test(f)) continue;
      const hit = known.find(([re]) => re.test(f));
      if (onlyKnown && !hit) continue;
      out.push({ src: path.join(dir, f), ext: path.extname(f).toLowerCase(), name: hit ? hit[1] : f.replace(/\.[^.]+$/, "") });
    }
  }
  return out;
}

async function buildFonts() {
  const list = [{ id: "warsh", name: "KFGQPC Warsh — المغربي، مجمع الملك فهد (الافتراضي)", file: "warsh.woff2" }];
  fs.writeFileSync(path.join(WWW, "fonts", "warsh.woff2"), await loadFont());
  localExtraFonts().forEach((lf, i) => {
    const file = "local-" + (i + 1) + lf.ext; // safe name: no spaces or Arabic letters
    fs.copyFileSync(lf.src, path.join(WWW, "fonts", file));
    list.push({ id: "x-local-" + (i + 1), name: lf.name, file });
  });
  for (const f of EXTRA_FONTS) {
    try {
      let buf = null;
      for (const u of [f.url, f.url2].filter(Boolean)) {
        try { buf = await get(u, true); break; } catch (e) { log("try next mirror for", f.id); }
      }
      if (!buf || buf.length < 5000) throw new Error("file too small");
      const file = f.id + ".woff2";
      fs.writeFileSync(path.join(WWW, "fonts", file), buf);
      list.push({ id: f.id, name: f.name, file });
    } catch (e) {
      log("font skipped:", f.id, "-", e.message);
    }
  }
  // your own font: put custom-font.woff2 / .ttf / .otf next to this script
  for (const ext of ["woff2", "ttf", "otf"]) {
    const src = path.join(ROOT, "custom-font." + ext);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(WWW, "fonts", "custom." + ext));
      list.push({ id: "custom", name: "خطي الخاص", file: "custom." + ext });
      break;
    }
  }
  fs.writeFileSync(path.join(WWW, "fonts", "fonts.json"), JSON.stringify(list));
  log("fonts:", list.map((f) => f.id).join(", "));
}

// ---------- www ----------
async function buildWeb() {
  fs.rmSync(WWW, { recursive: true, force: true });
  fs.mkdirSync(path.join(WWW, "fonts"), { recursive: true });

  for (const f of ["index.html", "manifest.json", "icon.png"]) {
    fs.copyFileSync(path.join(ROOT, f), path.join(WWW, f));
  }
  await buildFonts();
  const text = await loadText();
  fs.writeFileSync(path.join(WWW, "quran-warsh.json"), JSON.stringify({ v: text }));
  log("www ready");
}

// ---------- android ----------
// keep the screen on while the app is open
function patchMainActivity() {
  const find = (d) =>
    fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? find(path.join(d, e.name)) : e.name === "MainActivity.java" ? [path.join(d, e.name)] : []
    );
  const file = find(path.join(ANDROID, "app/src/main/java"))[0];
  if (!file) throw new Error("MainActivity.java not found");
  let x = fs.readFileSync(file, "utf8");
  if (x.includes("FLAG_KEEP_SCREEN_ON")) return;
  x = x.replace(
    /(public class MainActivity extends BridgeActivity\s*\{)/,
    "$1\n    @Override\n    public void onCreate(android.os.Bundle savedInstanceState) {\n" +
      "        super.onCreate(savedInstanceState);\n" +
      "        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);\n    }\n"
  );
  if (!x.includes("FLAG_KEEP_SCREEN_ON")) throw new Error("Could not patch MainActivity.java");
  fs.writeFileSync(file, x);
}

function patchAndroid() {
  if (!fs.existsSync(ANDROID)) throw new Error("android/ not found, run `npx cap add android` first.");
  const styles = path.join(ANDROID, "app/src/main/res/values/styles.xml");
  if (fs.existsSync(styles)) {
    let x = fs.readFileSync(styles, "utf8");
    if (!x.includes("windowOptOutEdgeToEdgeEnforcement")) {
      // keep the web view below the status bar on Android 15+ and use the app colour
      x = x.replace(
        /(<style name="AppTheme\.NoActionBar"[^>]*>)/,
        '$1\n        <item name="android:windowOptOutEdgeToEdgeEnforcement">true</item>' +
          '\n        <item name="android:statusBarColor">#1D5C49</item>' +
          '\n        <item name="android:navigationBarColor">#1D5C49</item>'
      );
      fs.writeFileSync(styles, x);
    }
  }
  patchMainActivity();
  log("android patched");
}

const mode = process.argv[2] || "web";
(mode === "patch" ? Promise.resolve().then(patchAndroid) : buildWeb()).catch((e) => {
  console.error("[prepare] FAILED:", e.message);
  process.exit(1);
});
