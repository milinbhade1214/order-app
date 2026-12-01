import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeHtml,
  normalizePhone10,
  sanitizePhoneInput,
  getWhatsAppDigits,
  getLocalDateStr,
  formatDeliveryDateLabel,
  isInOrdersTab,
  isInDeliveriesTab,
  isUpcomingOrder,
  isTodayOrDueOrder,
  isDeliveredInDeliveries,
  getOrderItems,
  getOrderTotal,
  fillTemplate,
  parseMapCoords,
  extractLatLng,
  isDeliveryPassValid,
  haversineKm,
  solveExactShortestOrder,
  planShortestRoute,
  buildMultiStopGoogleMapsUrl,
  parseReceiverFromNote,
  formatOrderSummaryText,
  buildFarmRequirementMessage,
  summarizeDeliveryDay
} from './logic.js';

const fixedNow = new Date(2026, 2, 1, 12, 0, 0); // 1 Mar 2026 local

describe('phones', () => {
  it('normalizes to last 10 digits', () => {
    assert.equal(normalizePhone10('919403248854'), '9403248854');
    assert.equal(normalizePhone10('9403248854'), '9403248854');
    assert.equal(normalizePhone10('+91 94032-48854'), '9403248854');
  });

  it('sanitizes input keeping leading +', () => {
    assert.equal(sanitizePhoneInput('+91 94032 48854'), '+919403248854');
    assert.equal(sanitizePhoneInput('94032-48854'), '9403248854');
  });

  it('prefixes India country code for WhatsApp 10-digit numbers', () => {
    assert.equal(getWhatsAppDigits('9403248854'), '919403248854');
    assert.equal(getWhatsAppDigits('919403248854'), '919403248854');
  });
});

describe('dates & delivery buckets', () => {
  it('formats local YYYY-MM-DD with offsets', () => {
    assert.equal(getLocalDateStr(0, fixedNow), '2026-03-01');
    assert.equal(getLocalDateStr(1, fixedNow), '2026-03-02');
    assert.equal(getLocalDateStr(-1, fixedNow), '2026-02-28');
  });

  it('labels today/tomorrow', () => {
    assert.equal(formatDeliveryDateLabel('2026-03-01', fixedNow), 'Today');
    assert.equal(formatDeliveryDateLabel('2026-03-02', fixedNow), 'Tomorrow');
    assert.equal(formatDeliveryDateLabel('', fixedNow), 'Today');
  });

  it('splits orders vs deliveries tabs', () => {
    assert.equal(isInOrdersTab({ deliveryStage: 'Order' }), true);
    assert.equal(isInDeliveriesTab({ deliveryStage: 'Order' }), false);
    assert.equal(isInDeliveriesTab({ deliveryStage: 'Delivery' }), true);
    assert.equal(isInOrdersTab({ deliveryStatus: 'Pending' }), true);
    assert.equal(isInDeliveriesTab({ deliveryStatus: 'Delivered' }), true);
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
    assert.equal(isDeliveredInDeliveries(delivered), true);
    assert.equal(isDeliveredInDeliveries(stillOrder), false);
    // Array#filter passes (item, index) — index must not break date helpers
    assert.equal([due, upcoming].filter(isTodayOrDueOrder).length >= 0, true);
    assert.equal(isTodayOrDueOrder(due, 0), true);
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
    assert.equal(formatOrderSummaryText({ fruit: 'Orange', quantityKg: 10, amount: 400 }), '10 kg Orange');
  });
});

describe('templates & html', () => {
  it('fills placeholders and cleans whitespace', () => {
    assert.equal(
      fillTemplate('Hi {name} from {company}', { name: 'Ravi', company: 'Farm' }),
      'Hi Ravi from Farm'
    );
    assert.equal(fillTemplate('Hi {name}', { name: null }), 'Hi');
  });

  it('escapes html', () => {
    assert.equal(escapeHtml('<b>&"\''), '&lt;b&gt;&amp;&quot;&#39;');
  });
});

describe('map coords', () => {
  it('parses common Google Maps URL shapes', () => {
    assert.deepEqual(parseMapCoords('https://www.google.com/maps/@21.1458,79.0882,15z'), { lat: 21.1458, lng: 79.0882 });
    assert.deepEqual(parseMapCoords('https://www.google.com/maps?q=21.1,79.1'), { lat: 21.1, lng: 79.1 });
    assert.deepEqual(parseMapCoords('https://www.google.com/maps/place/21.2,+79.3'), { lat: 21.2, lng: 79.3 });
    assert.equal(parseMapCoords('https://maps.app.goo.gl/abc'), null);
  });

  it('prefers cached coords over URL parsing', () => {
    const cached = { lat: 1, lng: 2 };
    assert.equal(extractLatLng('https://www.google.com/maps/@21.1458,79.0882,15z', cached), cached);
  });
});

describe('delivery pass validity', () => {
  it('rejects missing or expired passes', () => {
    assert.equal(isDeliveryPassValid(null), false);
    assert.equal(isDeliveryPassValid({ expiresAt: 1000 }, 2000), false);
    assert.equal(isDeliveryPassValid({ expiresAt: 3000 }, 2000), true);
    assert.equal(isDeliveryPassValid({}), true);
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

  it('respects custom route order', () => {
    const plan = planShortestRoute(start, [a, b, c], { customRouteIds: ['c', 'a', 'b'], returnToStart: false });
    assert.deepEqual(plan.stops.map((s) => s.ord.id), ['c', 'a', 'b']);
    assert.ok(plan.totalRoadKm > 0);
  });

  it('builds multi-stop Google Maps URL', () => {
    const url = buildMultiStopGoogleMapsUrl(start, [a, b], false);
    assert.match(url, /destination=/);
    assert.match(url, /origin=/);
    assert.match(url, /waypoints=/);
  });
});

describe('receiver note parsing', () => {
  it('parses receiver tag from customer submission note', () => {
    assert.deepEqual(
      parseReceiverFromNote('Receiver: Suresh (9876543210) | Call on arrival'),
      { receiverName: 'Suresh', receiverPhone: '9876543210', cleanNote: 'Call on arrival' }
    );
    assert.deepEqual(
      parseReceiverFromNote('Just a landmark note'),
      { receiverName: '', receiverPhone: '', cleanNote: 'Just a landmark note' }
    );
  });
});

describe('farm summary & delivery day', () => {
  it('builds farm requirement message with kg totals', () => {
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
    assert.match(msg, /Orange: 12\.5 kg/);
    assert.match(msg, /Mosambi: 5 kg/);
    assert.match(msg, /Total Orders: 2/);
    assert.match(msg, /Total Weight: 17\.5 kg/);
  });

  it('summarizes delivery-day readiness', () => {
    const summary = summarizeDeliveryDay([
      { customerName: 'A', deliveryStage: 'Order', deliveryStatus: 'Pending', deliveryDate: '2026-03-01', paymentStatus: 'Collect', totalAmount: 100 },
      { customerName: 'B', deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: '2026-03-01', paymentStatus: 'Collect', totalAmount: 200, address: 'X', mapsUrl: '' },
      { customerName: 'C', deliveryStage: 'Delivery', deliveryStatus: 'Pending', deliveryDate: '2026-03-05', paymentStatus: 'Paid', totalAmount: 50, address: 'Y', mapsUrl: 'https://www.google.com/maps/@21.1,79.1,15z' },
      { customerName: 'D', deliveryStage: 'Delivery', deliveryStatus: 'Delivered', deliveryDate: '2026-02-28', paymentStatus: 'Paid', totalAmount: 80 }
    ], fixedNow);
    assert.equal(summary.date, '2026-03-01');
    assert.equal(summary.inOrders, 1);
    assert.equal(summary.todayDue, 1);
    assert.equal(summary.upcoming, 1);
    assert.equal(summary.delivered, 1);
    assert.equal(summary.collectAmt, 200);
    assert.deepEqual(summary.missingPin, ['B']);
  });
});
