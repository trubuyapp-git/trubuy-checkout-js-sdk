import express from 'express';
import { randomUUID } from 'node:crypto';

export function appFor(client, site) {
  const app = express();
  // One test item. Replace this and the in-memory maps with your own database.
  const item = { description: 'Wireless earbuds', amount: '49.90', currency: 'EUR' };
  const attempts = new Map();
  const sessions = new Map();
  const processed = new Set();

  function sessionKey(req) {
    return req.headers.cookie?.match(/(?:^|; *)demo=([a-f0-9-]{36})(?:;|$)/)?.[1];
  }

  function save(order, payment) {
    const expected = order.input;
    if (payment.reference !== expected.reference || payment.amount !== expected.amount ||
        payment.currency !== expected.currency || !payment.order_id ||
        (order.id && order.id !== payment.order_id) || !Number.isSafeInteger(payment.revision)) {
      throw new Error('Payment mismatch');
    }
    const closed = ['cancelled', 'expired'].includes(payment.status);
    if (payment.revision < order.revision || (payment.revision === order.revision &&
        !(closed && ['pending', 'failed'].includes(order.status)))) return;
    order.id = payment.order_id;
    order.revision = payment.revision;
    order.status = payment.status;
    // This demo only displays status. It never ships goods.
  }

  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  // Keep this route BEFORE express.json(). Verify the exact bytes received.
  app.post('/api/trubuy/webhook', express.raw({ type: '*/*', limit: 20000, inflate: false }),
    async (req, res) => {
      let event;
      try {
        event = client.verifyWebhook(req.body, req.headers);
      } catch {
        return res.sendStatus(401);
      }
      if (event.event_type === 'webhook.test' && event.test === true) {
        return res.json({ reference: event.reference,
          message: 'Test webhook received and signature verified.' });
      }
      if (processed.has(event.event_id)) return res.sendStatus(204);
      const order = attempts.get(event.reference);
      if (!order) return res.sendStatus(404);
      try {
        const current = await client.getPayment(event.reference);
        if (processed.has(event.event_id)) return res.sendStatus(204);
        if (event.order_id !== current.order_id || event.amount !== item.amount ||
            event.currency !== item.currency) return res.sendStatus(409);
        save(order, current);
        processed.add(event.event_id);
        return res.sendStatus(204);
      } catch {
        return res.sendStatus(503);
      }
    });

  // An opaque cookie ties this browser to one test order. Loading creates no payment.
  app.get('/api/order', async (req, res) => {
    let key = sessionKey(req);
    if (!sessions.has(key)) {
      key = randomUUID();
      sessions.set(key, randomUUID());
      res.cookie('demo', key, { httpOnly: true, sameSite: 'lax', secure: req.secure });
    }
    res.json({ ...item, status: attempts.get(sessions.get(key))?.status ?? 'new' });
  });

  // Bind overlapping submissions to one operation for this saved attempt.
  async function openPayment(order) {
    if (order.id) {
      const payment = await client.getPayment(order.input.reference);
      save(order, payment);
      return payment;
    }
    if (!order.creating) {
      order.creating = client.createPayment(order.input).then(payment => {
        save(order, payment);
        return payment;
      }).finally(() => { delete order.creating; });
    }
    return order.creating;
  }

  app.use(express.json({ limit: '2kb' }));
  app.post('/api/checkout', async (req, res) => {
    if (!req.is('application/json')) return res.sendStatus(415);
    const key = sessionKey(req);
    if (!sessions.has(key)) return res.sendStatus(400);
    let order = attempts.get(sessions.get(key));
    if (!order) {
      order = { input: { ...item, reference: sessions.get(key),
        customer: { name: 'Sample Buyer', email: 'buyer@example.org' } },
        status: 'pending', revision: -1 };
      attempts.set(order.input.reference, order);
    }
    try {
      const payment = await openPayment(order);
      const paymentUrl = payment.status === order.status && payment.revision === order.revision && (order.status === 'pending' || (order.status === 'failed' && payment.can_retry))
        ? payment.payment_url : undefined;
      res.json({ paymentUrl, site, status: order.status });
    } catch {
      res.status(502).json({ error: 'Check the order before retrying.' });
    }
  });

  app.post('/api/status', async (req, res) => {
    if (!req.is('application/json')) return res.sendStatus(415);
    const key = sessionKey(req);
    const order = attempts.get(sessions.get(key));
    if (!order) return res.sendStatus(404);
    try {
      save(order, await client.getPayment(order.input.reference));
      res.json({ status: order.status });
    } catch {
      res.sendStatus(503);
    }
  });

  app.use(express.static('dist'));
  app.get('/return', (_req, res) => res.sendFile('dist/index.html', { root: process.cwd() }));
  return app;
}
