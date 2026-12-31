# TruBuy Checkout JavaScript SDK

Connect an existing checkout to TruBuy hosted payments. Use Node.js 20 or newer on your server. The SDK includes TypeScript declarations and has no runtime dependencies. Your application owns its cart, prices, orders and storage.

## Install

From a checkout of this repository, run `npm pack`. In your merchant project, install the resulting archive with its actual path.

```sh
npm install ./trubuy-checkout-0.2.1.tgz
```

For the public GitHub repository, install directly with Git and npm.

```sh
npm install github:trubuyapp-git/trubuy-checkout-js-sdk
```

The import name is `@trubuy/checkout`. This version is distributed as source and a tarball. It does not require a registry release.

## Connect in test mode

Use your storefront's Custom API settings. Set the mode to Test and save the checkout return URL and webhook URL. Set TRUBUY_SITE to the store's HTTPS root URL and place TRUBUY_MERCHANT_ID and TRUBUY_API_KEY in server environment variables. Keep the key out of browser code, public environment variables and logs.

```js
// payments.mjs
import { createTruBuy } from '@trubuy/checkout';

export const client = createTruBuy({
  site: process.env.TRUBUY_SITE,
  merchantId: process.env.TRUBUY_MERCHANT_ID,
  apiKey: process.env.TRUBUY_API_KEY,
  mode: 'test',
  timeout: 15000
});
```

Run a connection check during setup. It does not create an order.

```js
import { client } from './payments.mjs';
const info = await client.testConnection();
console.log(info.authenticated, info.ready, info.currencies, info.payment_methods);
```

Use `await client.capabilities()` to read the merchant's enabled currencies, decimal limits, address settings and payment methods. Check `currency_decimals[code]` for whole-unit currencies. To go live, deliberately match the client, merchant API and gateway modes.

## Submit checkout

Only call this server function after the customer confirms checkout. Recalculate the amount on your server. Persist a unique reference for each checkout attempt before the first request. Use 1 to 96 letters, digits, dots, dashes, underscores or colons.

```js
import { client } from './payments.mjs';

export async function startPayment(savedAttempt) {
  const payment = await client.createPayment({
    reference: savedAttempt.reference,
    amount: '49.90', // example server-calculated decimal string
    currency: 'EUR',
    description: 'Wireless earbuds',
    customer: { name: 'Sample Buyer', email: 'buyer@example.org' },
    billing: { country: 'JM', city: 'Kingston' }
  });
  // Store the returned order_id alongside the reference.
  return payment;
}
```

For shipping, supply a `shipping` address with optional address1, address2, city, state, country and zip. Use two-letter country codes. Send only the checkout URL to the browser when available. For an AJAX checkout, the optional browser helper checks the URL against a fixed trusted store origin.

```js
import { redirectToPayment } from '@trubuy/checkout/browser';
redirectToPayment(paymentUrl, 'https://your-store.example');
```

## Check or cancel a payment

```js
const payment = await client.getPayment(reference);
if (customerRequestedCancellation && payment.can_cancel) {
  await client.cancelPayment(reference);
}
```

Use server-side customer authorization before exposing either action. An unused unpaid link may be cancelled. Cancellation does not refund a payment. For a failed payment use the returned payment_url only when can_retry is true. A browser return alone never proves payment.

## Receive webhooks

Example for a Node.js server with a Web Request handler. Supply your own durable `savePayment` function. Check the saved reference, order ID, currency and amount, ignore older revisions, and apply each event ID once. Only fulfill a verified paid order once. Handle refunds and partial payments separately.

```js
import { client } from './payments.mjs';
import { savePayment } from './orders.mjs';

export async function POST(request) {
  let event;
  try {
    event = client.verifyWebhook(await request.text(), request.headers);
  } catch {
    return new Response(null, { status: 401 });
  }
  if (event.event_type === 'webhook.test' && event.test === true) {
    return Response.json({
      reference: event.reference,
      message: 'Test webhook received and signature verified.'
    });
  }
  try {
    const current = await client.getPayment(event.reference);
    await savePayment(current, event.event_id);
    return new Response(null, { status: 204 });
  } catch {
    return new Response(null, { status: 503 });
  }
}
```

Pass the raw request body before parsing JSON. Keep the server clock synchronized. Verification checks the signature, five-minute timestamp window, merchant and environment. Use Send test webhook in the storefront to verify the HTTP 200 confirmation without a payment.

## Recover from failures

API and transport errors use `TruBuyError` with code, status, retryable and action. Transport errors have status 0. For retry_same_reference, check status first and reuse the original reference and identical checkout data with bounded backoff. For review_order, inspect the merchant order before proceeding. For check_request, correct the input or configuration. The SDK never automatically repeats checkout. Invalid local inputs may throw TypeError or RangeError.

## Run tests

Run `npm test` in the source directory. Tests use simulated responses and ephemeral signing keys. No account or live payment is required.
