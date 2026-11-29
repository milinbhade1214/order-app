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

export async function onRequestGet(context) {
  const reqUrl = new URL(context.request.url);
  let target = (reqUrl.searchParams.get('url') || '').trim();
  if (!target) return Response.json({ ok: false, error: 'Missing url parameter' }, { status: 400 });

  target = target.replace(/^https:\/\//i, 'https://');

  let parsedTarget;
  try {
    parsedTarget = new URL(target);
  } catch (e) {
    return Response.json({ ok: false, error: 'Invalid URL' }, { status: 400 });
  }

  if (parsedTarget.protocol !== 'https:' || !ALLOWED_HOSTS.has(parsedTarget.hostname.toLowerCase())) {
    return Response.json({ ok: false, error: 'Only Google Maps URLs are supported' }, { status: 400 });
  }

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
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9'
        }
      });
      lastRes = res;

      const loc = res.headers.get('location');
      if (loc) {
        const nextUrl = new URL(loc, currentUrl).toString();
        const fromLoc = parseCoords(nextUrl);
        if (fromLoc) {
          return Response.json({ ok: true, lat: fromLoc.lat, lng: fromLoc.lng, resolvedUrl: nextUrl });
        }
        try {
          const u = new URL(nextUrl);
          const cont = u.searchParams.get('continue');
          if (cont) {
            const fromCont = parseCoords(decodeURIComponent(cont));
            if (fromCont) {
              return Response.json({ ok: true, lat: fromCont.lat, lng: fromCont.lng, resolvedUrl: cont });
            }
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
      if (fromBody) {
        return Response.json({ ok: true, lat: fromBody.lat, lng: fromBody.lng, resolvedUrl: currentUrl });
      }
    }

    return Response.json({ ok: false, error: 'No coordinates found in link', resolvedUrl: currentUrl });
  } catch (err) {
    return Response.json({ ok: false, error: 'Failed to resolve link' }, { status: 502 });
  }
}
