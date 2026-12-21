// Reads the distance and time of a run from a GPX file, the kind most watches and running apps can
// export. Only the totals are kept: the route itself (which can show where you live) is never saved.

const R = 6371.0088; // km
const rad = (x) => (x * Math.PI) / 180;
export function haversine(a, b) {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** { km, minutes, start (ISO time or null), points } from the text of a GPX file. */
export function readGpx(text) {
  const src = String(text ?? '');
  if (!/<gpx[\s>]/i.test(src)) throw new Error('That isn\'t a GPX file.');
  const pts = [];
  const re = /<(?:\w+:)?trkpt\b([^>]*)>([\s\S]*?)<\/(?:\w+:)?trkpt>|<(?:\w+:)?trkpt\b([^>]*)\/>/gi;
  let m;
  while ((m = re.exec(src))) {
    const attrs = m[1] ?? m[3] ?? '';
    const lat = Number(/\blat\s*=\s*["']([-\d.eE+]+)["']/.exec(attrs)?.[1]);
    const lon = Number(/\blon\s*=\s*["']([-\d.eE+]+)["']/.exec(attrs)?.[1]);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
    const t = /<(?:\w+:)?time>\s*([^<\s]+)\s*</i.exec(m[2] ?? '')?.[1];
    const time = t && !Number.isNaN(Date.parse(t)) ? Date.parse(t) : null;
    pts.push({ lat, lon, time });
  }
  if (pts.length < 2) throw new Error('That GPX file has no track in it.');
  let km = 0;
  let moving = 0;
  for (let i = 1; i < pts.length; i++) {
    const d = haversine(pts[i - 1], pts[i]);
    // Ignore jumps of more than 1 km between two points: a lost signal, not running.
    if (d > 1) continue;
    km += d;
    if (pts[i].time !== null && pts[i - 1].time !== null) {
      const dt = (pts[i].time - pts[i - 1].time) / 1000;
      if (dt > 0 && dt < 120) moving += dt; // a long gap is a pause, not part of the run
    }
  }
  const times = pts.filter((p) => p.time !== null);
  return {
    km: Math.round(km * 100) / 100,
    minutes: times.length >= 2 ? Math.round(moving / 6) / 10 : null,
    start: times.length ? new Date(times[0].time).toISOString() : null,
    points: pts.length,
  };
}
