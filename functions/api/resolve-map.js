const ALLOWED_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'maps.google.com',
  'www.google.com',
  'google.com',
  'maps.google.co.in',
  'www.google.co.in'
]);

function parseCoords(text) {
  const s = String(text || '');
  const patterns = [
    /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/,
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,
    /[?&]q=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i,
    /[?&]ll=(-?\d+\.\d+)(?:,|%2C)\s*(-?\d+\.\d+)/i,
    /\/search\/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/,
    /\/place\/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (!isNaN(lat) && !isNaN(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        return { lat, lng };
      }
    }
  }
  return null;
}

export async function onRequestGet(context) {
  const reqUrl = new URL(context.request.url);
  const target = (reqUrl.searchParams.get('url') || '').trim();
  if (!target) return Response.json({ ok: false, error: 'Missing url parameter' }, { status: 400 });

  let parsedTarget;
  try { parsedTarget = new URL(target); }
  catch (e) { return Response.json({ ok: false, error: 'Invalid URL' }, { status: 400 }); }

  if (parsedTarget.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsedTarget.hostname.toLowerCase())) {
    return Response.json({ ok: false, error: 'Only Google Maps URLs are supported' }, { status: 400 });
  }

  const direct = parseCoords(target);
  if (direct) return Response.json({ ok: true, lat: direct.lat, lng: direct.lng, resolvedUrl: target });

  try {
    const res = await fetch(target, {
      method: 'GET',
      redirect: 'follow',
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; OrderDeskMapResolver/1.0)' }
    });
    let coords = parseCoords(res.url);
    if (!coords) coords = parseCoords(await res.text());
    if (coords) return Response.json({ ok: true, lat: coords.lat, lng: coords.lng, resolvedUrl: res.url });
    return Response.json({ ok: false, error: 'No coordinates found', resolvedUrl: res.url });
  } catch (err) {
    return Response.json({ ok: false, error: 'Failed to resolve link' }, { status: 502 });
  }
}
