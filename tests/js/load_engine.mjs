// Loads src/engine.js (and optionally src/extras.js) of one sandbox copy in a Node vm with a stub DOM and the real three.js
// (data/vendor/three.min.js, WebGLRenderer stubbed), so the engine's functions can be timed and property-tested.
//   import { loadEngine } from "./load_engine.mjs";
//   const E = loadEngine(root, "bear", { extras: false });   // root holds src/, build/ and data/vendor/
// E.api is window.__shed plus the internals the harness adds (computeFlow, overland, nearestSeg, stepLeaf, ...).
// E.fetches lists every URL the page asked for; fetch never resolves, so the page stays in typical-month flow unless
// E.setLive({id: cfs}) is called, which fills state.live and recomputes.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

export const RELEASED = process.env.WS_RELEASED || path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");   // the folder that holds build/ and data/: this project, or WS_RELEASED
export const dataRoot = (root) => (fs.existsSync(path.join(root, "build")) ? root : RELEASED);
const ORIG_VENDOR = path.join(RELEASED, "data", "vendor");   // this project's own copy

const TRANSLATES = [];
function ctx2d() {
  const g = { translates: TRANSLATES, canvas: null, measureText: (t) => ({ width: 6 * String(t).length }), createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(4 * w * h), width: w, height: h }),
    putImageData() {}, drawImage() {}, fillText() {}, strokeText() {}, setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {},
    closePath() {}, fill() {}, stroke() {}, arc() {}, fillRect() {}, strokeRect() {}, save() {}, restore() {}, translate(x, y) { if (g.translates) g.translates.push([x, y]); }, rotate() {}, scale() {},
    setLineDash() {}, quadraticCurveTo() {}, bezierCurveTo() {}, clip() {}, rect() {} };
  return g;
}
export function stubEl(tag) {
  const el = { tagName: String(tag || "div").toUpperCase(), style: {}, dataset: {}, children: [], childNodes: [], textContent: "", innerHTML: "", value: "", hidden: false,
    open: false, disabled: false, checked: false, id: "", className: "", width: 300, height: 150, clientWidth: 800, clientHeight: 600, offsetWidth: 60, offsetHeight: 16,
    tabIndex: -1, type: "", href: "", download: "", ownerDocument: null, listeners: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild(c) { el.childNodes.push(c); el.children.push(c); return c; }, removeChild() {}, replaceChildren() { el.childNodes = []; el.children = []; },
    querySelector() { return stubEl("details"); }, querySelectorAll() { return []; }, getBoundingClientRect() { return { left: 0, top: 0, width: 800, height: 600, right: 800, bottom: 600 }; },
    setAttribute() {}, getAttribute() { return null; }, removeAttribute() {}, hasAttribute() { return false; }, addEventListener(t, f) { (el.listeners[t] = el.listeners[t] || []).push(f); },
    removeEventListener() {}, dispatchEvent() { return true; }, focus() {}, blur() {}, click() {}, remove() {}, closest() { return null; }, insertBefore(n) { el.childNodes.push(n); return n; },
    select() {}, showModal() {}, close() {}, getContext() { return el._ctx || (el._ctx = ctx2d()); }, toDataURL() { return "data:,"; }, toBlob(cb) { cb(null); },
    scrollIntoView() {}, contains() { return false; }, insertAdjacentHTML() {}, get firstChild() { return el.childNodes[0] || null; }, get lastChild() { return el.childNodes[el.childNodes.length - 1] || null; } };
  return el;
}

export function loadEngine(root, key, opts = {}) {
  const vendor = fs.existsSync(path.join(root, "data", "vendor", "three.min.js")) ? path.join(root, "data", "vendor") : ORIG_VENDOR;
  const three = fs.readFileSync(path.join(vendor, "three.min.js"), "utf8");
  const orbit = fs.readFileSync(path.join(vendor, "OrbitControls.js"), "utf8");
  let engine = fs.readFileSync(path.join(root, "src", "engine.js"), "utf8");
  const data = JSON.parse(fs.readFileSync(path.join(dataRoot(root), "build", `data_${key}.json`), "utf8"));
  // expose internals for the harness (test shim only; the source is not changed)
  const hook = "window.__shed = {";
  if (!engine.includes(hook)) throw new Error("window.__shed hook not found in engine.js");
  // names that an older engine (archive versions) may not have are passed as undefined instead of throwing
  const INTERNALS = ["computeFlow", "overland", "nearestSeg", "stepLeaf", "placeLabels", "buildProfile", "crossSec", "leafPoints", "allLabels", "CONT", "segCum", "H", "mw", "mh", "segPts", "world", "LB", "B_HIGH", "frame", "stepParticles", "labelEls", "gaugeEls", "condEls", "camera", "controls", "AP", "fmtT"];
  engine = engine.replace(hook, hook + INTERNALS.map((n) => `${n}: typeof ${n} === "undefined" ? undefined : ${n}`).join(", ") + ", ");
  const els = {}; const images = []; const fetches = []; const rafs = []; const store = {};
  const now = opts.now || new Date("2026-12-01T12:00:00");
  const ctx = {
    console, Math, JSON, Object, Array, String, Number, Boolean, Set, Map, WeakMap, RegExp, Promise, Error, TypeError, RangeError, Symbol, Date, Intl, isFinite, isNaN, parseFloat, parseInt,
    encodeURIComponent, decodeURIComponent, encodeURI, decodeURI, atob, btoa, TextDecoder, TextEncoder, URL, URLSearchParams, AbortController, Blob,
    Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, Int32Array, Float32Array, Float64Array, Uint8ClampedArray, ArrayBuffer, DataView, BigInt,
    setTimeout: (f, ms, ...a) => { const t = setTimeout(f, ms, ...a); if (t.unref) t.unref(); return t; }, clearTimeout, setInterval: (f, ms) => { const t = setInterval(f, ms); if (t.unref) t.unref(); return t; }, clearInterval,
    performance, requestAnimationFrame: (f) => { rafs.push(f); return rafs.length; }, cancelAnimationFrame() {},
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    location: { hash: opts.hash || "", href: "http://127.0.0.1:8765/page.html", search: "", origin: "http://127.0.0.1:8765", pathname: "/page.html", protocol: "http:" },
    history: { replaceState() {}, pushState() {} },
    navigator: { userAgent: "node-harness", clipboard: { writeText: async () => {} }, geolocation: undefined, language: "en-US" },
    fetch: (url, o) => { fetches.push(String(url)); return new Promise(() => {}); },
    Image: class { constructor() { this.width = 1024; this.height = 768; this._src = ""; images.push(this); } set src(v) { this._src = v; } get src() { return this._src; } addEventListener() {} },
    ImageData: class { constructor(d, w, h) { this.data = d; this.width = w; this.height = h; } },
    matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
    addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; }, alert() {}, print() {}, open() {}, scrollTo() {}, scrollBy() {},
    devicePixelRatio: 1, innerWidth: 1280, innerHeight: 800, screen: { width: 1280, height: 800 },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    CustomEvent: class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } }, Event: class { constructor(t) { this.type = t; } preventDefault() {} },
    DOMParser: class { parseFromString() { return stubEl("html"); } }, MutationObserver: class { observe() {} disconnect() {} },
    HTMLElement: class {}, HTMLCanvasElement: class {}, HTMLImageElement: class {}, Node: class {},
    SHED: data, SHEDS_NAV: opts.nav || [{ key, name: data.name, short: data.name.split(" ")[0], href: "#" }],
  };
  ctx.document = { getElementById: (id) => els[id] || (els[id] = stubEl(id === "map" || id === "profile" ? "canvas" : "div")), createElement: (t) => stubEl(t),
    createElementNS: (ns, t) => stubEl(t), createTextNode: (t) => ({ nodeValue: t, textContent: t }), querySelectorAll: () => [], querySelector: () => stubEl("div"),
    addEventListener() {}, removeEventListener() {}, activeElement: null, documentElement: { style: { setProperty() {} }, clientWidth: 1280, clientHeight: 800 }, body: stubEl("body"), head: stubEl("head"),
    title: "", hidden: false, visibilityState: "visible", fonts: { ready: Promise.resolve() }, readyState: "complete", createEvent: () => ({ initEvent() {} }) };
  ctx.window = ctx; ctx.self = ctx; ctx.globalThis = ctx; ctx.top = ctx; ctx.parent = ctx;
  vm.createContext(ctx);
  vm.runInContext(three, ctx, { filename: "three.min.js" });
  // no WebGL in Node: the renderer is a stub; everything else in three.js (cameras, geometry, raycasting) is real
  vm.runInContext(`THREE.WebGLRenderer = class { constructor() { this.capabilities = { getMaxAnisotropy: () => 1 }; this.outputEncoding = 0; this.renders = 0; this.domElement = document.createElement("canvas"); } setPixelRatio() {} setSize() {} render() { this.renders++; } };`, ctx);
  vm.runInContext(orbit, ctx, { filename: "OrbitControls.js" });
  vm.runInContext(engine, ctx, { filename: "engine.js" });
  if (opts.extras) vm.runInContext(fs.readFileSync(path.join(root, "src", "extras.js"), "utf8"), ctx, { filename: "extras.js" });
  const api = ctx.__shed;
  // the base texture image "loads": computeFlow, drawTexture, resize, updateSourceLine, requestAnimationFrame(frame), loadLive, loadConditions
  const base = images.find((im) => im.src.startsWith("data:image/jpeg"));
  if (base && base.onload) base.onload();
  const E = { api, ctx, els, fetches, fetchesAtLoad: fetches.slice(), rafs, data, images, translates: TRANSLATES,
    setLive(readings, at) { api.state.live = {}; api.state.liveAt = {}; for (const [id, q] of Object.entries(readings)) { api.state.live[id] = q; api.state.liveAt[id] = at || now; } api.state.liveOk = Object.keys(readings).length > 0; api.state.liveTried = true; api.state.mode = "live"; api.computeFlow(); },
    setMode(mode, mult) { api.state.mode = mode; if (mult !== undefined) api.state.mult = mult; api.computeFlow(); },
    frame(dt) { for (const f of rafs.splice(0)) f(performance.now()); },
    setCamera(x, y, z, tx, ty, tz) { api.camera.position.set(x, y, z); api.controls.target.set(tx, ty, tz); api.controls.update(); api.camera.updateMatrixWorld(); api.camera.updateProjectionMatrix(); },
  };
  return E;
}
