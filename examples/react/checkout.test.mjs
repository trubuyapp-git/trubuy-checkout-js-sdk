import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createTruBuy } from '@trubuy/checkout';
import { appFor } from './app.mjs';

test('one order, signed notifications, and a verified return', async t => {
  const apiKey = 'fictional-example-key-for-tests';
  const site = 'https://store.example';
  const sdk = createTruBuy({ site, merchantId: 'demo', apiKey, mode: 'test' });
  let calls = 0, lookups = 0, payment;
  const client = {
    ...sdk,
    async createPayment(input) {
      calls++;
      await new Promise(resolve => setTimeout(resolve, 60));
      assert.equal(input.amount, '49.90');
      if (payment) assert.equal(input.reference, payment.reference);
      payment ??= { ...input, order_id: '1', status: 'pending', revision: 1,
        merchant_id: 'demo', mode: 'test', payment_url: site + '/pay' };
      return payment;
    },
    async getPayment(ref) {
      lookups++;
      assert.equal(ref, payment.reference);
      return payment;
    }
  };
  const server = appFor(client, site).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => server.close());
  const base = 'http://127.0.0.1:' + server.address().port;
  const page = await fetch(base + '/api/order');
  const cookie = page.headers.get('set-cookie').split(';')[0];
  assert.equal(calls, 0);
  const post = (path, body, headers = {}) => fetch(base + '/api/' + path, {
    method: 'POST', body, headers: { 'content-type': 'application/json', ...headers }
  });
  const pay = () => post('checkout', '{"amount":"0.01"}', { cookie });
  for (const res of await Promise.all([pay(), pay()])) {
    assert.equal((await res.json()).paymentUrl, site + '/pay');
  }
  assert.equal(calls, 1);
  const reload = await fetch(base + '/api/order', { headers: { cookie } });
  assert.equal((await reload.json()).status, 'pending');
  const beforeRetry = lookups;
  assert.equal((await (await pay()).json()).paymentUrl, site + '/pay');
  assert.equal(lookups, beforeRetry + 1);
  assert.equal(calls, 1);
  const notify = (event, tamper = false) => {
    const raw = JSON.stringify(event);
    const time = String(Math.floor(Date.now() / 1000));
    const signature = createHmac('sha256', apiKey)
      .update(['webhook', time, raw].join('\n')).digest('hex');
    return post('trubuy/webhook', raw + (tamper ? ' ' : ''), {
      'x-timestamp': time, 'x-trubuy-signature': signature
    });
  };
  const probe = { ...payment, event_id: 'probe', event_type: 'webhook.test', test: true };
  assert.equal((await notify(probe, true)).status, 401);
  assert.equal((await notify(probe)).status, 200);
  assert.equal(lookups, beforeRetry + 1);
  payment = { ...payment, revision: 2, status: 'paid', net_paid: '49.90' };
  const event = { ...payment, event_id: 'paid-1' };
  assert.equal((await notify(event)).status, 204);
  assert.equal((await notify(event)).status, 204);
  assert.equal(lookups, beforeRetry + 2);
  payment = { ...payment, revision: 1, status: 'pending' };
  const status = await post('status', '{}', { cookie });
  assert.equal((await status.json()).status, 'paid');
  assert.equal((await (await pay()).json()).paymentUrl, undefined);
  assert.equal(calls, 1);
});
