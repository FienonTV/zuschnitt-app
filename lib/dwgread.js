// DWG lesen (AutoCAD-Binärformat) im Browser über libredwg (WebAssembly, wird erst beim ersten DWG geladen).
// Ergebnis im gleichen Format wie parseDxf: [{ type, layer, pts:[[x,y]], closed }]
const PAGES = 'https://fienontv.github.io/zuschnitt-app/';

// Bogen von a nach b mit Bulge (tan(Winkel/4)) in Segmente (je ~5°) zerlegen; liefert Zwischenpunkte inkl. b
export function arcPts(a, b, bulge) {
  if (!bulge) return [b];
  const th = 4 * Math.atan(bulge), cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, dx = b[0] - a[0], dy = b[1] - a[1], ch = Math.hypot(dx, dy); if (ch < 1e-9) return [b];
  const R = ch / (2 * Math.sin(Math.abs(th) / 2)), h = R * Math.cos(th / 2) * Math.sign(th); // Mittelpunkt links der Sehne bei bulge>0
  const mx = cx - (dy / ch) * h, my = cy + (dx / ch) * h, a0 = Math.atan2(a[1] - my, a[0] - mx), n = Math.max(2, Math.ceil(Math.abs(th) / (Math.PI / 36))), out = [];
  for (let i = 1; i < n; i++) { const t = a0 + th * (i / n); out.push([mx + Math.abs(R) * Math.cos(t), my + Math.abs(R) * Math.sin(t)]); }
  out.push(b); return out;
}
const arcEnt = (e, layer) => { const a0 = e.startAngle, a1 = e.endAngle > e.startAngle ? e.endAngle : e.endAngle + 2 * Math.PI, n = Math.max(4, Math.ceil((a1 - a0) / (Math.PI / 36))), c = e.center, pts = [];
  for (let i = 0; i <= n; i++) { const t = a0 + (a1 - a0) * (i / n); pts.push([c.x + e.radius * Math.cos(t), c.y + e.radius * Math.sin(t)]); }
  return { type: 'LWPOLYLINE', layer, pts, closed: false }; };

export function entsFromDb(db) {
  const out = [];
  for (const e of db.entities || []) {
    const layer = e.layer ?? '0';
    if (e.type === 'LINE' && e.startPoint && e.endPoint) out.push({ type: 'LINE', layer, pts: [[e.startPoint.x, e.startPoint.y], [e.endPoint.x, e.endPoint.y]], closed: false });
    else if (e.type === 'ARC' && e.center && e.radius > 0) out.push(arcEnt(e, layer));
    else if (e.type === 'CIRCLE' && e.center && e.radius > 0) { const o = arcEnt({ ...e, startAngle: 0, endAngle: 2 * Math.PI }, layer); o.pts.pop(); o.closed = true; out.push(o); }
    else if ((e.type === 'LWPOLYLINE' || /POLYLINE/.test(e.type)) && Array.isArray(e.vertices) && e.vertices.length >= 2) {
      const closed = e.type === 'LWPOLYLINE' ? (e.flag & 512) !== 0 : (e.flag & 1) !== 0;
      let pts = []; e.vertices.forEach((v, i) => { const q = [v.x, v.y]; if (i === 0) pts.push(q); });
      const nv = e.vertices.length; for (let i = 0; i < nv - (closed ? 0 : 1); i++) { const v = e.vertices[i], w = e.vertices[(i + 1) % nv]; const seg = arcPts([v.x, v.y], [w.x, w.y], v.bulge || 0); pts.push(...seg); }
      if (closed) pts.pop(); // letzter Punkt = Startpunkt
      let cl = closed;
      if (!cl && pts.length >= 4 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 0.5) { cl = true; pts = pts.slice(0, -1); } // offen gezeichnet, aber Endpunkt = Startpunkt
      out.push({ type: 'LWPOLYLINE', layer, pts, closed: cl });
    }
  }
  return out;
}

async function loadLib() {
  const inline = typeof document !== 'undefined' && document.getElementById('vendor-pdfjs'); // Büro-Einzeldatei: Bibliothek liegt auf GitHub Pages
  const url = inline ? `${PAGES}lib/vendor/libredwg/dist/libredwg-web.js` : new URL('lib/vendor/libredwg/dist/libredwg-web.js', document.baseURI).href;
  let mod; try { mod = await import(/* @vite-ignore */ url); } catch (e) { throw new Error(inline ? 'DWG-Leser konnte nicht geladen werden (Internet nötig, oder Datei als DXF speichern).' : 'DWG-Leser konnte nicht geladen werden.'); }
  return mod;
}

export async function parseDwg(buffer, readerForTest) {
  const { LibreDwg, Dwg_File_Type } = readerForTest || await loadLib();
  const lib = await LibreDwg.create();
  const data = lib.dwg_read_data(buffer, Dwg_File_Type.DWG);
  if (!data) throw new Error('DWG konnte nicht gelesen werden.');
  const db = lib.convert(data); try { lib.dwg_free(data); } catch {}
  return entsFromDb(db);
}
