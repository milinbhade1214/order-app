import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  cleanPhone,
  normalizePhone10,
  sanitizePhoneInput,
  getWhatsAppDigits,
  isPlausibleIndianMobile,
  extractPhoneCandidate,
  parseVCardContact,
  parseSharedContactPayload,
  getLocalDateStr,
  formatDeliveryDateLabel,
  isInOrdersTab,
  isInDeliveriesTab,
  isUpcomingOrder,
  isTodayOrDueOrder,
  isDeliveredInDeliveries,
  getOrderItems,
  getOrderTotal,
  DEFAULT_CATALOG_ITEMS,
  normalizeCatalogItems,
  getActiveCatalogItems,
  findCatalogItemByName,
  calcLineAmount,
  parseMyBillBookRateList,
  mergeCatalogImport,
  splitCsvLine,
  formatItemEmoji,
  fillTemplate,
  parseMapCoords,
  extractLatLng,
  normalizeCoords,
  buildCoordsMapsUrl,
  isDeliveryPassValid,
  endOfLocalDayMs,
  buildDeliveryRunStops,
  updateRunStopStatus,
  getRunCurrentArea,
  findRunStop,
  isDeliveryRunActive,
  summarizeLiveRun,
  countStopsAhead,
  nextPendingStopN,
  customerTrackShouldShowSuccess,
  haversineKm,
  estimateRoadLeg,
  attachLegMetrics,
  solveExactShortestOrder,
  planShortestRoute,
  buildMultiStopGoogleMapsUrl,
  parseReceiverFromNote,
  formatOrderSummaryText,
  formatOrderItemLine,
  resolveItemIcon,
  guessItemIcon,
  buildBroadcastAudience,
  personalizeBroadcastMessage,
  createBroadcastSession,
  broadcastProgress,
  getNextBroadcastRecipient,
  markBroadcastRecipientSent,
  markBroadcastRecipientSkipped,
  clampStars,
  formatStarsText,
  averageStars,
  buildRatingItemsFromOrder,
  findLeadByPhone,
  searchCustomers,
  getOrdersForCustomer,
  getLastOrderForCustomer,
  resolveNewOrderItemsDraft,
  resolveNewOrderDeliveryCharge,
  leadPipelineCounts,
  buildFarmRequirementMessage,
  summarizeDeliveryDay,
  hasFollowUp,
  isFollowUpToday,
  isFollowUpOverdue,
  isFollowUpDue,
  isFollowUpUpcoming,
  getNextWeekdayDateStr,
  formatFollowUpLabel,
  getActiveFollowUpLeads,
  countTodayFollowUps,
  ATTEMPT_REASONS,
  buildDeliveryAttemptPatch,
  orderNeedsAddress,
  orderNeedsPin,
  isOrderDispatchReady,
  classifyDispatchGaps,
  sortOrdersByRouteIds,
  getRouteStopNumber,
  hasSubmittedRating,
  isFeedbackWaiting,
  buildEndOfDayRollPatches,
  applyDoorstepItemAdjust,
  summarizePackChecklist
} from './logic.js';

const fixedNow = new Date(2026, 2, 1, 12, 0, 0); // 1 Mar 2026 local

describe('phones', () => {
  it('cleans non-digit symbols except leading +', () => {
    assert.equal(cleanPhone('+91-94032 48854'), '+919403248854');
    assert.equal(cleanPhone('(940) 324-8854'), '9403248854');
  });

  it('normalizes to last 10 digits', () => {
    assert.equal(normalizePhone10('919403248854'), '9403248854');
    assert.equal(normalizePhone10('9403248854'), '9403248854');
    assert.equal(normalizePhone10('+91 94032-48854'), '9403248854');
    assert.equal(normalizePhone10(''), '');
  });

  it('sanitizes input keeping leading +', () => {
    assert.equal(sanitizePhoneInput('+91 94032 48854'), '+919403248854');
    assert.equal(sanitizePhoneInput('94032-48854'), '9403248854');
    assert.equal(sanitizePhoneInput('  '), '');
  });

  it('prefixes India country code for WhatsApp 10-digit numbers', () => {
    assert.equal(getWhatsAppDigits('9403248854'), '919403248854');
    assert.equal(getWhatsAppDigits('919403248854'), '919403248854');
    assert.equal(getWhatsAppDigits('+91 9403248854'), '919403248854');
  });

  it('accepts plausible Indian mobiles only', () => {
    assert.equal(isPlausibleIndianMobile('9403248854'), true);
    assert.equal(isPlausibleIndianMobile('+91 94032 48854'), true);
    assert.equal(isPlausibleIndianMobile('1403248854'), false);
    assert.equal(isPlausibleIndianMobile('12345'), false);
  });

  it('extracts +91 and bare 10-digit phones from free text', () => {
    assert.equal(extractPhoneCandidate('Call +91 94032-48854 now'), '+919403248854');
    assert.equal(extractPhoneCandidate('Madhu 9403248854'), '9403248854');
    assert.equal(extractPhoneCandidate('no number here'), '');
    assert.equal(extractPhoneCandidate('id 12345678901234'), '');
  });
});

describe('shared contact parse', () => {
  it('parses FN and TEL from vCard', () => {
    const vcf =
      'BEGIN:VCARD\nVERSION:3.0\nFN:Madhu Jain\nTEL;TYPE=CELL:+91 94032 48854\nEND:VCARD';
    assert.deepEqual(parseVCardContact(vcf), {
      name: 'Madhu Jain',
      phone: '+919403248854'
    });
  });

  it('unfolds wrapped vCard lines and prefers CELL', () => {
    const vcf =
      'BEGIN:VCARD\nVERSION:3.0\nFN:Bhakti\nTEL;TYPE=HOME:0712222333\nTEL;TYPE=CELL:9123456789\nEND:VCARD';
    const parsed = parseVCardContact(vcf);
    assert.equal(parsed.name, 'Bhakti');
    assert.equal(normalizePhone10(parsed.phone), '9123456789');
  });

  it('parses plain WhatsApp-style text into name + phone', () => {
    assert.deepEqual(parseSharedContactPayload('Ravi Kumar\n+91 98765 43210'), {
      name: 'Ravi Kumar',
      phone: '+919876543210'
    });
    assert.deepEqual(parseSharedContactPayload('9876543210'), {
      name: '',
      phone: '9876543210'
    });
  });

  it('uses share title when body is phone-only', () => {
    assert.deepEqual(
      parseSharedContactPayload('9403248854', { title: 'Madhu Jain' }),
      { name: 'Madhu Jain', phone: '9403248854' }
    );
  });

  it('reads vCard from fileText extras', () => {
    const fileText =
      'BEGIN:VCARD\nVERSION:3.0\nN:Jain;Madhu;;;\nTEL:+919403248854\nEND:VCARD';
    const parsed = parseSharedContactPayload('', { fileText, title: 'Ignored' });
    assert.equal(parsed.name, 'Madhu Jain');
    assert.equal(parsed.phone, '+919403248854');
  });
});

describe('dates & delivery buckets', () => {
  it('formats local YYYY-MM-DD with offsets', () => {
    assert.equal(getLocalDateStr(0, fixedNow), '2026-03-01');
    assert.equal(getLocalDateStr(1, fixedNow), '2026-03-02');
    assert.equal(getLocalDateStr(-1, fixedNow), '2026-02-28');
  });

  it('labels today/tomorrow and falls back for other dates', () => {
    assert.equal(formatDeliveryDateLabel('2026-03-01', fixedNow), 'Today');
    assert.equal(formatDeliveryDateLabel('2026-03-02', fixedNow), 'Tomorrow');
    assert.equal(formatDeliveryDateLabel('', fixedNow), 'Today');
    assert.match(formatDeliveryDateLabel('2026-03-10', fixedNow), /10/);
  });

  it('splits orders vs deliveries tabs including legacy docs', () => {
    assert.equal(isInOrdersTab({ deliveryStage: 'Order' }), true);
    assert.equal(isInDeliveriesTab({ deliveryStage: 'Order' }), false);
    assert.equal(isInDeliveriesTab({ deliveryStage: 'Delivery' }), true);
    assert.equal(isInOrdersTab({ deliveryStatus: 'Pending' }), true);
    assert.equal(isInDeliveriesTab({ deliveryStatus: 'Delivered' }), true);
    assert.equal(isInOrdersTab(null), false);
    assert.equal(isInDeliveriesTab(null), false);
  });

  it('classifies today / upcoming / delivered correctly', () => {
    const due = { deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: '2026-03-01' };
    const overdue = { deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: '2026-02-28' };
    const noDate = { deliveryStage: 'Delivery', deliveryStatus: 'Pending' };
    const upcoming = { deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: '2026-03-05' };
    const delivered = { deliveryStage: 'Delivery', deliveryStatus: 'Delivered', deliveryDate: '2026-03-01' };
    const stillOrder = { deliveryStage: 'Order', deliveryStatus: 'Delivered', deliveryDate: '2026-03-01' };

    assert.equal(isTodayOrDueOrder(due, fixedNow), true);
    assert.equal(isTodayOrDueOrder(overdue, fixedNow), true);
    assert.equal(isTodayOrDueOrder(noDate, fixedNow), true);
    assert.equal(isTodayOrDueOrder(upcoming, fixedNow), false);
    assert.equal(isUpcomingOrder(upcoming, fixedNow), true);
    assert.equal(isUpcomingOrder(due, fixedNow), false);
    assert.equal(isUpcomingOrder(delivered, fixedNow), false);
    assert.equal(isDeliveredInDeliveries(delivered), true);
    assert.equal(isDeliveredInDeliveries(stillOrder), false);
  });

  it('stays correct when used with Array.filter index argument', () => {
    // filter passes (item, index); index must be ignored and real "today" used
    const due = { deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: getLocalDateStr(0) };
    const upcoming = { deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: getLocalDateStr(5) };
    assert.doesNotThrow(() => [due, upcoming].filter(isTodayOrDueOrder));
    assert.equal([due, upcoming].filter(isTodayOrDueOrder).length, 1);
    assert.equal([due, upcoming].filter(isUpcomingOrder).length, 1);
    assert.equal(isTodayOrDueOrder(due, 0), true);
    assert.equal(isUpcomingOrder(upcoming, 1), true);
  });

  it('models Create Delivery → Today → Delivered transitions', () => {
    let ord = {
      deliveryStage: 'Order',
      deliveryStatus: 'Pending',
      deliveryDate: '2026-03-01',
      paymentStatus: 'Collect',
      totalAmount: 760
    };
    assert.equal(isInOrdersTab(ord), true);
    assert.equal(isTodayOrDueOrder(ord, fixedNow), false);

    // Create Delivery
    ord = { ...ord, deliveryStage: 'Delivery' };
    assert.equal(isInOrdersTab(ord), false);
    assert.equal(isTodayOrDueOrder(ord, fixedNow), true);

    // Mark Delivered
    ord = { ...ord, deliveryStatus: 'Delivered', deliveredAt: fixedNow.getTime() };
    assert.equal(isTodayOrDueOrder(ord, fixedNow), false);
    assert.equal(isDeliveredInDeliveries(ord), true);
  });
});

describe('item catalog', () => {
  it('normalizes catalog and calculates line amounts', () => {
    const items = normalizeCatalogItems([
      { name: ' Orange ', ratePerKg: '80' },
      { name: '', ratePerKg: 10 },
      { id: 'm1', name: 'Mosambi', ratePerKg: 70, active: false }
    ]);
    assert.equal(items.length, 2);
    assert.equal(items[0].name, 'Orange');
    assert.equal(items[0].ratePerKg, 80);
    assert.equal(getActiveCatalogItems(items).length, 1);
    assert.equal(findCatalogItemByName([{ name: 'Orange', ratePerKg: 80, active: true }], 'orange').name, 'Orange');
    assert.equal(calcLineAmount(10, 80), 800);
    assert.equal(calcLineAmount(2.5, 70), 175);
    assert.equal(calcLineAmount(0, 80), 0);
  });

  it('parses MyBillBook rate list keeping full item names', () => {
    assert.deepEqual(splitCsvLine('A,"",0.0,100.0'), ['A', '', '0.0', '100.0']);
    const csv = [
      'Company Name: Demo',
      '',
      'Name,Code,MRP,Price',
      'Organic Ambiya Orange 1 KG,"",0.0,100.0',
      'Organic Ambiya Orange 10 KG,"",0.0,1000.0',
      'Ghee Container Steel 1 KG,"",0.0,100.0',
      'Organic Tur Dal,"",0.0,290.0'
    ].join('\n');
    const rows = parseMyBillBookRateList(csv);
    assert.equal(rows.find((r) => r.name === 'Organic Ambiya Orange 1 KG').ratePerKg, 100);
    assert.equal(rows.find((r) => r.name === 'Organic Ambiya Orange 10 KG').ratePerKg, 1000);
    assert.ok(rows.find((r) => r.name === 'Ghee Container Steel 1 KG'));
    assert.equal(rows.find((r) => r.name === 'Organic Tur Dal').ratePerKg, 290);
    const merged = mergeCatalogImport([{ name: 'Keep Me', ratePerKg: 10 }], rows, { replace: false });
    assert.ok(merged.find((r) => r.name === 'Keep Me'));
    assert.ok(merged.find((r) => r.name === 'Organic Ambiya Orange 10 KG'));
    assert.ok(DEFAULT_CATALOG_ITEMS.some((r) => r.name === 'Organic Ambiya Orange 10 KG'));
  });

  it('formats order lines as - emoji Item name x quantity', () => {
    assert.equal(guessItemIcon('Organic Ambiya Orange 10 KG'), '🍊');
    assert.equal(resolveItemIcon({ name: 'Custom', icon: '✨' }), '✨');
    assert.equal(formatOrderItemLine({ name: 'Organic Ambiya Orange 10 KG', quantityKg: 1 }), '- 🍊 Organic Ambiya Orange 10 KG x 1');
    assert.equal(formatOrderItemLine({ name: 'Organic Ambiya Orange 10 KG', quantityKg: 0.5 }), '- 🍊 Organic Ambiya Orange 10 KG x 0.5');
    assert.equal(formatOrderItemLine({ name: 'Paneer 1 KG', icon: '🧀', quantityKg: 2 }), '- 🧀 Paneer 1 KG x 2');
    assert.equal(formatOrderItemLine({ name: 'Orange', quantityKg: 10 }), '- 🍊 Orange x 10');
    assert.equal(
      formatOrderSummaryText({
        items: [
          { name: 'Organic Ambiya Orange 10 KG', quantityKg: 0.5, amount: 500 },
          { name: 'Paneer 1 KG', icon: '🧀', quantityKg: 2, amount: 1200 }
        ]
      }),
      '- 🍊 Organic Ambiya Orange 10 KG x 0.5\n- 🧀 Paneer 1 KG x 2'
    );
    const normalized = normalizeCatalogItems([{ name: 'Orange', ratePerKg: 100 }]);
    assert.equal(normalized[0].icon, '🍊');
  });
});

describe('order totals', () => {
  it('prefers totalAmount when present', () => {
    assert.equal(getOrderTotal({ totalAmount: 550, items: [{ amount: 100 }], deliveryCharge: 50 }), 550);
  });

  it('sums items + delivery when totalAmount missing', () => {
    assert.equal(getOrderTotal({
      items: [{ name: 'Orange', quantityKg: 10, amount: 400 }, { name: 'Mosambi', quantityKg: 5, amount: 150 }],
      deliveryCharge: 50
    }), 600);
  });

  it('falls back to legacy fruit/amount fields', () => {
    const items = getOrderItems({ fruit: 'Orange', quantityKg: 10, amount: 400 });
    assert.deepEqual(items, [{ name: 'Orange', quantityKg: 10, amount: 400 }]);
    assert.equal(getOrderTotal({ fruit: 'Orange', quantityKg: 10, amount: 400 }), 400);
    assert.equal(formatOrderSummaryText({ fruit: 'Orange', quantityKg: 10, amount: 400 }), '- 🍊 Orange x 10');
  });

  it('handles empty / invalid order payloads safely', () => {
    assert.equal(getOrderTotal(null), 0);
    assert.deepEqual(getOrderItems(null), []);
    assert.equal(getOrderTotal({ totalAmount: NaN, amount: 120 }), 120);
    assert.equal(getOrderTotal({ items: [{ amount: 'x' }], deliveryCharge: '30' }), 30);
    assert.equal(formatOrderSummaryText({
      items: [{ name: 'Orange', quantityKg: 2.5 }, { name: 'Mosambi', quantityKg: 1 }]
    }), '- 🍊 Orange x 2.5\n- 🍈 Mosambi x 1');
  });

  it('picks fruit emoji by name', () => {
    assert.equal(formatItemEmoji('Nagpur Orange'), '🍊 ');
    assert.equal(formatItemEmoji('Sweet Mosambi'), '🍈 ');
    assert.equal(formatItemEmoji('Cow Ghee'), '🧈 ');
  });

  it('clamps and formats star ratings', () => {
    assert.equal(clampStars(4.6), 5);
    assert.equal(clampStars(0), 0);
    assert.equal(clampStars(9), 5);
    assert.equal(formatStarsText(3), '★★★☆☆');
    assert.equal(averageStars([{ stars: 5 }, { stars: 3 }]), 4);
    assert.deepEqual(
      buildRatingItemsFromOrder({ items: [{ name: 'Orange', quantityKg: 5 }] }),
      [{ name: 'Orange', quantityKg: 5 }]
    );
  });

  it('finds and searches customers / order history', () => {
    const leads = [
      { id: 'l1', name: 'Madhu', phone: '9403248854', status: 'Ordered', updatedAt: 2 },
      { id: 'l2', name: 'Bhakti', phone: '9123456789', status: 'New', updatedAt: 3 }
    ];
    assert.equal(findLeadByPhone(leads, '+91 94032 48854').id, 'l1');
    assert.equal(searchCustomers(leads, 'bhak').length, 1);
    assert.equal(searchCustomers(leads, '940').length, 1);
    const orders = [
      { id: 'o1', leadId: 'l1', phone: '9403248854', createdAt: 10 },
      { id: 'o2', leadId: 'l1', phone: '9403248854', createdAt: 20 }
    ];
    assert.equal(getLastOrderForCustomer(orders, leads[0]).id, 'o2');
    assert.equal(getOrdersForCustomer(orders, '9403248854').length, 2);
    const pc = leadPipelineCounts(leads);
    assert.equal(pc.ordered, 1);
    assert.equal(pc.new, 1);
  });

  it('does not prefill new-order items unless explicitly rebooking', () => {
    const last = {
      id: 'o9',
      items: [
        { name: 'Organic Ambiya Orange 10 KG', quantityKg: 2, amount: 2000 },
        { name: 'Mosambi', quantityKg: 5, amount: 500 }
      ]
    };
    assert.deepEqual(resolveNewOrderItemsDraft(last, {}), []);
    assert.deepEqual(resolveNewOrderItemsDraft(last, null), []);
    assert.deepEqual(resolveNewOrderItemsDraft(null, { copyLastItems: true }), []);
    assert.deepEqual(
      resolveNewOrderItemsDraft(last, { copyLastItems: true }),
      last.items
    );
    assert.deepEqual(
      resolveNewOrderItemsDraft(last, { rebook: true }),
      last.items
    );
  });

  it('does not prefill delivery charge unless explicitly rebooking', () => {
    const last = { id: 'o9', deliveryCharge: 40, items: [{ name: 'Orange', quantityKg: 1 }] };
    assert.equal(resolveNewOrderDeliveryCharge(last, {}), '');
    assert.equal(resolveNewOrderDeliveryCharge(last, null), '');
    assert.equal(resolveNewOrderDeliveryCharge(null, { copyLastItems: true }), '');
    assert.equal(resolveNewOrderDeliveryCharge(last, { copyLastItems: true }), '40');
    assert.equal(resolveNewOrderDeliveryCharge(last, { rebook: true }), '40');
    assert.equal(resolveNewOrderDeliveryCharge({ deliveryCharge: '' }, { copyLastItems: true }), '');
  });
});

describe('templates & html', () => {
  it('fills placeholders case-insensitively and cleans whitespace', () => {
    assert.equal(
      fillTemplate('Hi {name} from {company}', { name: 'Ravi', company: 'Farm' }),
      'Hi Ravi from Farm'
    );
    assert.equal(fillTemplate('Hi {NAME}', { name: 'Ravi' }), 'Hi Ravi');
    assert.equal(fillTemplate('Hi {name}', { name: null }), 'Hi');
    assert.equal(fillTemplate('A\n\n\nB  C', {}), 'A\n\nB C');
  });

  it('escapes html', () => {
    assert.equal(escapeHtml('<b>&"\''), '&lt;b&gt;&amp;&quot;&#39;');
    assert.equal(escapeHtml(null), '');
  });
});

describe('map coords', () => {
  it('parses common Google Maps URL shapes', () => {
    assert.deepEqual(parseMapCoords('https://www.google.com/maps/@21.1458,79.0882,15z'), { lat: 21.1458, lng: 79.0882 });
    assert.deepEqual(parseMapCoords('https://www.google.com/maps?q=21.1,79.1'), { lat: 21.1, lng: 79.1 });
    assert.deepEqual(parseMapCoords('https://www.google.com/maps?ll=21.1%2C79.1'), { lat: 21.1, lng: 79.1 });
    assert.deepEqual(parseMapCoords('https://www.google.com/maps/place/21.2,+79.3'), { lat: 21.2, lng: 79.3 });
    assert.deepEqual(parseMapCoords('https://www.google.com/maps/data=!3d21.14!4d79.08'), { lat: 21.14, lng: 79.08 });
    assert.equal(parseMapCoords('https://maps.app.goo.gl/abc'), null);
    assert.equal(parseMapCoords('https://www.google.com/maps/@0,0,15z'), null);
  });

  it('prefers cached coords and shared coords cache', () => {
    const cached = { lat: 1, lng: 2 };
    assert.deepEqual(extractLatLng('https://www.google.com/maps/@21.1458,79.0882,15z', cached), cached);
    const cache = {};
    const url = 'https://www.google.com/maps/@21.1458,79.0882,15z';
    cache[url] = { lat: 9, lng: 9 };
    assert.deepEqual(extractLatLng(url, null, cache), { lat: 9, lng: 9 });
    assert.equal(extractLatLng('', null), null);
  });

  it('normalizes string/number coords and builds maps urls', () => {
    assert.deepEqual(normalizeCoords({ lat: '21.1', lng: '79.2' }), { lat: 21.1, lng: 79.2 });
    assert.equal(normalizeCoords({ lat: 0, lng: 0 }), null);
    assert.equal(normalizeCoords(null), null);
    assert.equal(buildCoordsMapsUrl({ lat: 21.1458, lng: 79.0882 }), 'https://www.google.com/maps?q=21.1458,79.0882');
    assert.equal(buildCoordsMapsUrl({ lat: 'x', lng: 1 }), '');
  });
});

describe('delivery pass validity', () => {
  it('rejects missing or expired passes', () => {
    assert.equal(isDeliveryPassValid(null), false);
    assert.equal(isDeliveryPassValid({ expiresAt: 1000 }, 2000), false);
    assert.equal(isDeliveryPassValid({ expiresAt: 3000 }, 2000), true);
    assert.equal(isDeliveryPassValid({ expiresAt: 2000 }, 2000), false);
    assert.equal(isDeliveryPassValid({}), true);
  });
});

describe('live delivery run', () => {
  it('builds numbered sanitized stops from planned route', () => {
    const stops = buildDeliveryRunStops([
      { ord: { id: 'o1', area: 'Dharampeth', deliveryStatus: 'Pending' }, coords: { lat: 21.1, lng: 79.1 } },
      { ord: { id: 'o2', area: 'Civil Lines', deliveryStatus: 'Delivered' }, coords: { lat: 21.2, lng: 79.2 } }
    ]);
    assert.equal(stops.length, 2);
    assert.equal(stops[0].n, 1);
    assert.equal(stops[0].orderId, 'o1');
    assert.equal(stops[0].area, 'Dharampeth');
    assert.equal(stops[0].status, 'Pending');
    assert.equal(stops[1].n, 2);
    assert.equal(stops[1].status, 'Delivered');
    assert.equal(stops[1].lat, 21.2);
  });

  it('updates stop status and resolves current area', () => {
    const base = buildDeliveryRunStops([
      { ord: { id: 'o1', area: 'A', deliveryStatus: 'Pending' }, coords: { lat: 1, lng: 1 } },
      { ord: { id: 'o2', area: 'B', deliveryStatus: 'Pending' }, coords: { lat: 2, lng: 2 } }
    ]);
    const next = updateRunStopStatus(base, 'o1', 'Delivered');
    assert.equal(findRunStop({ stops: next }, 'o1').status, 'Delivered');
    assert.equal(getRunCurrentArea({ stops: next }), 'B');
    assert.equal(getRunCurrentArea({ stops: next, activeStopN: 1 }), 'A');
    assert.equal(getRunCurrentArea({ stops: next, driverLocation: { areaHint: 'Sitabuldi' } }), 'Sitabuldi');
  });

  it('detects active vs expired runs', () => {
    assert.equal(isDeliveryRunActive({ expiresAt: 5000 }, 4000), true);
    assert.equal(isDeliveryRunActive({ expiresAt: 5000 }, 5000), false);
    assert.equal(isDeliveryRunActive({ expiresAt: 9000, active: false }, 1000), false);
    assert.ok(endOfLocalDayMs(fixedNow.getTime()) > fixedNow.getTime());
  });

  it('summarizes run progress and queue position', () => {
    const run = {
      active: true,
      expiresAt: fixedNow.getTime() + 60000,
      activeStopN: 2,
      driverLocation: { areaHint: 'Ramdaspeth', updatedAt: fixedNow.getTime() - 5000 },
      stops: [
        { orderId: 'o1', n: 1, area: 'A', status: 'Delivered' },
        { orderId: 'o2', n: 2, area: 'Ramdaspeth', status: 'Pending' },
        { orderId: 'o3', n: 3, area: 'B', status: 'Pending' }
      ]
    };
    const sum = summarizeLiveRun(run, fixedNow.getTime());
    assert.equal(sum.total, 3);
    assert.equal(sum.delivered, 1);
    assert.equal(sum.pending, 2);
    assert.equal(sum.area, 'Ramdaspeth');
    assert.equal(sum.activeStopN, 2);
    assert.equal(sum.gpsAgeMs, 5000);
    assert.equal(countStopsAhead(run, 'o3'), 1);
    assert.equal(countStopsAhead(run, 'o2'), 0);
    assert.equal(nextPendingStopN(run), 2);
    assert.equal(customerTrackShouldShowSuccess(run, 'o1', fixedNow.getTime()), true);
    assert.equal(customerTrackShouldShowSuccess(run, 'o2', fixedNow.getTime()), false);
  });
});

describe('routing', () => {
  const start = { lat: 21.1458, lng: 79.0882 };
  const a = { ord: { id: 'a', customerName: 'A' }, coords: { lat: 21.15, lng: 79.09 } };
  const b = { ord: { id: 'b', customerName: 'B' }, coords: { lat: 21.16, lng: 79.10 } };
  const c = { ord: { id: 'c', customerName: 'C' }, coords: { lat: 21.14, lng: 79.07 } };

  it('haversine is symmetric and zero for same point', () => {
    assert.equal(haversineKm(start, start), 0);
    assert.ok(Math.abs(haversineKm(a.coords, b.coords) - haversineKm(b.coords, a.coords)) < 1e-9);
  });

  it('estimates road legs with city factor', () => {
    const leg = estimateRoadLeg(a.coords, b.coords);
    assert.ok(leg.roadKm > haversineKm(a.coords, b.coords));
    assert.ok(leg.mins >= 2);
    assert.deepEqual(estimateRoadLeg(null, b.coords), { roadKm: 0, mins: 0 });
  });

  it('attaches leg metrics and optional return trip', () => {
    const oneWay = attachLegMetrics(start, [a, b], false);
    assert.equal(oneWay.stops.length, 2);
    assert.equal(oneWay.returnLeg, null);
    assert.ok(oneWay.totalRoadKm > 0);

    const round = attachLegMetrics(start, [a, b], true);
    assert.ok(round.returnLeg);
    assert.ok(round.totalRoadKm > oneWay.totalRoadKm);
  });

  it('solves exact shortest for a few stops', () => {
    const ordered = solveExactShortestOrder(start, [a, b, c], false);
    assert.equal(ordered.length, 3);
    const ids = ordered.map((p) => p.ord.id);
    assert.deepEqual(new Set(ids), new Set(['a', 'b', 'c']));

    const distOf = (route) => {
      let prev = start;
      let total = 0;
      route.forEach((stop) => {
        total += haversineKm(prev, stop.coords);
        prev = stop.coords;
      });
      return total;
    };
    const allPerms = [
      [a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]
    ];
    const best = Math.min(...allPerms.map(distOf));
    assert.ok(Math.abs(distOf(ordered) - best) < 1e-6);
  });

  it('returns single-stop routes unchanged', () => {
    assert.deepEqual(solveExactShortestOrder(start, [a], false), [a]);
    assert.deepEqual(solveExactShortestOrder(start, [], false), []);
  });

  it('respects custom route order', () => {
    const plan = planShortestRoute(start, [a, b, c], { customRouteIds: ['c', 'a', 'b'], returnToStart: false });
    assert.deepEqual(plan.stops.map((s) => s.ord.id), ['c', 'a', 'b']);
    assert.ok(plan.totalRoadKm > 0);
  });

  it('builds multi-stop Google Maps URL including round trip', () => {
    const url = buildMultiStopGoogleMapsUrl(start, [a, b], false);
    assert.match(url, /destination=/);
    assert.match(url, /origin=/);
    assert.match(url, /waypoints=/);
    assert.equal(buildMultiStopGoogleMapsUrl(start, [], false), '#');

    const round = buildMultiStopGoogleMapsUrl(start, [a, b], true);
    assert.match(round, /destination=21\.145800%2C79\.088200/);
  });
});

describe('receiver note parsing', () => {
  it('parses receiver tag from customer submission note', () => {
    assert.deepEqual(
      parseReceiverFromNote('Receiver: Suresh (9876543210) | Call on arrival'),
      { receiverName: 'Suresh', receiverPhone: '9876543210', cleanNote: 'Call on arrival' }
    );
    assert.deepEqual(
      parseReceiverFromNote('Receiver: Anita'),
      { receiverName: 'Anita', receiverPhone: '', cleanNote: '' }
    );
    assert.deepEqual(
      parseReceiverFromNote('Just a landmark note'),
      { receiverName: '', receiverPhone: '', cleanNote: 'Just a landmark note' }
    );
  });
});

describe('farm summary & delivery day', () => {
  it('builds farm requirement message with full item lines', () => {
    const msg = buildFarmRequirementMessage([
      {
        deliveryDate: '2026-03-01',
        items: [
          { name: 'Orange', quantityKg: 10, amount: 1000 },
          { name: 'Mosambi', quantityKg: 5, amount: 500 }
        ]
      },
      {
        deliveryDate: '2026-03-01',
        items: [{ name: 'Orange', quantityKg: 2.5, amount: 250 }]
      }
    ], 'Today', 'Tribhuvan Fruits', fixedNow);
    assert.match(msg, /Tribhuvan Fruits/);
    assert.match(msg, /- 🍊 Orange x 12\.5/);
    assert.match(msg, /- 🍈 Mosambi x 5/);
    assert.match(msg, /Total Orders: 2/);
    assert.match(msg, /Total qty: 17\.5/);
  });

  it('groups multi-day farm requirements', () => {
    const msg = buildFarmRequirementMessage([
      { deliveryDate: '2026-03-01', items: [{ name: 'Orange', quantityKg: 2, amount: 200 }] },
      { deliveryDate: '2026-03-02', items: [{ name: 'Mosambi', quantityKg: 3, amount: 300 }] }
    ], 'All Dates', 'Farm', fixedNow);
    assert.match(msg, /Combined Total \(2 orders · 5 units\)/);
    assert.match(msg, /Today/);
    assert.match(msg, /Tomorrow/);
  });

  it('farm message keeps full pack SKU names', () => {
    const msg = buildFarmRequirementMessage([
      {
        deliveryDate: '2026-03-01',
        items: [
          { name: 'Organic Ambiya Orange 10 KG', quantityKg: 2, amount: 2000 },
          { name: 'Paneer 1 KG', quantityKg: 1, amount: 600 }
        ]
      }
    ], 'Today', 'Tribhuvan', fixedNow);
    assert.match(msg, /- 🍊 Organic Ambiya Orange 10 KG x 2/);
    assert.match(msg, /- 🧀 Paneer 1 KG x 1/);
  });

  it('summarizes delivery-day readiness including Lekhesh-style missing pin', () => {
    const summary = summarizeDeliveryDay([
      { customerName: 'A', deliveryStage: 'Order', deliveryStatus: 'Pending', deliveryDate: '2026-03-01', paymentStatus: 'Collect', totalAmount: 100 },
      { customerName: 'Lekhesh Jain', deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: '2026-03-01', paymentStatus: 'Collect', totalAmount: 760, address: 'Wardha (Self Delivery)', mapsUrl: '' },
      { customerName: 'C', deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: '2026-03-05', paymentStatus: 'Paid', totalAmount: 50, address: 'Y', mapsUrl: 'https://www.google.com/maps/@21.1,79.1,15z' },
      { customerName: 'D', deliveryStage: 'Delivery', deliveryStatus: 'Delivered', deliveryDate: '2026-02-28', paymentStatus: 'Paid', totalAmount: 80 },
      { customerName: 'E', deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: '2026-03-01', paymentStatus: 'Collect', totalAmount: 50, address: '', mapsUrl: 'https://www.google.com/maps/@21.1,79.1,15z' }
    ], fixedNow);
    assert.equal(summary.date, '2026-03-01');
    assert.equal(summary.inOrders, 1);
    assert.equal(summary.todayDue, 2);
    assert.equal(summary.upcoming, 1);
    assert.equal(summary.delivered, 1);
    assert.equal(summary.collectAmt, 810);
    assert.deepEqual(summary.missingPin, ['Lekhesh Jain']);
    assert.deepEqual(summary.missingAddress, ['E']);
  });
});

describe('lead follow-ups', () => {
  it('detects today / overdue / upcoming follow-ups', () => {
    const today = { followUpDate: '2026-03-01' };
    const overdue = { followUpDate: '2026-02-28' };
    const upcoming = { followUpDate: '2026-03-06' };
    assert.equal(hasFollowUp(today), true);
    assert.equal(hasFollowUp({}), false);
    assert.equal(isFollowUpToday(today, fixedNow), true);
    assert.equal(isFollowUpOverdue(overdue, fixedNow), true);
    assert.equal(isFollowUpDue(today, fixedNow), true);
    assert.equal(isFollowUpDue(overdue, fixedNow), true);
    assert.equal(isFollowUpDue(upcoming, fixedNow), false);
    assert.equal(isFollowUpUpcoming(upcoming, fixedNow), true);
  });

  it('resolves next weekday including Friday quick-pick', () => {
    // fixedNow is Sunday 1 Mar 2026 → next Friday is 6 Mar
    assert.equal(getNextWeekdayDateStr(5, fixedNow), '2026-03-06');
    // If already Friday, keep that day
    assert.equal(getNextWeekdayDateStr(5, new Date(2026, 2, 6, 9, 0, 0)), '2026-03-06');
  });

  it('formats follow-up labels relative to today', () => {
    assert.equal(formatFollowUpLabel('2026-02-28', fixedNow), 'Overdue · ' + formatDeliveryDateLabel('2026-02-28', fixedNow));
    assert.equal(formatFollowUpLabel('2026-03-01', fixedNow), 'Today');
    assert.equal(formatFollowUpLabel('2026-03-02', fixedNow), 'Tomorrow');
    assert.equal(formatFollowUpLabel('2026-03-06', fixedNow), formatDeliveryDateLabel('2026-03-06', fixedNow));
  });

  it('lists active follow-ups and counts due today', () => {
    const leads = [
      { id: 'a', status: 'Contacted', followUpDate: '2026-03-01', updatedAt: 2 },
      { id: 'b', status: 'Interested', followUpDate: '2026-03-06', updatedAt: 1 },
      { id: 'c', status: 'Ordered', followUpDate: '2026-03-01', updatedAt: 3 },
      { id: 'd', status: 'New', deprioritized: true, followUpDate: '2026-03-01', updatedAt: 4 },
      { id: 'e', status: 'New', followUpDate: '2026-02-28', updatedAt: 5 },
      { id: 'f', status: 'Contacted' }
    ];
    const active = getActiveFollowUpLeads(leads, fixedNow);
    assert.deepEqual(active.map((l) => l.id), ['e', 'a', 'b']);
    assert.equal(countTodayFollowUps(leads, fixedNow), 2);
  });
});

describe('ops essentials', () => {
  it('builds delivery attempt patch for tomorrow', () => {
    const patch = buildDeliveryAttemptPatch({ attemptCount: 1 }, 'Not home', fixedNow);
    assert.equal(patch.deliveryDate, '2026-03-02');
    assert.equal(patch.lastAttemptReason, 'Not home');
    assert.equal(patch.attemptCount, 2);
    assert.ok(ATTEMPT_REASONS.includes('Not home'));
  });

  it('classifies dispatch gaps', () => {
    const gaps = classifyDispatchGaps([
      { id: '1', address: '', mapsUrl: '' },
      { id: '2', address: 'X', mapsUrl: '' },
      { id: '3', address: 'Y', mapsUrl: 'https://www.google.com/maps/@21.1,79.1,15z' }
    ]);
    assert.equal(gaps.missingAddress.length, 1);
    assert.equal(gaps.missingPin.length, 1);
    assert.equal(gaps.ready.length, 1);
    assert.equal(isOrderDispatchReady(gaps.ready[0]), true);
    assert.equal(orderNeedsAddress(gaps.missingAddress[0]), true);
    assert.equal(orderNeedsPin(gaps.missingPin[0]), true);
  });

  it('sorts by route ids and returns stop numbers', () => {
    const sorted = sortOrdersByRouteIds([{ id: 'a' }, { id: 'b' }, { id: 'c' }], ['c', 'a']);
    assert.deepEqual(sorted.map((o) => o.id), ['c', 'a', 'b']);
    assert.equal(getRouteStopNumber('a', ['c', 'a']), 2);
    assert.equal(getRouteStopNumber('x', ['c', 'a']), null);
  });

  it('detects feedback waiting', () => {
    assert.equal(isFeedbackWaiting({ feedbackSent: true }, null), true);
    assert.equal(isFeedbackWaiting({ feedbackSent: true }, { submittedAt: 1, ratings: [{ stars: 5 }] }), false);
    assert.equal(hasSubmittedRating({ submittedAt: 1, ratings: [] }), false);
  });

  it('rolls today pending to tomorrow', () => {
    const patches = buildEndOfDayRollPatches([
      { id: '1', deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: '2026-03-01' },
      { id: '2', deliveryStage: 'Delivery', deliveryStatus: 'Delivered', deliveryDate: '2026-03-01' },
      { id: '3', deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: '2026-03-05' }
    ], fixedNow);
    assert.equal(patches.length, 1);
    assert.equal(patches[0].id, '1');
    assert.equal(patches[0].patch.deliveryDate, '2026-03-02');
  });

  it('applies doorstep item adjust totals', () => {
    const next = applyDoorstepItemAdjust({ deliveryCharge: 20 }, [
      { name: 'Orange', quantityKg: 5, amount: 500 },
      { name: 'Mosambi', quantityKg: 2, amount: 160 }
    ]);
    assert.equal(next.totalAmount, 680);
    assert.equal(next.quantityKg, 7);
    assert.equal(next.items.length, 2);
  });

  it('summarizes pack checklist', () => {
    const s = summarizePackChecklist([
      { packed: true, items: [{ name: 'Orange', quantityKg: 10 }] },
      { packed: false, items: [{ name: 'Mosambi', quantityKg: 3 }] }
    ]);
    assert.equal(s.packed, 1);
    assert.equal(s.unpacked, 1);
    assert.equal(s.orangeKg, 10);
    assert.equal(s.mosambiKg, 3);
    assert.equal(s.allPacked, false);
  });
});

describe('whatsapp broadcast', () => {
  it('builds unique audiences from leads and past orders', () => {
    const leads = [
      { id: 'l1', name: 'Madhu', phone: '9403248854' },
      { id: 'l2', name: 'Bad', phone: '12' }
    ];
    const orders = [
      { customerName: 'Madhu Jain', phone: '9403248854' },
      { customerName: 'Ravi', phone: '9123456789' }
    ];
    const onlyLeads = buildBroadcastAudience(leads, orders, 'leads');
    assert.equal(onlyLeads.length, 1);
    assert.equal(onlyLeads[0].phone, '9403248854');
    const past = buildBroadcastAudience(leads, orders, 'past_orders');
    assert.equal(past.length, 2);
    const both = buildBroadcastAudience(leads, orders, 'both');
    assert.equal(both.length, 2);
    assert.ok(both.find((r) => r.phone === '9123456789'));
  });

  it('personalizes message and tracks one-by-one send progress', () => {
    const msg = personalizeBroadcastMessage('Hi {name} from {company}', { name: 'Ravi Kumar', phone: '9123456789' }, 'Tribhuvan');
    assert.equal(msg, 'Hi Ravi Kumar from Tribhuvan');
    let session = createBroadcastSession({
      audience: 'leads',
      message: 'Hi {name}',
      recipients: [
        { name: 'A', phone: '9000000001' },
        { name: 'B', phone: '9000000002' }
      ]
    });
    assert.equal(broadcastProgress(session).pending, 2);
    assert.equal(getNextBroadcastRecipient(session).phone, '9000000001');
    session = markBroadcastRecipientSent(session, getNextBroadcastRecipient(session).id, 100);
    assert.equal(broadcastProgress(session).sent, 1);
    assert.equal(getNextBroadcastRecipient(session).phone, '9000000002');
    session = markBroadcastRecipientSkipped(session, getNextBroadcastRecipient(session).id);
    assert.equal(broadcastProgress(session).pending, 0);
    assert.equal(broadcastProgress(session).done, true);
  });
});
