// Cloudflare Pages Function: resolves Google Maps short links (maps.app.goo.gl, share.google, etc.)
// AND falls back to free OpenStreetMap Nominatim geocoding for text addresses

const ALLOWED_HOSTS = new Set([
  'maps.app.goo.gl',
  'goo.gl',
  'share.google',
  'g.co',
  'g.page',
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
    /center=(-?\d+\.\d+)(?:,|%2C|%252C)\s*(-?\d+\.\d+)/i,
    /@(-?\d+\.\d+),(-?\d+\.\d+)/,
    /[?&](?:q|ll|sll)=(-?\d+\.\d+)(?:,|%2C|%252C)\s*(-?\d+\.\d+)/i,
    /\/(?:search|place)\/(-?\d+\.\d+),\s*\+?(-?\d+\.\d+)/,
    /\[null,null,(-?\d+\.\d+),(-?\d+\.\d+)\]/
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (m) {
      const lat = parseFloat(m[1]);
      const lng = parseFloat(m[2]);
      if (!isNaN(lat) && !isNaN(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat !== 0 || lng !== 0)) {
        return { lat, lng };
      }
    }
  }
  return null;
}

async function geocodeAddress(address) {
  const raw = String(address || '').trim();
  if (!raw) return null;
  const queryText = /nagpur/i.test(raw) ? raw : (raw + ', Nagpur, Maharashtra, India');
  try {
    const nomUrl = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=' + encodeURIComponent(queryText);
    const r = await fetch(nomUrl, {
      headers: { 'User-Agent': 'OrderDeskApp/1.0 (local-delivery-planner)' }
    });
    if (!r.ok) return null;
    const arr = await r.json();
    if (Array.isArray(arr) && arr[0] && arr[0].lat && arr[0].lon) {
      const lat = parseFloat(arr[0].lat);
      const lng = parseFloat(arr[0].lon);
      if (!isNaN(lat) && !isNaN(lng)) return { lat, lng, approx: true };
    }
  } catch (e) {}
  return null;
}

export async function onRequestGet(context) {
  const reqUrl = new URL(context.request.url);
  let target = (reqUrl.searchParams.get('url') || '').trim();
  const address = (reqUrl.searchParams.get('address') || '').trim();

  if (target) {
    target = target.replace(/^https:\/\//i, 'https://');
    let parsedTarget = null;
    try { parsedTarget = new URL(target); } catch (e) {}

    if (parsedTarget && parsedTarget.protocol === 'https:' && ALLOWED_HOSTS.has(parsedTarget.hostname.toLowerCase())) {
      const direct = parseCoords(target);
      if (direct) return Response.json({ ok: true, lat: direct.lat, lng: direct.lng, resolvedUrl: target });

      try {
        let currentUrl = target;
        let lastRes = null;

        for (let hop = 0; hop < 6; hop++) {
          const res = await fetch(currentUrl, {
            method: 'GET',
            redirect: 'manual',
            headers: {
              'User-Agent': 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
              'Accept-Language': 'en-US,en;q=0.9'
            }
          });
          lastRes = res;

          const loc = res.headers.get('location');
          if (loc) {
            const nextUrl = new URL(loc, currentUrl).toString();
            const fromLoc = parseCoords(nextUrl);
            if (fromLoc) return Response.json({ ok: true, lat: fromLoc.lat, lng: fromLoc.lng, resolvedUrl: nextUrl });
            try {
              const u = new URL(nextUrl);
              const cont = u.searchParams.get('continue');
              if (cont) {
                const fromCont = parseCoords(decodeURIComponent(cont));
                if (fromCont) return Response.json({ ok: true, lat: fromCont.lat, lng: fromCont.lng, resolvedUrl: cont });
              }
            } catch (e) {}
            currentUrl = nextUrl;
            continue;
          }
          break;
        }

        if (lastRes) {
          const body = await lastRes.text();
          const fromBody = parseCoords(body);
          if (fromBody) return Response.json({ ok: true, lat: fromBody.lat, lng: fromBody.lng, resolvedUrl: currentUrl });
        }
      } catch (e) {}
    }
  }

  // Fallback: geocode text address cleanly if link had no coordinates (e.g. share.google)
  if (address) {
    const geo = await geocodeAddress(address);
    if (geo) return Response.json({ ok: true, lat: geo.lat, lng: geo.lng, approx: true });
  }

  return Response.json({ ok: false, error: 'No coordinates found' });
}
