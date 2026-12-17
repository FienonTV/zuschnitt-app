// DWG lesen (AutoCAD-Binärformat) im Browser über libredwg (WebAssembly, wird erst beim ersten DWG geladen).
// Ergebnis im gleichen Format wie parseDxf: [{ type, layer, pts:[[x,y]], closed }]
const PAGES = 'https://fienontv.github.io/zuschnitt-app/';

export function entsFromDb(db) {
  const out = [];
  for (const e of db.entities || []) {
    const layer = e.layer ?? '0';
    if (e.type === 'LINE' && e.startPoint && e.endPoint) out.push({ type: 'LINE', layer, pts: [[e.startPoint.x, e.startPoint.y], [e.endPoint.x, e.endPoint.y]], closed: false });
    else if ((e.type === 'LWPOLYLINE' || /POLYLINE/.test(e.type)) && Array.isArray(e.vertices) && e.vertices.length >= 2) {
      const closed = e.type === 'LWPOLYLINE' ? (e.flag & 512) !== 0 : (e.flag & 1) !== 0;
      let pts = e.vertices.map((v) => [v.x, v.y]), cl = closed;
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
