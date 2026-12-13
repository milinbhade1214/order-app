/** Pure helpers for Order Desk — kept free of DOM/Firebase for unit testing. */

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function cleanPhone(phone) {
  return String(phone || '').replace(/[^\d+]/g, '');
}

export function normalizePhone10(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  return digits.length > 10 ? digits.slice(-10) : digits;
}

export function sanitizePhoneInput(val) {
  const raw = String(val || '').trim();
  const hasPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '');
  return (hasPlus ? '+' : '') + digits;
}

export function getWhatsAppDigits(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10) digits = '91' + digits;
  return digits;
}

/** True when digits look like an Indian mobile (last 10 start with 6–9). */
export function isPlausibleIndianMobile(phone) {
  const ten = normalizePhone10(phone);
  return ten.length === 10 && /^[6-9]/.test(ten);
}

/**
 * Find the best Indian mobile candidate in free text.
 * Prefers +91 / 91-prefixed matches, then bare 10-digit mobiles.
 * Returns sanitized display phone (often +91…) or ''.
 */
export function extractPhoneCandidate(text) {
  const s = String(text || '');
  if (!s.trim()) return '';

  const prefer = [];
  const fallback = [];

  const plus91 = s.matchAll(/(?:\+|00)?91[\s\-.]*(?:\d[\s\-.]*){10}/g);
  for (const m of plus91) {
    const ten = normalizePhone10(m[0]);
    if (isPlausibleIndianMobile(ten)) prefer.push('+91' + ten);
  }

  const bare = s.matchAll(/(?<![0-9])([6-9](?:[\s\-.]?\d){9})(?![0-9])/g);
  for (const m of bare) {
    const ten = normalizePhone10(m[1] || m[0]);
    if (isPlausibleIndianMobile(ten)) fallback.push(ten);
  }

  return prefer[0] || fallback[0] || '';
}

function vcardPropValue(line) {
  const raw = String(line || '');
  const colon = raw.indexOf(':');
  if (colon < 0) return '';
  let val = raw.slice(colon + 1).trim();
  // Strip common CHARSET / QUOTED-PRINTABLE prefixes on the value side
  val = val.replace(/^QUOTED-PRINTABLE:/i, '');
  return val.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').trim();
}

function unfoldVCard(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/\n[ \t]/g, '');
}

/**
 * Parse FN + TEL from a vCard (text/vcard / .vcf).
 * Returns { name, phone } — phone sanitized when found.
 */
export function parseVCardContact(text) {
  const unfolded = unfoldVCard(text);
  if (!/BEGIN:VCARD/i.test(unfolded)) return { name: '', phone: '' };

  let fn = '';
  let nGiven = '';
  let nFamily = '';
  const tels = [];

  unfolded.split('\n').forEach((line) => {
    const upper = line.toUpperCase();
    if (upper.startsWith('FN') && (upper[2] === ':' || upper[2] === ';')) {
      fn = vcardPropValue(line);
    } else if (upper.startsWith('N') && (upper[1] === ':' || upper[1] === ';')) {
      const parts = vcardPropValue(line).split(';');
      nFamily = (parts[0] || '').trim();
      nGiven = (parts[1] || '').trim();
    } else if (upper.startsWith('TEL') && (upper[3] === ':' || upper[3] === ';')) {
      const meta = upper.slice(0, upper.indexOf(':'));
      const val = vcardPropValue(line);
      const phone = extractPhoneCandidate(val) || (isPlausibleIndianMobile(val) ? sanitizePhoneInput(val) : '');
      if (!phone) return;
      const rank = /CELL|MOBILE|IPHONE|PREF/.test(meta) ? 0 : (/HOME|WORK/.test(meta) ? 2 : 1);
      tels.push({ phone, rank });
    }
  });

  tels.sort((a, b) => a.rank - b.rank);
  const phone = tels[0] ? sanitizePhoneInput(tels[0].phone) : '';
  const nameFromN = [nGiven, nFamily].filter(Boolean).join(' ').trim();
  const name = (fn || nameFromN).trim();
  return { name, phone };
}

function looksLikePhoneOnlyLine(line) {
  const t = String(line || '').trim();
  if (!t) return false;
  if (/^[A-Za-z]{3,}/.test(t) && !/\d{6,}/.test(t)) return false;
  return !!extractPhoneCandidate(t) || isPlausibleIndianMobile(t);
}

function stripPhoneDecorations(line) {
  return String(line || '')
    .replace(/^(?:phone|mobile|mob|tel|whatsapp|wa|contact|number)\s*[:\-–]?\s*/i, '')
    .trim();
}

function guessNameFromShareLines(lines, phone) {
  const phone10 = normalizePhone10(phone);
  for (const line of lines) {
    let t = String(line || '').trim();
    if (!t) continue;
    t = t.replace(/^(?:name|customer|contact|from)\s*[:\-–]\s*/i, '').trim();
    if (!t) continue;
    if (/^https?:\/\//i.test(t)) continue;
    if (/BEGIN:VCARD|END:VCARD|VERSION:/i.test(t)) continue;
    if (looksLikePhoneOnlyLine(t)) continue;
    // Drop the phone digits if embedded in the same line as a name
    let candidate = t;
    if (phone10) candidate = candidate.replace(new RegExp(phone10.split('').join('[\\s\\-\\.]*')), '').trim();
    candidate = candidate.replace(/[+\d][\d\s\-().]{8,}\d/g, '').replace(/[\s|·,;:/-]+$/g, '').trim();
    if (candidate.length >= 2 && /[\p{L}]/u.test(candidate)) return candidate.slice(0, 80);
  }
  return '';
}

/**
 * Parse WhatsApp / Android share payloads (vCard or plain text) into { name, phone }.
 * Optional extras: { title, url } from Web Share Target fields.
 */
export function parseSharedContactPayload(raw, extras) {
  const extra = extras || {};
  const title = String(extra.title || '').trim();
  const url = String(extra.url || '').trim();
  const fileText = String(extra.fileText || '').trim();
  const chunks = [String(raw || ''), fileText].filter((c) => String(c || '').trim());
  const combined = chunks.join('\n').trim();

  if (/BEGIN:VCARD/i.test(combined) || /BEGIN:VCARD/i.test(fileText)) {
    const fromCard = parseVCardContact(combined || fileText);
    if (fromCard.phone || fromCard.name) {
      return {
        name: fromCard.name || guessNameFromShareLines([title], fromCard.phone),
        phone: fromCard.phone
      };
    }
  }

  const blob = [title, combined, url].filter(Boolean).join('\n');
  const phone = extractPhoneCandidate(blob);
  const lines = blob.split(/\r?\n/).map((l) => stripPhoneDecorations(l)).filter(Boolean);
  let name = guessNameFromShareLines(lines, phone);
  if (!name && title && !looksLikePhoneOnlyLine(title) && !/^https?:\/\//i.test(title)) {
    name = title.replace(/\s+/g, ' ').trim().slice(0, 80);
  }
  return {
    name: name || '',
    phone: phone ? sanitizePhoneInput(phone) : ''
  };
}

function asDate(now) {
  return now instanceof Date ? now : new Date();
}

export function getLocalDateStr(offsetDays = 0, now) {
  const d = new Date(asDate(now).getTime());
  if (offsetDays) d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return y + '-' + m + '-' + day;
}

export function formatDeliveryDateLabel(dateStr, now) {
  if (!dateStr) return 'Today';
  const ref = asDate(now);
  const today = getLocalDateStr(0, ref);
  const tomorrow = getLocalDateStr(1, ref);
  if (dateStr === today) return 'Today';
  if (dateStr === tomorrow) return 'Tomorrow';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

export function isInOrdersTab(ord) {
  if (!ord) return false;
  // Explicit stage wins. Legacy docs without deliveryStage are treated as Delivery
  // only when already delivered; otherwise keep them visible in Orders.
  if (ord.deliveryStage === 'Order') return true;
  if (ord.deliveryStage === 'Delivery') return false;
  return ord.deliveryStatus !== 'Delivered';
}

export function isInDeliveriesTab(ord) {
  return !!(ord && !isInOrdersTab(ord));
}

export function isUpcomingOrder(ord, now) {
  // NOTE: safe with Array#filter — ignores numeric index passed as 2nd arg
  if (!isInDeliveriesTab(ord) || ord.deliveryStatus === 'Delivered') return false;
  const d = ord.deliveryDate || '';
  return !!(d && d > getLocalDateStr(0, asDate(now)));
}

export function isTodayOrDueOrder(ord, now) {
  // NOTE: safe with Array#filter — ignores numeric index passed as 2nd arg
  if (!isInDeliveriesTab(ord) || ord.deliveryStatus === 'Delivered') return false;
  const d = ord.deliveryDate || '';
  return !d || d <= getLocalDateStr(0, asDate(now));
}

export function isDeliveredInDeliveries(ord) {
  return isInDeliveriesTab(ord) && ord.deliveryStatus === 'Delivered';
}

export function getOrderItems(ord) {
  if (!ord) return [];
  if (Array.isArray(ord.items) && ord.items.length > 0) return ord.items;
  return [{ name: ord.fruit || 'Item', quantityKg: Number(ord.quantityKg) || 0, amount: Number(ord.amount) || 0 }];
}

/** Booking-only item list (not MyBillBook inventory). Full SKU names from rate list. */
/** Guess a WhatsApp-friendly emoji from item name when Settings icon is empty. */
export function guessItemIcon(name) {
  const n = String(name || '').toLowerCase();
  if (n.includes('orange')) return '🍊';
  if (n.includes('mosambi')) return '🍈';
  if (n.includes('sitafal') || n.includes('custard')) return '🍏';
  if (n.includes('paneer')) return '🧀';
  if (n.includes('ghee')) return '🧈';
  if (n.includes('loni') || n.includes('butter')) return '🧈';
  if (n.includes('khowa') || n.includes('mawa')) return '🥛';
  if (n.includes('dal') || n.includes('tur') || n.includes('shenga')) return '🫘';
  if (n.includes('container')) return '🫙';
  return '📦';
}

/** Prefer saved catalog/order icon; else guess from name. */
export function resolveItemIcon(it) {
  const raw = String(it?.icon || '').trim();
  if (raw) return raw;
  return guessItemIcon(it?.name);
}

export const DEFAULT_CATALOG_ITEMS = [
  { id: 'cat_buffalo_loni_pure_1_kg', name: 'Buffalo Loni Pure 1 KG', icon: '🧈', unit: 'kg', ratePerKg: 800, active: true, sort: 0 },
  { id: 'cat_cow_pure_loni_1_kg', name: 'Cow Pure Loni 1 KG', icon: '🧈', unit: 'kg', ratePerKg: 1200, active: true, sort: 1 },
  { id: 'cat_ghee_container_plastic_500_ml', name: 'Ghee Container Plastic 500 ML', icon: '🫙', unit: 'kg', ratePerKg: 50, active: true, sort: 2 },
  { id: 'cat_ghee_container_steel_1_kg', name: 'Ghee Container Steel 1 KG', icon: '🫙', unit: 'kg', ratePerKg: 100, active: true, sort: 3 },
  { id: 'cat_ghee_container_steel_2_kg', name: 'Ghee Container Steel 2 KG', icon: '🫙', unit: 'kg', ratePerKg: 150, active: true, sort: 4 },
  { id: 'cat_ghee_container_steel_500_ml', name: 'Ghee Container Steel 500 ML', icon: '🫙', unit: 'kg', ratePerKg: 75, active: true, sort: 5 },
  { id: 'cat_organic_ambiya_mosambi_10_kg', name: 'Organic Ambiya Mosambi 10 KG', icon: '🍈', unit: 'kg', ratePerKg: 1000, active: true, sort: 6 },
  { id: 'cat_organic_ambiya_mosambi_1_kg', name: 'Organic Ambiya Mosambi 1 KG', icon: '🍈', unit: 'kg', ratePerKg: 100, active: true, sort: 7 },
  { id: 'cat_organic_ambiya_mosambi_20_kg', name: 'Organic Ambiya Mosambi 20 KG', icon: '🍈', unit: 'kg', ratePerKg: 2000, active: true, sort: 8 },
  { id: 'cat_organic_ambiya_mosambi_5_kg', name: 'Organic Ambiya Mosambi 5 KG', icon: '🍈', unit: 'kg', ratePerKg: 500, active: true, sort: 9 },
  { id: 'cat_organic_ambiya_orange_10_kg', name: 'Organic Ambiya Orange 10 KG', icon: '🍊', unit: 'kg', ratePerKg: 1000, active: true, sort: 10 },
  { id: 'cat_organic_ambiya_orange_1_kg', name: 'Organic Ambiya Orange 1 KG', icon: '🍊', unit: 'kg', ratePerKg: 100, active: true, sort: 11 },
  { id: 'cat_organic_ambiya_orange_20_kg', name: 'Organic Ambiya Orange 20 KG', icon: '🍊', unit: 'kg', ratePerKg: 2000, active: true, sort: 12 },
  { id: 'cat_organic_ambiya_orange_5_kg', name: 'Organic Ambiya Orange 5 KG', icon: '🍊', unit: 'kg', ratePerKg: 500, active: true, sort: 13 },
  { id: 'cat_organic_sitafal_1_kg', name: 'Organic Sitafal 1 KG', icon: '🍏', unit: 'kg', ratePerKg: 200, active: true, sort: 14 },
  { id: 'cat_organic_tur_dal', name: 'Organic Tur Dal', icon: '🫘', unit: 'kg', ratePerKg: 290, active: true, sort: 15 },
  { id: 'cat_organic_tur_shenga_1_kg', name: 'Organic Tur Shenga 1 KG', icon: '🫘', unit: 'kg', ratePerKg: 100, active: true, sort: 16 },
  { id: 'cat_paneer_1_kg', name: 'Paneer 1 KG', icon: '🧀', unit: 'kg', ratePerKg: 600, active: true, sort: 17 },
  { id: 'cat_pure_desi_buffalo_ghee_1_kg', name: 'Pure Desi Buffalo Ghee 1 KG', icon: '🧈', unit: 'kg', ratePerKg: 1000, active: true, sort: 18 },
  { id: 'cat_pure_desi_cow_ghee_1_kg', name: 'Pure Desi Cow Ghee 1 KG', icon: '🧈', unit: 'kg', ratePerKg: 1600, active: true, sort: 19 },
  { id: 'cat_pure_milk_khowa_1_kg', name: 'Pure Milk Khowa 1 KG', icon: '🥛', unit: 'kg', ratePerKg: 600, active: true, sort: 20 }
];

export function normalizeCatalogItems(list) {
  const raw = Array.isArray(list) ? list : [];
  const out = [];
  raw.forEach((it, idx) => {
    const name = String(it?.name || '').trim();
    if (!name) return;
    const id = String(it?.id || '').trim() || ('cat_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 24) + '_' + idx);
    const icon = String(it?.icon || '').trim() || guessItemIcon(name);
    out.push({
      id,
      name,
      icon,
      unit: String(it?.unit || 'kg').trim() || 'kg',
      ratePerKg: Math.max(0, Number(it?.ratePerKg) || 0),
      active: it?.active === false ? false : true,
      sort: Number.isFinite(Number(it?.sort)) ? Number(it.sort) : idx
    });
  });
  out.sort((a, b) => (a.sort - b.sort) || a.name.localeCompare(b.name));
  return out;
}

export function getActiveCatalogItems(list) {
  return normalizeCatalogItems(list).filter((it) => it.active !== false);
}

export function findCatalogItemByName(list, name) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return null;
  return getActiveCatalogItems(list).find((it) => it.name.toLowerCase() === key) || null;
}

export function calcLineAmount(quantityKg, ratePerKg) {
  const q = Number(quantityKg) || 0;
  const r = Number(ratePerKg) || 0;
  if (q <= 0 || r <= 0) return 0;
  return Math.round(q * r);
}

/** Split one CSV line, honoring double-quoted fields. */
export function splitCsvLine(line) {
  const s = String(line || '');
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '"') {
      if (inQuotes && s[i + 1] === '"') { cur += '"'; i += 1; }
      else inQuotes = !inQuotes;
      continue;
    }
    if (ch === ',' && !inQuotes) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((c) => c.trim());
}

export function parsePriceCell(value) {
  const n = Number(String(value || '').replace(/[₹Rs\s,]/gi, '').trim());
  return Number.isFinite(n) ? n : 0;
}

/**
 * Parse MyBillBook-style rate list / CSV into catalog rows.
 * Keeps the full item name (no trimming/collapse). Prefer Price over MRP.
 */
export function parseMyBillBookRateList(text) {
  const lines = String(text || '').split(/\r?\n/);
  let headerIdx = -1;
  let nameCol = 0;
  let priceCol = -1;
  let mrpCol = -1;
  for (let i = 0; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    const lower = cols.map((c) => c.trim().toLowerCase());
    if (lower.includes('name') && (lower.includes('price') || lower.includes('mrp') || lower.includes('selling price'))) {
      headerIdx = i;
      nameCol = lower.indexOf('name');
      priceCol = lower.findIndex((c) => c === 'price' || c === 'selling price' || c === 'sale price');
      mrpCol = lower.indexOf('mrp');
      break;
    }
  }

  const seen = new Map();
  const start = headerIdx >= 0 ? headerIdx + 1 : 0;
  for (let i = start; i < lines.length; i++) {
    const raw = String(lines[i] || '').trim();
    if (!raw) continue;
    if (/^(company name|phone|rate list|dated)\b/i.test(raw)) continue;
    const cols = splitCsvLine(raw);
    if (!cols.length) continue;
    let name = '';
    let price = 0;
    if (headerIdx >= 0) {
      name = String(cols[nameCol] || '').trim();
      const fromPrice = priceCol >= 0 ? parsePriceCell(cols[priceCol]) : 0;
      const fromMrp = mrpCol >= 0 ? parsePriceCell(cols[mrpCol]) : 0;
      price = fromPrice > 0 ? fromPrice : fromMrp;
    } else if (cols.length === 1 && /\t/.test(raw)) {
      const parts = raw.split(/\t+/);
      name = String(parts[0] || '').trim();
      price = parsePriceCell(parts[1]);
    } else {
      name = String(cols[0] || '').trim();
      price = parsePriceCell(cols[cols.length - 1]);
    }
    if (!name || /^(name|code|mrp|price)$/i.test(name)) continue;
    if (price < 0) continue;
    const key = name.toLowerCase();
    seen.set(key, {
      id: 'cat_' + name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 48),
      name,
      icon: guessItemIcon(name),
      unit: 'kg',
      ratePerKg: Math.max(0, price),
      active: true,
      sort: seen.size
    });
  }

  return [...seen.values()];
}

export function mergeCatalogImport(existing, imported, opts) {
  const options = opts || {};
  const incoming = normalizeCatalogItems(imported);
  if (options.replace) return incoming;
  const map = new Map();
  normalizeCatalogItems(existing).forEach((it) => map.set(it.name.toLowerCase(), { ...it }));
  incoming.forEach((imp) => {
    const key = imp.name.toLowerCase();
    if (map.has(key)) {
      const cur = map.get(key);
      map.set(key, {
        ...cur,
        ratePerKg: Number(imp.ratePerKg) > 0 ? Number(imp.ratePerKg) : cur.ratePerKg,
        icon: cur.icon || imp.icon || guessItemIcon(cur.name),
        active: true
      });
    } else {
      map.set(key, { ...imp, sort: map.size });
    }
  });
  return normalizeCatalogItems([...map.values()]);
}

export function getOrderTotal(ord) {
  if (!ord) return 0;
  if (typeof ord.totalAmount === 'number' && !isNaN(ord.totalAmount)) return ord.totalAmount;
  const itemsSum = getOrderItems(ord).reduce((sum, it) => sum + (Number(it.amount) || 0), 0);
  const del = Number(ord.deliveryCharge) || 0;
  if (itemsSum > 0 || del > 0) return itemsSum + del;
  return Number(ord.amount) || 0;
}

/** @deprecated Prefer resolveItemIcon / formatOrderItemLine; kept for older UI call sites. */
export function formatItemEmoji(name) {
  return guessItemIcon(name) + ' ';
}

/** Format qty for display (trim trailing zeros: 0.5, 2, 1.5). */
export function formatQty(qty) {
  const n = Number(qty);
  if (!Number.isFinite(n) || n <= 0) return '';
  const rounded = Math.round(n * 1000) / 1000;
  return String(rounded);
}

/** One order line for WhatsApp / UI: "- 🍊 Item name x quantity". */
export function formatOrderItemLine(it) {
  const name = String(it?.name || '').trim();
  const qtyText = formatQty(it?.quantityKg);
  if (!name) return '';
  const icon = resolveItemIcon(it);
  const body = qtyText ? (name + ' x ' + qtyText) : name;
  return '- ' + icon + ' ' + body;
}

/** Order items as a list (newline) for WhatsApp / labels. */
export function formatOrderSummaryText(ord) {
  return getOrderItems(ord).map(formatOrderItemLine).filter(Boolean).join('\n');
}

/** Clamp stars to 1–5 integers; 0 means unset. */
export function clampStars(n) {
  const v = Math.round(Number(n));
  if (!Number.isFinite(v) || v < 1) return 0;
  return Math.min(5, v);
}

export function formatStarsText(stars) {
  const n = clampStars(stars);
  if (!n) return '—';
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

export function averageStars(ratings) {
  const list = Array.isArray(ratings) ? ratings : [];
  const vals = list.map((r) => clampStars(r?.stars)).filter((n) => n > 0);
  if (!vals.length) return 0;
  return Math.round((vals.reduce((s, n) => s + n, 0) / vals.length) * 10) / 10;
}

export function buildRatingItemsFromOrder(ord) {
  return getOrderItems(ord).map((it) => ({
    name: String(it.name || 'Item').trim() || 'Item',
    quantityKg: Number(it.quantityKg) || 0
  }));
}

export function findLeadByPhone(leads, phone) {
  const want = normalizePhone10(phone);
  if (!want) return null;
  const list = Array.isArray(leads) ? leads : [];
  return list.find((l) => normalizePhone10(l.phone) === want) || null;
}

/** Search leads as customers by name/phone/area (case-insensitive). */
export function searchCustomers(leads, query, limit = 12) {
  const q = String(query || '').trim().toLowerCase();
  const list = Array.isArray(leads) ? leads : [];
  if (!q) {
    return list
      .slice()
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, limit);
  }
  const phoneQ = q.replace(/\D/g, '');
  return list
    .filter((l) => {
      const name = String(l.name || '').toLowerCase();
      const phone = String(l.phone || '');
      const area = String(l.area || l.address || '').toLowerCase();
      if (name.includes(q) || area.includes(q)) return true;
      if (phoneQ && phone.replace(/\D/g, '').includes(phoneQ)) return true;
      return false;
    })
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .slice(0, limit);
}

export function getOrdersForCustomer(orders, leadOrPhone) {
  const list = Array.isArray(orders) ? orders : [];
  if (!leadOrPhone) return [];
  if (typeof leadOrPhone === 'object' && leadOrPhone.id) {
    const id = leadOrPhone.id;
    const phone = normalizePhone10(leadOrPhone.phone);
    return list
      .filter((o) => o.leadId === id || (phone && normalizePhone10(o.phone) === phone))
      .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  }
  const phone = normalizePhone10(leadOrPhone);
  if (!phone) return [];
  return list
    .filter((o) => normalizePhone10(o.phone) === phone)
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function getLastOrderForCustomer(orders, leadOrPhone) {
  const rows = getOrdersForCustomer(orders, leadOrPhone);
  return rows[0] || null;
}

/**
 * Line items for a new Book Order draft.
 * Default New Order stays empty — past items/qty are copied only when the
 * caller explicitly rebooks (opts.copyLastItems / opts.rebook).
 */
export function resolveNewOrderItemsDraft(lastOrder, opts) {
  const options = opts || {};
  const copyLastItems = !!(options.copyLastItems || options.rebook);
  if (!copyLastItems || !lastOrder) return [];
  return getOrderItems(lastOrder);
}

/**
 * Delivery charge string for a new Book Order draft.
 * Field stays visible — default blank (0). Past deliveryCharge is copied
 * only on explicit rebook (opts.copyLastItems / opts.rebook).
 */
export function resolveNewOrderDeliveryCharge(lastOrder, opts) {
  const options = opts || {};
  const copyLast = !!(options.copyLastItems || options.rebook);
  if (!copyLast || !lastOrder) return '';
  const charge = lastOrder.deliveryCharge;
  if (charge == null || charge === '') return '';
  return String(charge);
}

export function leadPipelineCounts(leads) {
  const list = Array.isArray(leads) ? leads : [];
  const active = list.filter((l) => !l.deprioritized);
  const counts = {
    new: 0,
    contacted: 0,
    interested: 0,
    ordered: 0,
    notInterested: 0,
    followUpsDue: 0,
    active: 0
  };
  active.forEach((l) => {
    if (l.status === 'Ordered') counts.ordered += 1;
    else {
      counts.active += 1;
      if (l.status === 'New') counts.new += 1;
      else if (l.status === 'Contacted') counts.contacted += 1;
      else if (l.status === 'Interested') counts.interested += 1;
      else if (l.status === 'Not Interested') counts.notInterested += 1;
    }
  });
  return counts;
}

export function fillTemplate(tpl, vars) {
  let out = String(tpl || '');
  Object.keys(vars || {}).forEach((k) => {
    const val = vars[k] === null || vars[k] === undefined ? '' : String(vars[k]);
    out = out.replace(new RegExp('\\{' + k + '\\}', 'gi'), val);
  });
  return out.replace(/ +/g, ' ').replace(/ \n/g, '\n').replace(/\n /g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function parseMapCoords(text) {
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

export function normalizeCoords(coords) {
  if (!coords || typeof coords !== 'object') return null;
  const lat = Number(coords.lat);
  const lng = Number(coords.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

export function buildCoordsMapsUrl(coords) {
  const c = normalizeCoords(coords);
  if (!c) return '';
  return 'https://www.google.com/maps?q=' + c.lat + ',' + c.lng;
}

export function extractLatLng(mapsUrl, cachedCoords, coordsCache) {
  const fromCache = normalizeCoords(cachedCoords);
  if (fromCache) return fromCache;
  const str = String(mapsUrl || '').trim();
  if (!str) return null;
  if (coordsCache && coordsCache[str]) {
    const cached = normalizeCoords(coordsCache[str]);
    if (cached) return cached;
  }
  return parseMapCoords(str);
}

export function isDeliveryPassValid(pass, now) {
  if (!pass) return false;
  const ts = typeof now === 'number' ? now : Date.now();
  if (pass.expiresAt && ts >= pass.expiresAt) return false;
  return true;
}

/** End of local calendar day (ms) for run/track expiry. */
export function endOfLocalDayMs(now = Date.now()) {
  const d = new Date(typeof now === 'number' ? now : Date.now());
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

/**
 * Build sanitized numbered stops for a live delivery run from planned route stops.
 * plannedStops: [{ ord, coords }] from planShortestRoute (or compatible).
 */
export function buildDeliveryRunStops(plannedStops) {
  const list = Array.isArray(plannedStops) ? plannedStops : [];
  return list.map((stop, idx) => {
    const ord = stop?.ord || stop?.order || {};
    const coords = normalizeCoords(stop?.coords) || normalizeCoords(ord.coords) || null;
    const status = String(ord.deliveryStatus || '') === 'Delivered' ? 'Delivered' : 'Pending';
    return {
      orderId: String(ord.id || ''),
      n: idx + 1,
      area: String(ord.area || '').trim(),
      lat: coords ? coords.lat : null,
      lng: coords ? coords.lng : null,
      status
    };
  }).filter((s) => s.orderId);
}

export function updateRunStopStatus(stops, orderId, status) {
  const nextStatus = String(status) === 'Delivered' ? 'Delivered' : 'Pending';
  const id = String(orderId || '');
  return (Array.isArray(stops) ? stops : []).map((s) => (
    String(s.orderId) === id ? { ...s, status: nextStatus } : s
  ));
}

/** Prefer explicit areaHint, else active stop area, else first pending stop area. */
export function getRunCurrentArea(run) {
  if (!run || typeof run !== 'object') return '';
  const hint = String(run.driverLocation?.areaHint || run.areaHint || '').trim();
  if (hint) return hint;
  const stops = Array.isArray(run.stops) ? run.stops : [];
  const activeN = Number(run.activeStopN);
  if (Number.isFinite(activeN) && activeN > 0) {
    const hit = stops.find((s) => Number(s.n) === activeN);
    if (hit && String(hit.area || '').trim()) return String(hit.area).trim();
  }
  const pending = stops.find((s) => String(s.status) !== 'Delivered' && String(s.area || '').trim());
  if (pending) return String(pending.area).trim();
  const any = stops.find((s) => String(s.area || '').trim());
  return any ? String(any.area).trim() : '';
}

export function findRunStop(run, orderId) {
  const id = String(orderId || '');
  return (Array.isArray(run?.stops) ? run.stops : []).find((s) => String(s.orderId) === id) || null;
}

export function isDeliveryRunActive(run, now = Date.now()) {
  if (!run) return false;
  const ts = typeof now === 'number' ? now : Date.now();
  if (run.expiresAt && ts >= Number(run.expiresAt)) return false;
  if (run.active === false) return false;
  return true;
}

/** Progress snapshot for the Live Track desk + customer page. */
export function summarizeLiveRun(run, now = Date.now()) {
  const stops = Array.isArray(run?.stops) ? run.stops : [];
  const total = stops.length;
  const delivered = stops.filter((s) => String(s.status) === 'Delivered').length;
  const pending = Math.max(0, total - delivered);
  const ts = typeof now === 'number' ? now : Date.now();
  const gpsAt = Number(run?.driverLocation?.updatedAt) || 0;
  return {
    total,
    delivered,
    pending,
    active: isDeliveryRunActive(run, ts),
    area: getRunCurrentArea(run),
    activeStopN: Number(run?.activeStopN) || null,
    gpsAgeMs: gpsAt > 0 ? Math.max(0, ts - gpsAt) : null,
    allDone: total > 0 && pending === 0
  };
}

/** How many unfinished stops are before this customer's stop. */
export function countStopsAhead(run, orderId) {
  const stops = Array.isArray(run?.stops) ? run.stops : [];
  const mine = stops.find((s) => String(s.orderId) === String(orderId || ''));
  if (!mine) return null;
  const myN = Number(mine.n);
  if (!Number.isFinite(myN)) return null;
  return stops.filter((s) => Number(s.n) < myN && String(s.status) !== 'Delivered').length;
}

export function nextPendingStopN(run) {
  const stops = Array.isArray(run?.stops) ? run.stops : [];
  const next = stops.find((s) => String(s.status) !== 'Delivered');
  return next ? Number(next.n) : null;
}

/** Customer track page should stay on success after their stop is done. */
export function customerTrackShouldShowSuccess(run, orderId, now = Date.now()) {
  const stop = findRunStop(run, orderId);
  if (stop && String(stop.status) === 'Delivered') return true;
  const summary = summarizeLiveRun(run, now);
  return summary.allDone === true;
}

/** Pure farm WhatsApp body (no phone / URL wrapping). */
export function buildFarmRequirementMessage(ordersList, dateFilterLabel, brand = '', now) {
  const byDate = {};
  const grandItems = {};
  let grandKg = 0;
  const ref = asDate(now);
  const list = Array.isArray(ordersList) ? ordersList : [];

  list.forEach((ord) => {
    const dk = ord.deliveryDate || getLocalDateStr(0, ref);
    if (!byDate[dk]) byDate[dk] = { count: 0, items: {} };
    byDate[dk].count += 1;
    getOrderItems(ord).forEach((it) => {
      const name = String(it.name || 'Item').trim();
      const qty = Number(it.quantityKg) || 0;
      if (!name || qty <= 0) return;
      byDate[dk].items[name] = (byDate[dk].items[name] || 0) + qty;
      grandItems[name] = (grandItems[name] || 0) + qty;
      grandKg += qty;
    });
  });

  const dateKeys = Object.keys(byDate).sort();
  const lines = [];
  const brandName = String(brand || '').trim();
  lines.push('🌾 ' + (brandName ? brandName + ' — ' : '') + 'Farm Requirement (' + dateFilterLabel + ')');
  lines.push('');

  if (dateKeys.length > 1) {
    dateKeys.forEach((dk) => {
      const lbl = formatDeliveryDateLabel(dk, ref) + ' (' + dk + ')';
      lines.push('📅 ' + lbl + ' — ' + byDate[dk].count + ' order(s):');
      Object.keys(byDate[dk].items).sort().forEach((name) => {
        lines.push('  ' + formatOrderItemLine({ name, quantityKg: byDate[dk].items[name] }));
      });
      lines.push('');
    });
    lines.push('📊 Combined Total (' + list.length + ' orders · ' + grandKg + ' units):');
  }

  Object.keys(grandItems).sort().forEach((name) => {
    lines.push(formatOrderItemLine({ name, quantityKg: grandItems[name] }));
  });

  if (dateKeys.length <= 1) {
    lines.push('');
    lines.push('📦 Total Orders: ' + list.length + ' · Total qty: ' + grandKg);
  }

  return lines.join('\n');
}

/** Snapshot of a delivery day for ops checks / tests. */
export function summarizeDeliveryDay(ordersList, now) {
  const ref = asDate(now);
  const orders = Array.isArray(ordersList) ? ordersList : [];
  const todayDue = orders.filter((o) => isTodayOrDueOrder(o, ref));
  const upcoming = orders.filter((o) => isUpcomingOrder(o, ref));
  const inOrders = orders.filter(isInOrdersTab);
  const delivered = orders.filter(isDeliveredInDeliveries);
  const collectAmt = todayDue
    .filter((o) => o.paymentStatus === 'Collect')
    .reduce((s, o) => s + getOrderTotal(o), 0);
  const missingPin = todayDue.filter((o) => !extractLatLng(o.mapsUrl, o.coords));
  const missingAddress = todayDue.filter((o) => !(o.address || '').trim());

  return {
    date: getLocalDateStr(0, ref),
    total: orders.length,
    inOrders: inOrders.length,
    todayDue: todayDue.length,
    upcoming: upcoming.length,
    delivered: delivered.length,
    collectAmt,
    missingPin: missingPin.map((o) => o.customerName || o.id),
    missingAddress: missingAddress.map((o) => o.customerName || o.id)
  };
}

export function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function estimateRoadLeg(a, b) {
  if (!a || !b) return { roadKm: 0, mins: 0 };
  const straight = haversineKm(a, b);
  const roadKm = straight * 1.3;
  const mins = roadKm < 0.1 ? 1 : Math.max(2, Math.round((roadKm / 22) * 60));
  return { roadKm, mins };
}

export function attachLegMetrics(startCoords, stops, returnToStart) {
  let prev = startCoords || (stops[0] ? stops[0].coords : null);
  let totalRoadKm = 0;
  let totalMins = 0;
  const enriched = stops.map((stop, idx) => {
    const leg = (idx === 0 && !startCoords) ? { roadKm: 0, mins: 0 } : estimateRoadLeg(prev, stop.coords);
    totalRoadKm += leg.roadKm;
    totalMins += leg.mins;
    prev = stop.coords;
    return { ...stop, legKm: leg.roadKm, legMins: leg.mins };
  });
  let returnLeg = null;
  if (returnToStart && startCoords && enriched.length > 0) {
    returnLeg = estimateRoadLeg(enriched[enriched.length - 1].coords, startCoords);
    totalRoadKm += returnLeg.roadKm;
    totalMins += returnLeg.mins;
  }
  return { stops: enriched, totalRoadKm, totalMins, returnLeg };
}

export function solveExactShortestOrder(startCoords, pinnedOrders, returnToStart) {
  const n = pinnedOrders.length;
  if (n <= 1) return pinnedOrders.slice();

  if (n <= 11) {
    const dist = Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => haversineKm(pinnedOrders[i].coords, pinnedOrders[j].coords))
    );
    const startDist = pinnedOrders.map((p) => (startCoords ? haversineKm(startCoords, p.coords) : 0));
    const size = 1 << n;
    const dp = new Float64Array(size * n).fill(Infinity);
    const parent = new Int8Array(size * n).fill(-1);

    for (let i = 0; i < n; i++) {
      dp[(1 << i) * n + i] = startDist[i];
    }

    for (let mask = 1; mask < size; mask++) {
      for (let last = 0; last < n; last++) {
        if (!(mask & (1 << last))) continue;
        const cur = dp[mask * n + last];
        if (cur === Infinity) continue;
        for (let nxt = 0; nxt < n; nxt++) {
          if (mask & (1 << nxt)) continue;
          const nmask = mask | (1 << nxt);
          const cand = cur + dist[last][nxt];
          const idx = nmask * n + nxt;
          if (cand < dp[idx]) {
            dp[idx] = cand;
            parent[idx] = last;
          }
        }
      }
    }

    const fullMask = size - 1;
    let bestLast = 0;
    let bestTotal = Infinity;
    for (let i = 0; i < n; i++) {
      const total = dp[fullMask * n + i] + (returnToStart && startCoords ? startDist[i] : 0);
      if (total < bestTotal) {
        bestTotal = total;
        bestLast = i;
      }
    }

    const orderIdx = [];
    let curMask = fullMask;
    let curNode = bestLast;
    while (curNode !== -1) {
      orderIdx.push(curNode);
      const p = parent[curMask * n + curNode];
      curMask ^= (1 << curNode);
      curNode = p;
    }
    orderIdx.reverse();
    return orderIdx.map((i) => pinnedOrders[i]);
  }

  const rem = pinnedOrders.slice();
  const route = [];
  let cur = startCoords || rem[0].coords;
  while (rem.length > 0) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < rem.length; i++) {
      const d = haversineKm(cur, rem[i].coords);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const nxt = rem.splice(best, 1)[0];
    route.push(nxt);
    cur = nxt.coords;
  }

  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 0; i < route.length - 1; i++) {
      for (let j = i + 1; j < route.length; j++) {
        const a = i === 0 ? (startCoords || route[0].coords) : route[i - 1].coords;
        const b = route[i].coords;
        const c = route[j].coords;
        const d = j + 1 < route.length ? route[j + 1].coords : (returnToStart && startCoords ? startCoords : null);
        const curD = (i === 0 && !startCoords ? 0 : haversineKm(a, b)) + (d ? haversineKm(c, d) : 0);
        const newD = (i === 0 && !startCoords ? 0 : haversineKm(a, c)) + (d ? haversineKm(b, d) : 0);
        if (newD + 1e-6 < curD) {
          const seg = route.slice(i, j + 1).reverse();
          route.splice(i, j - i + 1, ...seg);
          improved = true;
        }
      }
    }
  }
  return route;
}

export function planShortestRoute(startCoords, pinnedOrders, options = {}) {
  const customRouteIds = options.customRouteIds;
  const returnToStart = !!options.returnToStart;
  let ordered;
  if (Array.isArray(customRouteIds) && customRouteIds.length > 0) {
    const byId = new Map(pinnedOrders.map((p) => [p.ord.id, p]));
    ordered = customRouteIds.map((id) => byId.get(id)).filter(Boolean);
    pinnedOrders.forEach((p) => {
      if (!customRouteIds.includes(p.ord.id)) ordered.push(p);
    });
  } else {
    ordered = solveExactShortestOrder(startCoords, pinnedOrders, returnToStart);
  }
  return attachLegMetrics(startCoords, ordered, returnToStart);
}

export function buildMultiStopGoogleMapsUrl(startCoords, routeStops, returnToStart) {
  if (!routeStops || routeStops.length === 0) return '#';
  const coordsStr = (c) => c.lat.toFixed(6) + ',' + c.lng.toFixed(6);
  const dest = (returnToStart && startCoords) ? startCoords : routeStops[routeStops.length - 1].coords;
  const wpList = (returnToStart && startCoords) ? routeStops : routeStops.slice(0, -1);
  const waypoints = wpList.map((s) => coordsStr(s.coords));
  let url = 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(coordsStr(dest));
  if (startCoords) url += '&origin=' + encodeURIComponent(coordsStr(startCoords));
  if (waypoints.length > 0) url += '&waypoints=' + encodeURIComponent(waypoints.join('|'));
  return url;
}

export function parseReceiverFromNote(note) {
  const cleanNoteRaw = String(note || '');
  const recMatch = cleanNoteRaw.match(/^Receiver:\s*([^|(]+?)(?:\s*\(([^)]+)\))?(?:\s*\|\s*(.*))?$/);
  if (!recMatch) {
    return { receiverName: '', receiverPhone: '', cleanNote: cleanNoteRaw };
  }
  return {
    receiverName: (recMatch[1] || '').trim(),
    receiverPhone: (recMatch[2] || '').trim(),
    cleanNote: (recMatch[3] || '').trim()
  };
}

export function hasFollowUp(lead) {
  return !!(lead && String(lead.followUpDate || '').trim());
}

export function isFollowUpToday(lead, now) {
  if (!hasFollowUp(lead)) return false;
  return String(lead.followUpDate) === getLocalDateStr(0, asDate(now));
}

export function isFollowUpOverdue(lead, now) {
  if (!hasFollowUp(lead)) return false;
  return String(lead.followUpDate) < getLocalDateStr(0, asDate(now));
}

export function isFollowUpDue(lead, now) {
  // Due = today or overdue (needs attention today)
  if (!hasFollowUp(lead)) return false;
  return String(lead.followUpDate) <= getLocalDateStr(0, asDate(now));
}

export function isFollowUpUpcoming(lead, now) {
  if (!hasFollowUp(lead)) return false;
  return String(lead.followUpDate) > getLocalDateStr(0, asDate(now));
}

/** Next calendar occurrence of weekday (0=Sun … 6=Sat). If today matches, returns today. */
export function getNextWeekdayDateStr(weekday, now) {
  const d = new Date(asDate(now).getTime());
  const target = ((Number(weekday) % 7) + 7) % 7;
  const add = (target - d.getDay() + 7) % 7;
  return getLocalDateStr(add, d);
}

export function formatFollowUpLabel(dateStr, now) {
  if (!dateStr) return '';
  const ref = asDate(now);
  const today = getLocalDateStr(0, ref);
  const tomorrow = getLocalDateStr(1, ref);
  if (dateStr < today) return 'Overdue · ' + formatDeliveryDateLabel(dateStr, ref);
  if (dateStr === today) return 'Today';
  if (dateStr === tomorrow) return 'Tomorrow';
  return formatDeliveryDateLabel(dateStr, ref);
}

export function getActiveFollowUpLeads(leads, now) {
  const list = Array.isArray(leads) ? leads : [];
  return list
    .filter((l) => !l.deprioritized && l.status !== 'Ordered' && hasFollowUp(l))
    .sort((a, b) => String(a.followUpDate).localeCompare(String(b.followUpDate)) || (a.updatedAt || 0) - (b.updatedAt || 0));
}

export function countTodayFollowUps(leads, now) {
  return getActiveFollowUpLeads(leads, now).filter((l) => isFollowUpDue(l, now)).length;
}

/** Delivery attempt reasons (non-settlement ops). */
export const ATTEMPT_REASONS = ['Not home', 'Wrong address', 'Phone off', 'Other'];

/** Patch for a failed delivery attempt: bump attempt + push date to tomorrow. */
export function buildDeliveryAttemptPatch(ord, reason, now) {
  const ref = asDate(now);
  const why = String(reason || '').trim() || 'Other';
  const prev = Number(ord && ord.attemptCount) || 0;
  return {
    deliveryDate: getLocalDateStr(1, ref),
    lastAttemptAt: ref.getTime(),
    lastAttemptReason: why,
    attemptCount: prev + 1,
    updatedAt: ref.getTime()
  };
}

export function orderNeedsAddress(ord) {
  return !(ord && String(ord.address || '').trim());
}

export function orderNeedsPin(ord) {
  if (!ord) return true;
  return !extractLatLng(ord.mapsUrl, ord.coords);
}

export function isOrderDispatchReady(ord) {
  return !orderNeedsAddress(ord) && !orderNeedsPin(ord);
}

/** Split orders into ready / missing address / missing pin (pin checked only when address present). */
export function classifyDispatchGaps(ordersList) {
  const list = Array.isArray(ordersList) ? ordersList : [];
  const missingAddress = [];
  const missingPin = [];
  const ready = [];
  list.forEach((o) => {
    if (orderNeedsAddress(o)) missingAddress.push(o);
    else if (orderNeedsPin(o)) missingPin.push(o);
    else ready.push(o);
  });
  return { missingAddress, missingPin, ready, notReady: missingAddress.concat(missingPin) };
}

/** Sort orders to match route id order; unknowns append in original order. */
export function sortOrdersByRouteIds(ordersList, routeIds) {
  const list = Array.isArray(ordersList) ? ordersList.slice() : [];
  const ids = Array.isArray(routeIds) ? routeIds.map(String) : [];
  if (!ids.length) return list;
  const byId = new Map(list.map((o) => [String(o.id), o]));
  const out = [];
  const seen = new Set();
  ids.forEach((id) => {
    if (byId.has(id) && !seen.has(id)) {
      out.push(byId.get(id));
      seen.add(id);
    }
  });
  list.forEach((o) => {
    const id = String(o.id);
    if (!seen.has(id)) out.push(o);
  });
  return out;
}

export function getRouteStopNumber(orderId, routeIds) {
  const id = String(orderId || '');
  const ids = Array.isArray(routeIds) ? routeIds.map(String) : [];
  const idx = ids.indexOf(id);
  return idx >= 0 ? idx + 1 : null;
}

export function hasSubmittedRating(ratingDoc) {
  return !!(ratingDoc && Array.isArray(ratingDoc.ratings) && ratingDoc.ratings.length && ratingDoc.submittedAt);
}

export function isFeedbackWaiting(ord, ratingDoc) {
  return !!(ord && ord.feedbackSent && !hasSubmittedRating(ratingDoc));
}

/** Ids + patches to roll non-delivered today/due stops to tomorrow. */
export function buildEndOfDayRollPatches(ordersList, now) {
  const ref = asDate(now);
  const tomorrow = getLocalDateStr(1, ref);
  const ts = ref.getTime();
  return (Array.isArray(ordersList) ? ordersList : [])
    .filter((o) => isTodayOrDueOrder(o, ref))
    .map((o) => ({
      id: o.id,
      patch: {
        deliveryDate: tomorrow,
        lastAttemptReason: o.lastAttemptReason || 'Rolled to tomorrow',
        lastAttemptAt: o.lastAttemptAt || ts,
        updatedAt: ts
      }
    }));
}

/** Recalc order fields after doorstep item qty/amount edits. */
export function applyDoorstepItemAdjust(ord, nextItems) {
  const items = (Array.isArray(nextItems) ? nextItems : [])
    .map((it) => ({
      name: String(it.name || 'Item').trim() || 'Item',
      quantityKg: Math.max(0, Number(it.quantityKg) || 0),
      amount: Math.max(0, Number(it.amount) || 0)
    }))
    .filter((it) => it.quantityKg > 0 || it.amount > 0);
  const itemsTotal = items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
  const deliveryCharge = Number(ord && ord.deliveryCharge) || 0;
  return {
    items,
    fruit: items[0] ? items[0].name : (ord && ord.fruit) || '',
    quantityKg: items.reduce((s, it) => s + (Number(it.quantityKg) || 0), 0),
    amount: itemsTotal,
    totalAmount: itemsTotal + deliveryCharge,
    adjustedAt: Date.now()
  };
}

export function summarizePackChecklist(ordersList) {
  const list = Array.isArray(ordersList) ? ordersList : [];
  let orangeKg = 0;
  let mosambiKg = 0;
  let packed = 0;
  list.forEach((o) => {
    if (o && o.packed) packed += 1;
    getOrderItems(o).forEach((it) => {
      const n = String(it.name || '').toLowerCase();
      const qty = Number(it.quantityKg) || 0;
      if (n.includes('orange')) orangeKg += qty;
      else if (n.includes('mosambi')) mosambiKg += qty;
    });
  });
  return {
    total: list.length,
    packed,
    unpacked: Math.max(0, list.length - packed),
    allPacked: list.length > 0 && packed === list.length,
    orangeKg,
    mosambiKg
  };
}

/** Valid Indian mobile for WhatsApp broadcast (10 digits). */
export function isBroadcastPhoneValid(phone) {
  return normalizePhone10(phone).length === 10;
}

/**
 * Build unique broadcast recipients.
 * mode: 'leads' | 'past_orders' | 'both'
 */
export function buildBroadcastAudience(leads, orders, mode) {
  const want = String(mode || 'leads');
  const map = new Map();
  const upsert = (raw, source) => {
    const phone10 = normalizePhone10(raw?.phone);
    if (phone10.length !== 10) return;
    const name = String(raw?.name || raw?.customerName || '').trim() || ('Customer ' + phone10.slice(-4));
    const id = 'p_' + phone10;
    if (!map.has(phone10)) {
      map.set(phone10, { id, phone: phone10, name, source });
      return;
    }
    const cur = map.get(phone10);
    const betterName = name && !/^Customer \d{4}$/.test(name) && /^Customer \d{4}$/.test(cur.name);
    map.set(phone10, {
      ...cur,
      name: betterName ? name : (cur.name || name),
      source: cur.source === source ? cur.source : 'both'
    });
  };

  if (want === 'leads' || want === 'both') {
    (Array.isArray(leads) ? leads : []).forEach((l) => upsert(l, 'leads'));
  }
  if (want === 'past_orders' || want === 'both') {
    (Array.isArray(orders) ? orders : []).forEach((o) => {
      upsert({ phone: o?.phone, name: o?.customerName }, 'past_orders');
    });
  }

  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name) || a.phone.localeCompare(b.phone));
}

export function personalizeBroadcastMessage(message, recipient, brand) {
  const name = String(recipient?.name || '').trim() || 'जी';
  const first = name.split(/\s+/)[0] || name;
  return fillTemplate(String(message || ''), {
    name,
    full_name: name,
    first_name: first,
    company: String(brand || '').trim() || 'Order Desk',
    phone: normalizePhone10(recipient?.phone)
  });
}

export function createBroadcastSession({ recipients, message, imageDataUrl, imageName, audience }) {
  const list = Array.isArray(recipients) ? recipients : [];
  return {
    id: 'bc_' + Date.now().toString(36),
    createdAt: Date.now(),
    audience: String(audience || 'leads'),
    message: String(message || ''),
    imageDataUrl: String(imageDataUrl || ''),
    imageName: String(imageName || ''),
    recipients: list.map((r) => ({
      id: r.id || ('p_' + normalizePhone10(r.phone)),
      phone: normalizePhone10(r.phone),
      name: String(r.name || '').trim(),
      source: r.source || ''
    })).filter((r) => r.phone.length === 10),
    sentIds: [],
    skippedIds: [],
    lastSentAt: null
  };
}

export function broadcastProgress(session) {
  const recipients = Array.isArray(session?.recipients) ? session.recipients : [];
  const sent = new Set(Array.isArray(session?.sentIds) ? session.sentIds : []);
  const skipped = new Set(Array.isArray(session?.skippedIds) ? session.skippedIds : []);
  let pending = 0;
  recipients.forEach((r) => {
    if (!sent.has(r.id) && !skipped.has(r.id)) pending += 1;
  });
  return {
    total: recipients.length,
    sent: sent.size,
    skipped: skipped.size,
    pending,
    done: pending === 0 && recipients.length > 0
  };
}

export function getBroadcastPending(session) {
  const sent = new Set(Array.isArray(session?.sentIds) ? session.sentIds : []);
  const skipped = new Set(Array.isArray(session?.skippedIds) ? session.skippedIds : []);
  return (Array.isArray(session?.recipients) ? session.recipients : []).filter(
    (r) => r && !sent.has(r.id) && !skipped.has(r.id)
  );
}

export function getNextBroadcastRecipient(session) {
  return getBroadcastPending(session)[0] || null;
}

export function markBroadcastRecipientSent(session, recipientId, now = Date.now()) {
  if (!session) return session;
  const id = String(recipientId || '');
  const sentIds = Array.isArray(session.sentIds) ? session.sentIds.slice() : [];
  if (id && !sentIds.includes(id)) sentIds.push(id);
  const skippedIds = (Array.isArray(session.skippedIds) ? session.skippedIds : []).filter((x) => x !== id);
  return { ...session, sentIds, skippedIds, lastSentAt: now };
}

export function markBroadcastRecipientSkipped(session, recipientId) {
  if (!session) return session;
  const id = String(recipientId || '');
  const skippedIds = Array.isArray(session.skippedIds) ? session.skippedIds.slice() : [];
  if (id && !skippedIds.includes(id)) skippedIds.push(id);
  const sentIds = (Array.isArray(session.sentIds) ? session.sentIds : []).filter((x) => x !== id);
  return { ...session, sentIds, skippedIds };
}
