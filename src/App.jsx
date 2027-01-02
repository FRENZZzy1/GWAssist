import { useState, useEffect, useRef } from "react";
import { createWorker } from "tesseract.js";

const G = [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 2.75, 3];
const NOW = [97.5, 94.5, 91.5, 86.5, 81.5, 76, 70.5, 65, 59.5];
const OLD = [97.5, 94.5, 91.5, 88.5, 85.5, 81.5, 77.5, 73.5, 69.5]; // only 69.50 is confirmed
const TERMS = ["1st yr, 1st term", "1st yr, 2nd term", "2nd yr, 1st term", "2nd yr, 2nd term", "3rd yr, 1st term", "3rd yr, 2nd term", "4th yr, 1st term", "4th yr, 2nd term"];
// name|units|excluded mark
const BSIT = [
  "Introduction to Computing;Computer Programming 1;The Contemporary World;Euthenics 1|1|P;The Entrepreneurial Mind;Mathematics in the Modern World;NSTP 1|3|NSTP;P.E./PATHFIT 1|2;Understanding the Self",
  "Computer Programming 2;Discrete Structures 1;Art Appreciation;Ethics;NSTP 2|3|NSTP;P.E./PATHFIT 2|2;Purposive Communication;Science, Technology, and Society;Systems Administration and Maintenance",
  "Data Structures and Algorithms;Readings in Philippine History;P.E./PATHFIT 3|2;Life and Works of Rizal;Human-Computer Interaction;Object-Oriented Programming (IT Elective 1);Principles of Communication;Platform Technology (Operating Systems)",
  "Information Management;Philippine Popular Culture;P.E./PATHFIT 4|2;Network Technology 1;Quantitative Methods;Technopreneurship;Systems Integration and Architecture;Integrative Programming",
  "Application Development and Emerging Technologies;Advanced Systems Integration and Architecture;Advanced Database Systems;Event-Driven Programming;Enterprise Architecture (IT Elective 2);Professional Issues in IS and Technology;Data and Digital Communications",
  "Mobile Systems and Technologies;Programming Languages (IT Elective 3);Great Books;Management Information Systems;IT Capstone Project 1;Information Assurance & Security (Cybersecurity);Web Systems and Technologies",
  "Euthenics 2|1|P;Information Assurance and Security (Data Privacy);IT Capstone Project 2;Game Development (IT Elective 4);Network Technology 2;IT Service Management;Computer Graphics Programming",
  "IT Practicum (486 hours)|9",
].map((t, ti) => t.split(";").map((s, i) => {
  const [name, units = 3, fixed = ""] = s.split("|");
  return { id: `${ti}-${i}`, name, units: +units, fixed };
}));

const KEY = "sti-gwa-react-v1";
const START = { course: "", sel: 0, books: {}, flags: { res: true, new25: true, load: true }, legacy: false, dark: false };
const BOOK = { list: TERMS.map(() => []), sc: {}, man: {}, remain: "" };
const load = () => { try { return { ...START, ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return START; } };

const isCap = (s) => /capstone/i.test(s?.name || "");
const ok = (v) => v !== "" && v !== undefined && v >= 0 && v <= 100;
function grade(sc = {}, cuts) {
  const { p, m, pf, f } = sc;
  const toG = (x) => { const i = cuts.findIndex((c) => x >= c); return i < 0 ? 5 : G[i]; };
  const blank = (v) => v === undefined || v === "";
  if ([p, m, pf].every(blank) && ok(f)) return { pct: +f, g: toG(+f) };
  if (![p, m, pf].every(ok)) return {};
  const head = (+p + +m + +pf) * 0.2;
  if (blank(f)) return { head };
  if (!ok(f)) return {};
  const pct = Math.round((head + f * 0.4) * 100 + 1e-7) / 100;
  return { head, pct, g: toG(pct) };
}
const gwa = (rows) => {
  let u = 0, w = 0;
  rows.forEach(([g, n]) => { if (g >= 1 && g <= 5 && n > 0) { u += +n; w += g * n; } });
  return { u, w, v: u ? w / u : null };
};
const f2 = (v) => (v === null ? "–" : v.toFixed(2));

// OCR-START
const bigrams = (s) => { const t = s.toLowerCase().replace(/[^a-z0-9]/g, ""); return Array.from({ length: Math.max(t.length - 1, 0) }, (_, i) => t.slice(i, i + 2)); };
function similar(a, b) {
  const x = bigrams(a), y = bigrams(b), total = x.length + y.length;
  let hit = 0;
  x.forEach((g) => { const i = y.indexOf(g); if (i >= 0) { hit++; y.splice(i, 1); } });
  return total ? (2 * hit) / total : 0;
}
function bestMatch(title, subjects) {
  const num = (s) => (s.match(/\b\d\b/) || [""])[0];
  let best = "", top = 0.6;
  subjects.forEach((s) => {
    const short = s.name.replace(/\(.*?\)/g, "");
    const score = Math.max(similar(title, s.name), similar(title.replace(/\(.*?\)|:.*/g, ""), short));
    if (score > top && (!num(short) || num(title) === num(short))) { top = score; best = s.id; }
  });
  return best;
}
function parseScores(text) {
  const found = [];
  let title = "";
  text.split("\n").forEach((line) => {
    const nums = (line.match(/\d{2,3}[.,]\d{2}/g) || []).map((n) => +n.replace(",", ".")).filter((n) => n >= 40 && n <= 100);
    if (nums.length) {
      if (title) {
        const [p, m, pf, f] = nums.length === 4 ? nums : nums.length === 1 ? ["", "", "", nums[0]] : ["", "", "", ""];
        found.push({ title, p, m, pf, f, check: nums.length !== 4 });
      }
      title = "";
    } else if (/[a-z]{4}/i.test(line) && !/prelim|midterm|finals|final grade|grading|school year|tertiary|20\d\d/i.test(line)) {
      title = line.trim();
    }
  });
  return found;
}
// OCR-END

// The portal shows two columns of cards, so each half is enlarged and read separately.
async function readScreenshot(file, onProgress) {
  const img = await createImageBitmap(file);
  let done = 0, total = 1;
  onProgress(3, "Inihahanda ang scanner…");
  const worker = await createWorker("eng", 1, {
    logger: (m) => { if (m.status === "recognizing text") onProgress(10 + Math.round(((done + m.progress) / total) * 88), "Binabasa ang grades…"); },
  });
  const half = img.width > img.height ? img.width / 2 : img.width;
  total = 2 * Math.ceil((img.width - 1) / half);
  const found = new Map();
  // Two sizes are read because each can miss a different row; complete rows win.
  for (const scale of [2, 3]) {
    let text = "";
    for (let x = 0; x < img.width - 1; x += half) {
      const c = document.createElement("canvas");
      c.width = half * scale; c.height = img.height * scale;
      c.getContext("2d").drawImage(img, x, 0, half, img.height, 0, 0, c.width, c.height);
      text += (await worker.recognize(c)).data.text + "\n";
      done++;
    }
    parseScores(text).forEach((r) => {
      const key = r.title.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (!found.has(key) || (found.get(key).check && !r.check)) found.set(key, r);
    });
  }
  await worker.terminate();
  return [...found.values()];
}

function Scan({ subjects, onApply }) {
  const [rows, setRows] = useState(null);
  const [msg, setMsg] = useState("");
  const [load, setLoad] = useState(null);
  const pick = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    setMsg(""); setRows(null);
    const url = URL.createObjectURL(file);
    setLoad({ url, pct: 0, step: "Binubuksan ang image…" });
    try {
      const found = await readScreenshot(file, (pct, step) => setLoad({ url, pct, step }));
      setRows(found.map((r) => ({ ...r, id: bestMatch(r.title, subjects) })));
      setMsg(found.length ? "I-check muna bago i-save." : "Walang nabasang scores. Subukan ang mas malinaw na screenshot.");
    } catch { setMsg("Hindi nabasa ang image. Check ang internet at subukan ulit."); }
    finally { setLoad(null); URL.revokeObjectURL(url); }
  };
  const change = (i, k, v) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  return (
    <div className="card">
      <label><b>Upload screenshot ng grades</b><input type="file" accept="image/*" onChange={pick} disabled={!!load} /></label>
      {load && (
        <div className="scan" role="status">
          <div className="shot"><img src={load.url} alt="" /><i /></div>
          <div className="bar" role="progressbar" aria-valuenow={load.pct} aria-valuemin="0" aria-valuemax="100"><i style={{ width: `${load.pct}%` }} /></div>
          <p><span>{load.step}</span><b>{load.pct}%</b></p>
          <small>Sa device mo lang binabasa ang image.</small>
        </div>
      )}
      {msg && <p>{msg}</p>}
      {rows?.map((r, i) => (
        <div key={i}>
          <label>Nabasa: {r.title}{r.check && !isCap(subjects.find((s) => s.id === r.id)) && <span className="warn"> (i-check ang scores)</span>}
            <select value={r.id} onChange={(e) => change(i, "id", e.target.value)}>
              <option value="">Huwag isama</option>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
          <div className="scores">{(isCap(subjects.find((s) => s.id === r.id)) ? ["f"] : ["p", "m", "pf", "f"]).map((k) => <Num key={k} label={{ p: "Prelim", m: "Midterm", pf: "Pre-fin", f: "Finals" }[k]} value={r[k]} onChange={(v) => change(i, k, v)} />)}</div>
        </div>
      ))}
      {rows?.length > 0 && <button className="add" onClick={() => { onApply(rows.filter((r) => r.id)); setRows(null); setMsg("Na-save na ang scores."); }}>I-save ang scores</button>}
    </div>
  );
}

function Count({ v }) {
  const [shown, setShown] = useState(v);
  const from = useRef(v);
  useEffect(() => {
    const a = from.current ?? 5;
    if (v === null || window.matchMedia("(prefers-reduced-motion:reduce)").matches) { from.current = v; setShown(v); return; }
    let id;
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.max(0, Math.min((t - t0) / 700, 1));
      from.current = a + (v - a) * (1 - (1 - k) ** 3);
      setShown(k < 1 ? from.current : v);
      if (k < 1) id = requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [v]);
  return <><div className="big">{f2(shown)}</div><div className="meter"><i style={{ width: v === null ? 0 : `${((5 - v) / 4) * 100}%` }} /></div></>;
}
function Num({ label, value, onChange }) {
  return (
    <label>{label}
      <input type="number" inputMode="decimal" step="any" min="0" value={value ?? ""} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
function Check({ label, on, set }) {
  return <label className="check"><input type="checkbox" checked={!!on} onChange={(e) => set(e.target.checked)} />{label}</label>;
}
function Status({ title, checks }) {
  const has = (k) => checks.some(([s]) => s === k);
  const [state, cls, why] = has("bad") ? ["Disqualified", "bad", "May requirement na hindi naabot. Tingnan ang may markang Hindi pasado."]
    : has("warn") ? ["At Risk", "warn", "Posible pa, pero may dapat kang ayusin o habulin."]
    : ["Eligible", "good", "Pasado ka sa lahat ng checks base sa nilagay mong data."];
  return (
    <div className="card"><h3>{title}</h3><h2 className={cls}>{state}</h2><p>{why}</p>
      <ul className="checks">
        {checks.map(([s, label, detail]) => (
          <li key={label} className={s}><b>{label}</b><em>{{ ok: "Pasado", warn: "At risk", bad: "Hindi pasado" }[s]}</em><span>{detail}</span></li>
        ))}
      </ul>
    </div>
  );
}

function Journey({ c, tiers }) {
  const at = (v) => `${(2 - Math.min(2, Math.max(1, v))) * 100}%`;
  const next = [...tiers].reverse().find((t) => c !== null && c > t[1]);
  return (
    <div className="journey">
      <p>{c === null ? "Ilagay ang grades mo para makita kung nasaan ka na." : next ? `${(c - next[1]).toFixed(2)} na lang ang ibababa ng GWA mo para sa ${next[0]} range.` : `Nasa ${tiers[0][0]} range ang GWA mo!`}</p>
      <div className="track">
        <i style={{ width: c === null ? 0 : at(c) }} />
        {tiers.map(([n, v]) => <span key={n} className={c !== null && c <= v ? "hit" : ""} style={{ left: at(v) }} title={`${n}: ${v.toFixed(2)}`}></span>)}
        {c !== null && <b style={{ left: at(c) }} />}
      </div>
      <div className="legend">{[...tiers].reverse().map(([n, v]) => <small key={n}>{n} {v.toFixed(2)}</small>)}</div>
      <small>Batay sa GWA lang. Tingnan ang Honors tab para sa ibang requirements.</small>
    </div>
  );
}

export default function App() {
  const [S, setS] = useState(load);
  const [tab, setTab] = useState("Grades");
  const [open, setOpen] = useState(null);
  const [year, setYear] = useState(null);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }, [S]);

  const up = (patch) => setS((s) => ({ ...s, ...patch }));
  const flag = (k) => (v) => up({ flags: { ...S.flags, [k]: v } });
  const it = S.course === "it";
  const book = S.books[S.course] || BOOK;
  const setBook = (patch) => up({ books: { ...S.books, [S.course]: { ...book, ...patch } } });
  const list = it ? BSIT : book.list;
  const cuts = S.legacy ? OLD : NOW;
  const now = book.now ?? 7;

  const scoreOf = (s) => (isCap(s) ? { f: book.sc[s.id]?.f } : book.sc[s.id]);
  const mark = (s) => s.fixed || book.sc[s.id]?.mark || "";
  const rows = list.map((t, i) => (i > now ? [] : t).filter((s) => !mark(s)).map((s) => [grade(scoreOf(s), cuts).g, s.units]));
  const perTerm = rows.map((r, i) => {
    const auto = gwa(r);
    const m = (i <= now && book.man[i]) || {};
    const units = it ? BSIT[i].filter((s) => !s.fixed).reduce((a, s) => a + s.units, 0) : m.u;
    return auto.u ? { ...auto, auto: true } : { ...gwa([[+m.g, units]]), units };
  });
  const all = gwa(perTerm.map((t) => [t.v, t.u]));
  const term = perTerm[S.sel];
  const remain = it
    ? list.reduce((a, t, i) => (!perTerm[i].auto && perTerm[i].u ? a : a + t.filter((s) => !mark(s) && (i > now || !grade(scoreOf(s), cuts).g)).reduce((b, s) => b + s.units, 0)), 0)
    : +book.remain || 0;

  const grades = [...rows.flat().map((r) => r[0]), ...perTerm.filter((t) => !t.auto).map((t) => t.v)];
  const marks = list.slice(0, now + 1).flat().map(mark);
  const F = S.flags;
  const dq = [];
  if (F.disc) dq.push("Major offense on record.");
  if (!F.res) dq.push("Less than 75% of units taken at STI.");
  if (F.new25 && (F.under2 || grades.some((g) => g > 2))) dq.push("A grade is lower than 2.00.");

  const names = S.course === "other" ? ["With Highest Honors", "With High Honors", "With Honors"] : ["Summa Cum Laude", "Magna Cum Laude", "Cum Laude"];
  const tiers = [[names[0], 1.1], [names[1], 1.3], [names[2], 1.5]];
  const c = all.v === null ? null : +all.v.toFixed(2);
  const tier = tiers.find((t) => c !== null && c <= t[1]);
  const inc = marks.includes("INC") || F.inc;


  const low = list.slice(0, now + 1).flat().filter((s) => !mark(s) && grade(scoreOf(s), cuts).g > 2).map((s) => s.name);
  const manual = perTerm.slice(0, now + 1).some((t) => !t.auto && t.u);
  const incs = list.slice(0, now + 1).flat().filter((s) => mark(s) === "INC").map((s) => s.name);
  const gwaCheck = c === null ? ["warn", "Cumulative GWA", "Wala pang grades. Maglagay muna sa Grades o All terms tab."]
    : !tier ? ["warn", "Cumulative GWA", `${f2(c)} ang GWA mo. Kailangan ay 1.50 o mas mababa, kaya ${(c - 1.5).toFixed(2)} pa ang kulang.`]
    : ["ok", "Cumulative GWA", `${f2(c)} ang GWA mo, pasok sa ${tier[0]}. May ${(tier[1] - c).toFixed(2)} na palugit bago lumampas sa ${tier[1].toFixed(2)}.`];
  const offense = F.disc ? ["bad", "Major offense", "Naka-check na may major offense, kaya hindi puwede sa honors."] : ["ok", "Major offense", "Walang naka-record na major offense."];
  const honorChecks = [
    gwaCheck,
    !F.new25 ? ["ok", "Grade requirement", "Admit bago SY 2025–2026: maaaring dating grading matrix ang gamit. I-confirm sa Registrar."]
      : low.length || F.under2 || grades.some((g) => g > 2) ? ["bad", "Walang grade na mas mababa sa 2.00", low.length ? `Lumampas sa 2.00: ${low.join(", ")}.` : "May grade o term GWA na mas mababa sa 2.00."]
      : ["ok", "Walang grade na mas mababa sa 2.00", manual ? "Walang nakita, pero may terms na GWA lang ang nilagay kaya hindi na-check ang bawat subject doon." : "Lahat ng may grade ay 2.00 o mas mataas ang standing."],
    F.res ? ["ok", "75% units sa STI", "Naka-check na naabot mo ito."] : ["bad", "75% units sa STI", "Kulang sa 75% ang units na kinuha sa STI."],
    offense,
    inc ? ["warn", "Incomplete (INC)", incs.length ? `Ayusin muna ang INC sa: ${incs.join(", ")}.` : "May unresolved INC na kailangang ayusin."] : ["ok", "Incomplete (INC)", "Walang unresolved INC."],
  ];
  const counted = list[S.sel].filter((s) => !mark(s)).length;
  const t2 = term.v === null ? null : +term.v.toFixed(2);
  const lowTerm = list[S.sel].filter((s) => !mark(s) && grade(scoreOf(s), cuts).g > 2).map((s) => s.name);
  const deanChecks = [
    t2 === null ? ["warn", "Term GWA", "Wala pang grade sa term na ito."]
      : t2 > 1.5 ? ["bad", "Term GWA", `${f2(t2)} ang term GWA mo. Kailangan ay 1.50 o mas mababa.`]
      : ["ok", "Term GWA", `${f2(t2)} ang term GWA mo, pasok sa 1.50.`],
    lowTerm.length ? ["bad", "Walang grade na mas mababa sa 2.00", `Lumampas sa 2.00: ${lowTerm.join(", ")}.`] : ["ok", "Walang grade na mas mababa sa 2.00", "Walang nakitang lumampas sa term na ito."],
    term.auto && rows[S.sel].filter((r) => r[0]).length < counted ? ["warn", "Kumpletong grades", `${counted - rows[S.sel].filter((r) => r[0]).length} subject pa ang walang grade.`] : ["ok", "Kumpletong grades", "Walang kulang na nakita."],
    F.load ? ["ok", "Regular load", "Naka-check na regular load ka."] : ["bad", "Regular load", "Hindi naka-regular load."],
    offense,
  ];

  const setScore = (id, k, v) => setBook({ sc: { ...book.sc, [id]: { ...book.sc[id], [k]: v } } });
  const setList = (items) => setBook({ list: list.map((t, i) => (i === S.sel ? items : t)) });
  const edit = (id, k, v) => setList(list[S.sel].map((s) => (s.id === id ? { ...s, [k]: v } : s)));

  if (!S.course)
    return (
      <div className={S.dark ? "app dark" : "app"}><style>{CSS}</style>
        <div id="pick"><div>
          <h1>Anong course mo?</h1><p>Pumili muna para ma-set up ang dashboard mo.</p>
          {[["it", "BS Information Technology", "Naka-load na agad ang subjects"], ["bach", "Ibang bachelor’s course", "Ikaw ang mag-a-add ng subjects"], ["other", "2-year o ibang program", "Manual na subjects, English honors"]].map(([k, n, d]) => (
            <button key={k} onClick={() => { setYear(null); up({ course: k, sel: S.books[k]?.now ?? 0 }); }}>{n}<small>{d}</small></button>
          ))}
        </div></div>
      </div>
    );

  if (book.now == null)
    return (
      <div className={S.dark ? "app dark" : "app"}><style>{CSS}</style>
        <div id="pick"><div key={year ?? "y"}>
          <h1>{year === null ? "Anong year ka na?" : "Anong sem?"}</h1>
          <p>Current at mga natapos na term lang ang ipapakita.</p>
          {year === null
            ? (S.course === "other" ? [0, 1] : [0, 1, 2, 3]).map((y) => <button key={y} onClick={() => setYear(y)}>{["1st", "2nd", "3rd", "4th"][y]} year</button>)
            : [0, 1].map((n) => <button key={n} onClick={() => { const i = year * 2 + n; up({ sel: i, books: { ...S.books, [S.course]: { ...book, now: i } } }); setYear(null); setTab("Grades"); }}>{["1st", "2nd"][n]} semester</button>)}
          <button onClick={() => (year === null ? up({ course: "" }) : setYear(null))}>← Bumalik</button>
        </div></div>
      </div>
    );

  return (
    <div className={S.dark ? "app dark" : "app"}><style>{CSS}</style>
      <header><div className="w">
        <h1>STI Global City grade calculator</h1>
        <div className="stats">
          <div><Count v={term.v} />Semestral GWA</div>
          <div><Count v={all.v} />Cumulative GWA</div>
        </div>
        <Journey c={c} tiers={tiers} />
        <button onClick={() => up({ course: "" })}>Palitan ang course</button>
        <button onClick={() => setBook({ now: null })}>Palitan ang year/sem</button>
        <button onClick={() => up({ dark: !S.dark })}>Dark mode</button>
        <button onClick={(e) => { const b = e.currentTarget; if (b.dataset.armed) return setS(START); b.dataset.armed = "1"; b.textContent = "Tap ulit para burahin"; setTimeout(() => { delete b.dataset.armed; b.textContent = "Start fresh"; }, 3000); }}>Start fresh</button>
      </div></header>
      <main className="w">
      <nav>{["Grades", "All terms", "Honors", "Guide"].map((t) => <button key={t} aria-selected={tab === t} onClick={() => setTab(t)}><svg aria-hidden="true" viewBox="0 0 24 24"><path d={{ Grades: "M4 20h4L19 9l-4-4L4 16z", "All terms": "M4 6h16M4 12h16M4 18h16", Honors: "M12 3l3 6 6 1-4.500 4 1 6-5.500-3-5.500 3 1-6L3 10l6-1z", Guide: "M5 4h14v16H5zM9 9h6M9 13h6" }[t]} /></svg>{t}</button>)}</nav>
      <section key={tab}>
        {tab === "Grades" && <>
          <select value={S.sel} onChange={(e) => up({ sel: +e.target.value })}>{TERMS.slice(0, now + 1).map((t, i) => <option key={t} value={i}>{t}{i === now ? " (current)" : ""}</option>)}</select>
          <Scan key={`${S.course}-${S.sel}`} subjects={list[S.sel]} onApply={(found) => {
            const sc = { ...book.sc };
            found.forEach(({ id, p, m, pf, f }) => { sc[id] = { ...sc[id], p, m, pf, f }; });
            setBook({ sc });
          }} />
          {(() => {
            const counted = list[S.sel].filter((s) => !mark(s));
            const done = counted.filter((s) => grade(scoreOf(s), cuts).g).length;
            return <div className="card progress"><b>{TERMS[S.sel]}</b><span>{done} of {counted.length} subjects may grade na{done && done === counted.length ? ", kumpleto na" : ""}</span><div className="bar"><i style={{ width: `${counted.length ? (done / counted.length) * 100 : 0}%` }} /></div></div>;
          })()}
          <div className="list">
            {list[S.sel].map((s) => {
              const sc = book.sc[s.id] || {};
              const r = grade(scoreOf(s), cuts);
              return (
                <details className={`card ${mark(s) ? "ex" : !r.g ? "" : r.g <= 1.5 ? "best" : r.g <= 3 ? "pass" : "fail"}`} key={s.id} open={open === s.id}>
                  <summary onClick={(e) => { e.preventDefault(); setOpen(open === s.id ? null : s.id); }}>
                    <span><b>{s.name || "Bagong subject"}</b><small>{s.units} units</small></span>
                    <strong>{mark(s) || (r.g ? r.g.toFixed(2) : "＋")}</strong>
                  </summary>
                  {!it && <div className="row">
                    <label>Subject<input value={s.name} onChange={(e) => edit(s.id, "name", e.target.value)} /></label>
                    <Num label="Units" value={s.units} onChange={(v) => edit(s.id, "units", v)} />
                    <button aria-label="Remove subject" onClick={() => setList(list[S.sel].filter((x) => x.id !== s.id))}>✕</button>
                  </div>}
                  <div className="scores">
                    {[["p", "Prelim"], ["m", "Midterm"], ["pf", "Pre-fin"], ["f", "Finals"]].filter(([k]) => !isCap(s) || k === "f").map(([k, n]) => <Num key={k} label={n} value={sc[k]} onChange={(v) => setScore(s.id, k, v)} />)}
                  </div>
                  <select disabled={!!s.fixed} value={mark(s)} onChange={(e) => setScore(s.id, "mark", e.target.value)}>
                    {["", "NSTP", "P", "F", "DRP", "E", "INC"].map((m) => <option key={m} value={m}>{m ? `${m} (excluded)` : "Counted in GWA"}</option>)}
                  </select>
                  {!mark(s) && r.g && <p className={r.g > 3 ? "bad" : "good"}>{r.pct.toFixed(2)}% → {r.g.toFixed(2)}</p>}
                  {!mark(s) && !r.g && r.head !== undefined && <p>Finals needed: {G.map((g, i) => {
                    const n = Math.ceil(((cuts[i] - 0.005 - r.head) / 0.4) * 100 - 1e-7) / 100;
                    return <span className="chip" key={g}>{g.toFixed(2)}: {n > 100 ? "out of reach" : n <= 0 ? "secured" : n.toFixed(2)}</span>;
                  })}</p>}
                </details>
              );
            })}
          </div>
          {!it && <button className="add" onClick={() => { const id = `u${Date.now()}`; setList([...list[S.sel], { id, name: "", units: 3 }]); setOpen(id); }}>Add subject</button>}
        </>}
        {tab === "All terms" && <div className="grid">{perTerm.slice(0, now + 1).map((t, i) => {
          const m = book.man[i] || {};
          const set = (k) => (v) => setBook({ man: { ...book.man, [i]: { ...m, [k]: v } } });
          return <div className="card" key={TERMS[i]}><h3>{TERMS[i]}</h3>
            {t.auto ? <p>GWA {f2(t.v)} ({t.u} units)</p> : <div className="row">
              {it ? <p>{t.units} units</p> : <Num label="Units" value={m.u} onChange={set("u")} />}
              <Num label="Term GWA" value={m.g} onChange={set("g")} />
            </div>}
          </div>;
        })}</div>}
        {tab === "Honors" && <div className="grid">
          <Status title={S.course === "other" ? "Honors standing" : "Latin honor standing"} checks={honorChecks} />
          <Status title="Dean’s List (this term)" checks={deanChecks} />
          <div className="card"><h3>Eligibility checks</h3>
            {[["under2", "May grade na mas mababa sa 2.00"], ["new25", "Admit year SY 2025–2026 o mas bago"], ["res", "75% ng units ay sa STI"], ["disc", "May major offense"], ["inc", "May unresolved INC"], ["load", "Regular load"]].map(([k, n]) => <Check key={k} label={n} on={F[k]} set={flag(k)} />)}
          </div>
          <div className="card"><h3>Can I still get it?</h3>
            {it ? <p>{remain} units pa ang walang grade.</p> : <Num label="Remaining units" value={book.remain} onChange={(v) => setBook({ remain: v })} />}
            {remain > 0 && tiers.map(([n, T]) => {
              const q = (T * (all.u + remain) - all.w) / remain;
              return <p key={n}><b>{n}:</b> {q < 1 ? "mathematically unreachable" : q >= 3 ? "pass every unit" : `${(Math.floor(q * 100 + 1e-7) / 100).toFixed(2)} or better`}</p>;
            })}
          </div>
        </div>}
        {tab === "Guide" && <div className="grid">
          <div className="card"><h3>Requirement grades para sa Latin honors</h3>
            <p>Summa: 1.00–1.10<br />Magna: 1.11–1.30<br />Cum Laude: 1.31–1.50</p>
            <p>Walang grade na mas mababa sa 2.00 (admit SY 2025–2026 pataas), 75% ng units sa STI, at walang major offense. Mag-apply sa Registrar sa final term.</p>
          </div>
          <div className="card"><h3>Grading scale</h3>
            <Check label="Older 2024 scale" on={S.legacy} set={(v) => up({ legacy: v })} />
            {S.legacy && <p className="warn">69.50 passing lang ang confirmed; placeholder ang ibang cutoffs.</p>}
            {G.map((g, i) => <p key={g}>{cuts[i].toFixed(2)}% pataas = {g.toFixed(2)}</p>)}
            <p>Mas mababa = 5.00</p>
          </div>
        </div>}
        <small>Unofficial. I-verify sa STI Global City Registrar at sa latest Student Handbook.</small>
      </section>
      </main>
    </div>
  );
}

const CSS = String.raw`@import url('https://fonts.googleapis.com/css2?family=Barlow:wght@400;600&family=Barlow+Semi+Condensed:wght@700&display=swap');
.app{--bg:#eef2f8;--card:#fff;--ink:#12213d;--mute:#56647e;--line:#cfd8e8;--blue:#0b3d91;--gold:#ffd100;--link:#0b3d91;--ok:#157347;--warn:#8a5a00;--bad:#b3261e;min-height:100vh;background:var(--bg);color:var(--ink);font:16px/1.45 Barlow,system-ui,sans-serif}
.app.dark{--bg:#081226;--card:#111f3b;--ink:#eef3ff;--mute:#a5b3cf;--line:#2a3b61;--link:#ffd100;--ok:#6fd49b;--warn:#ffc857;--bad:#ff8f87;color-scheme:dark}
*{box-sizing:border-box}
body{margin:0}
header{background:var(--blue);color:#fff;border-bottom:6px solid var(--gold);padding:18px}
.w{max-width:860px;margin:auto}h1,h2,h3,.big{font-family:'Barlow Semi Condensed',Barlow,sans-serif;margin:0}
h1{font-size:1.5rem}h2{font-size:1.25rem;margin:18px 0 8px}
.stats{display:flex;gap:32px;margin:12px 0}.big{font-size:2.8rem;line-height:1;color:var(--gold)}
button,input,select{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:6px;padding:8px;min-width:0}
input,select{width:100%}input[type=checkbox]{width:auto;margin-right:8px}
button{cursor:pointer;font-weight:600}:focus-visible{outline:3px solid var(--gold);outline-offset:1px}
nav{display:flex;overflow-x:auto;gap:4px;position:sticky;top:env(safe-area-inset-top,0);background:var(--bg);padding:8px 0;z-index:2}
nav button{white-space:nowrap;flex:1}nav button[aria-selected=true]{background:var(--blue);color:#fff;border-color:var(--gold)}
main{padding:0 12px 24px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px;margin-bottom:10px}
.g{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:8px}.top{display:grid;grid-template-columns:1fr 70px auto;gap:8px}
label{font-size:.85rem;color:var(--mute);display:block}label.c{font-size:1rem;color:var(--ink);margin:6px 0}
.res{margin-top:8px}.chips{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:.9rem}
.ok{color:var(--ok)}.warn{color:var(--warn)}.bad{color:var(--bad)}.m{color:var(--mute);font-size:.9rem}
.row{display:grid;grid-template-columns:1fr 75px 85px auto;gap:6px;margin-bottom:6px}
table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid var(--line);padding:6px;text-align:left}
@media(max-width:520px){.g{grid-template-columns:repeat(2,1fr)}}
input:not([type=checkbox]),select,button{min-height:48px}label.c{display:flex;align-items:center;min-height:40px}label.c input{width:22px;height:22px;flex:none}
#pick{position:fixed;inset:0;z-index:20;overflow:auto;background:var(--blue);color:#fff;padding:calc(32px + env(safe-area-inset-top,0px)) 20px calc(24px + env(safe-area-inset-bottom,0px))}#pick[hidden]{display:none}
#pick div{max-width:420px;margin:auto}#pick button{display:block;width:100%;margin-top:12px;padding:14px;text-align:left;border:2px solid var(--gold)}#pick small{display:block;font-weight:400;color:var(--mute)}
@media(max-width:600px){nav{position:fixed;top:auto;bottom:0;left:0;right:0;margin:0;padding:6px 6px calc(6px + env(safe-area-inset-bottom,0px));border-top:2px solid var(--gold)}nav button{font-size:.9rem;padding:4px}main{padding-bottom:96px}header{padding:12px}.big{font-size:2.4rem}header button{font-size:.85rem;min-height:40px!important;padding:4px 8px;margin-top:4px}}
header{position:relative;overflow:hidden;background:linear-gradient(135deg,#06245c,#0b3d91 55%,#1766c9);border:0;border-radius:0 0 28px 28px;box-shadow:0 10px 30px #06245c40}
header::before,header::after{content:"";position:absolute;width:260px;height:260px;border-radius:50%;background:radial-gradient(circle,#ffd10066,transparent 70%);top:-110px;right:-60px;animation:float 7s ease-in-out infinite alternate;pointer-events:none}
header::after{top:auto;bottom:-170px;left:-70px;right:auto;animation-delay:-3s}header .w{position:relative;z-index:1}
.stats{gap:12px}.stats>div{flex:1;background:#ffffff17;border:1px solid #ffffff30;border-radius:18px;padding:12px 16px;backdrop-filter:blur(8px)}.big{font-variant-numeric:tabular-nums}
header button{background:#ffffff1a;color:#fff;border-color:#ffffff38}
.card{border-radius:18px;padding:16px;box-shadow:0 6px 20px #0b3d9114;transition:box-shadow .25s,border-color .25s}.card:focus-within{border-color:#1766c9;box-shadow:0 8px 28px #1766c933}
button,input,select{border-radius:12px;transition:transform .15s,background-color .25s,box-shadow .25s,border-color .25s}button:active{transform:scale(.95)}input:focus,select:focus{box-shadow:0 0 0 4px #1766c92e}
.add{width:100%;background:var(--gold);color:#06245c;border:0}
nav{border-radius:18px}nav button{border-color:transparent}nav button[aria-selected=true]{background:var(--gold);color:#06245c;box-shadow:0 4px 14px #ffd10066}
section>*,section>div>.card,#pick button{animation:rise .45s cubic-bezier(.2,.8,.2,1) both}
.list>.card:nth-child(2),.list>.card:nth-child(2),#pick button:nth-of-type(2){animation-delay:.07s}.list>.card:nth-child(3),.list>.card:nth-child(3),#pick button:nth-of-type(3){animation-delay:.14s}.list>.card:nth-child(n+4),.list>.card:nth-child(n+4){animation-delay:.2s}
#pick{background:linear-gradient(160deg,#06245c,#0b3d91,#1766c9,#0b3d91);background-size:300% 300%;animation:drift 12s ease infinite}
@media(max-width:600px){nav{border-radius:20px 20px 0 0;box-shadow:0 -6px 24px #06245c2e}}
@keyframes rise{from{opacity:0;transform:translateY(16px)}}@keyframes float{to{transform:translate(-40px,30px) scale(1.25)}}@keyframes drift{50%{background-position:100% 100%}}
@media(prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
.chip{display:inline-block;margin:2px 10px 2px 0}.good{color:var(--ok)}.row{display:flex;gap:6px;align-items:end}.row>label{flex:1}.row>label:first-child{flex:2}.scores{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:8px 0}@media(max-width:520px){.scores{grid-template-columns:repeat(2,1fr)}}
summary{display:flex;justify-content:space-between;align-items:center;gap:12px;cursor:pointer;min-height:44px;list-style:none}summary::-webkit-details-marker{display:none}summary small{display:block;color:var(--mute)}summary strong{font-size:1.3rem;color:var(--link)}details[open] summary{margin-bottom:8px}
html,body,#root{margin:0!important;padding:0!important;width:100%!important;max-width:none!important;min-height:100%;text-align:left}body{display:block!important}
.app{width:100%;position:relative;isolation:isolate}
.app::before,.app::after{content:"";position:fixed;z-index:-1;width:45vmax;height:45vmax;border-radius:50%;pointer-events:none;background:radial-gradient(circle,#1766c933,transparent 65%);top:20%;left:-15vmax;animation:wander 14s ease-in-out infinite alternate}
.app::after{background:radial-gradient(circle,#ffd10030,transparent 65%);left:auto;right:-15vmax;top:50%;animation-delay:-7s}
.w{max-width:1280px;padding-left:clamp(12px,3vw,40px);padding-right:clamp(12px,3vw,40px)}header{padding-left:0;padding-right:0}
.list,.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:14px;align-items:start;margin:12px 0}.list>.card,.grid>.card{margin:0}
.card{background:color-mix(in srgb,var(--card) 82%,transparent);backdrop-filter:blur(14px);transition:translate .25s,box-shadow .25s,border-color .25s}
@media(hover:hover){.card:hover{translate:0 -5px;box-shadow:0 16px 36px #0b3d9133;border-color:#1766c9}button:hover{filter:brightness(1.12)}}
h1{font-size:clamp(1.4rem,3vw,2.2rem);width:fit-content;background:linear-gradient(90deg,#fff 35%,#ffd100 50%,#fff 65%) 0/250% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:shine 6s linear infinite}
.meter{height:6px;border-radius:9px;background:#ffffff26;overflow:hidden;margin:8px 0 4px}.meter i{display:block;height:100%;border-radius:9px;background:linear-gradient(90deg,#ffd100,#fff3a6);transition:width .9s cubic-bezier(.2,.8,.2,1)}
details[open]>:not(summary){animation:rise .35s both}summary strong{transition:transform .25s}details[open] summary strong{transform:scale(1.25)}
.grid>.card:nth-child(2){animation-delay:.07s}.grid>.card:nth-child(3){animation-delay:.14s}.grid>.card:nth-child(n+4){animation-delay:.21s}
@keyframes wander{to{transform:translate(12vw,-14vh) scale(1.25)}}@keyframes shine{from{background-position:100% 0}to{background-position:-150% 0}}
@media(prefers-reduced-motion:reduce){.app *,.app::before,.app::after{animation:none!important;transition:none!important}h1{color:#fff}}
.scan{margin-top:12px;animation:rise .3s both}.shot{position:relative;overflow:hidden;border-radius:14px;border:2px solid var(--blue);max-height:220px}.shot img{display:block;width:100%;max-height:216px;object-fit:cover;object-position:top;opacity:.75}
.shot i{position:absolute;left:0;right:0;top:0;height:46px;background:linear-gradient(transparent,#ffd10080);border-bottom:3px solid #ffd100;box-shadow:0 8px 18px #ffd10088;animation:sweep 1.6s ease-in-out infinite alternate}
.bar{height:12px;border-radius:9px;background:var(--line);overflow:hidden;margin-top:12px}.bar i{display:block;height:100%;background:linear-gradient(90deg,#1766c9,#ffd100);transition:width .4s}.scan p{display:flex;justify-content:space-between;gap:10px;margin:8px 0 2px}
@keyframes sweep{from{transform:translateY(-46px)}to{transform:translateY(180px)}}
header{padding-top:28px;padding-bottom:28px}header .stats{gap:18px;margin:22px 0}header .stats>div{padding:18px 20px}header button{margin:0 10px 10px 0;padding:10px 16px}
main.w{padding-top:22px}nav{gap:10px;padding:10px 0;margin-bottom:18px}
section>*{margin-bottom:22px}section>.card{padding:22px}section>.list,section>.grid{gap:22px;margin:22px 0}.list>.card,.grid>.card{padding:22px;margin:0}
.scores{gap:14px;margin:16px 0}.row{gap:12px}.card h3{margin-bottom:12px}
@media(max-width:600px){header{padding:20px 6px}header .stats{gap:12px;margin:18px 0}header .stats>div{padding:14px}header button{margin:0 6px 8px 0}nav{margin:0;padding:10px 10px calc(10px + env(safe-area-inset-bottom));gap:6px}main.w{padding-top:16px;padding-bottom:110px}section>*{margin-bottom:18px}section>.list,section>.grid{gap:16px}.list>.card,.grid>.card,section>.card{padding:18px}}
.journey{margin:0 0 22px;padding:18px 20px;border-radius:20px;background:#ffffff17;border:1px solid #ffffff30}.journey p{margin:0 0 30px;font-weight:600;font-size:1.05rem}
.track{position:relative;height:10px;border-radius:9px;background:#ffffff2b;margin:0 14px 24px}.track i{position:absolute;inset:0 auto 0 0;border-radius:9px;background:linear-gradient(90deg,#6fd4ff,#ffd100);transition:width 1s}
.track span{position:absolute;top:-7px;translate:-50% 0;font-size:1.1rem;color:#c3cde6;transition:.4s}.track span.hit{color:#ffd100;text-shadow:0 0 12px #ffd100}.track b{position:absolute;bottom:8px;translate:-50% 0;font-size:1.5rem;transition:left 1s;animation:hop 1.8s ease-in-out infinite}
.legend{display:flex;flex-wrap:wrap;gap:6px 16px;margin-bottom:8px}.journey>small{opacity:.75}
nav em{display:block;font-style:normal;font-size:1.25rem;line-height:1.2}nav button{padding:8px 4px}
.list>details{border-left:6px solid var(--line)}.list>details.best{border-left-color:#ffb800}.list>details.pass{border-left-color:#1a9a5b}.list>details.fail{border-left-color:#d93a30}.list>details.ex{opacity:.78}
summary strong{min-width:64px;text-align:center;padding:6px 12px;border-radius:999px;background:color-mix(in srgb,var(--link) 12%,transparent)}.best summary strong{background:#ffd100;color:#06245c}
.progress span{display:block;color:var(--mute);margin-top:4px}.progress .bar{margin-top:10px}
@keyframes hop{50%{transform:translateY(-6px)}}
nav svg{display:block;width:22px;height:22px;margin:0 auto 2px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.track span{top:-3px;width:16px;height:16px;border-radius:50%;background:#c3cde6;border:3px solid #06245c}.track span.hit{background:#ffd100;box-shadow:0 0 12px #ffd100}.track b{bottom:12px;width:14px;height:14px;border-radius:50% 50% 50% 0;rotate:-45deg;background:#fff}
@keyframes hop{50%{transform:translate(3px,3px)}}
.checks{list-style:none;padding:0;margin:14px 0 0}.checks li{display:grid;grid-template-columns:1fr auto;gap:4px 12px;padding:12px 0 12px 12px;border-top:1px solid var(--line);border-left:4px solid var(--ok)}.checks li.warn{border-left-color:var(--warn)}.checks li.bad{border-left-color:var(--bad)}
.checks em{font-style:normal;font-weight:600;font-size:.85rem;color:var(--ok)}.checks .warn em{color:var(--warn)}.checks .bad em{color:var(--bad)}.checks span{grid-column:1/-1;color:var(--mute)}
`;