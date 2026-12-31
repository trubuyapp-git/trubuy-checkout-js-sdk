# TruBuy Checkout JavaScript SDK

Add TruBuy hosted checkout to an existing store. Your server calculates the total. When the customer confirms checkout, your server calls **`client.createPayment()`**. TruBuy creates the order and returns the payment link in **`payment.payment_url`**.

**[Create your first payment link](#4-create-a-payment-link)** · [Open checkout](#5-open-checkout) · [Verify payment](#6-verify-payment) · [Receive webhooks](#7-receive-webhooks) · [Troubleshooting](#troubleshooting)

Steps 1–4 let you generate a test link from a terminal. Steps 5–8 show how to connect your store. The examples use one EUR 49.90 order. Use a currency your merchant accepts.

## React.js example

**[Run the complete React + Express checkout](examples/react/README.md)** with a test order, a hosted payment link and a signed webhook. Start here if you prefer a working app to the individual steps below.

| Component | Responsibility |
| --- | --- |
| [React frontend](examples/react/main.jsx) | Display the server total, submit checkout, open the payment URL and show verified status on return |
| [Express backend](examples/react/app.mjs) | Create the link with `client.createPayment()`, return `payment.payment_url`, verify raw webhook bytes with `client.verifyWebhook()` and reconcile with `client.getPayment()` |
| [Integration test](examples/react/checkout.test.mjs) | Exercise retries and webhook handling without merchant credentials |

React and Next.js can use the same browser helper. The server SDK runs on Node.js. A PHP, Python or .NET backend can call the Custom API directly or use a Node.js service.

## 1. Install the SDK

Use Node.js 20 or later, npm and Git. In your merchant project, run this command.

```sh
npm install github:trubuyapp-git/trubuy-checkout-js-sdk
```

Import the package as `@trubuy/checkout`. The SDK includes TypeScript declarations and has no runtime dependencies. Only the optional `@trubuy/checkout/browser` redirect helper runs in the browser.

## 2. Configure your test store

Open **Custom API** in the TruBuy storefront integration settings.

1. Set **Custom API mode** to **Test** and confirm the gateway is also in test mode.
2. Enter your **Checkout return URL**, such as `https://shop.example/orders/return`. This is the page the customer returns to.
3. If you have a webhook handler, enter its **Payment webhook URL**, such as `https://shop.example/api/trubuy/webhook`. Otherwise leave it blank until step 7. Both URLs must be public HTTPS addresses without fragments.
4. Save the settings. Copy the merchant ID and API key into your server environment. If you restrict IP addresses, allow your server's outgoing IP.
5. Set these three environment variables in the process that will run Node.js. Replace all example values.

| Variable | Value |
| --- | --- |
| `TRUBUY_SITE` | Your TruBuy storefront root, such as `https://your-store.example` |
| `TRUBUY_MERCHANT_ID` | Merchant ID shown in Custom API |
| `TRUBUY_API_KEY` | Merchant API key, at least 24 characters |

Keep the key out of browser code, logs and source control. The examples read `process.env`. If you use an environment file, load it before running the scripts.

## 3. Check the connection

Create **`payments.mjs`** on your server. Keep the example files together.

```js
import { createTruBuy } from '@trubuy/checkout';

export const client = createTruBuy({
  site: process.env.TRUBUY_SITE,
  merchantId: process.env.TRUBUY_MERCHANT_ID,
  apiKey: process.env.TRUBUY_API_KEY,
  mode: 'test',
  timeout: 15000
});
```

Create **`check.mjs`** and run `node check.mjs`.

```js
import { client } from './payments.mjs';

const info = await client.testConnection();
console.log(info.authenticated, info.ready);
console.log(info.currencies, info.currency_decimals, info.payment_methods);
```

Expect `true true`, the enabled currencies and the payment methods. This check creates no order. If `ready` is false, check the payment page, currencies and payment methods before continuing. Use `await client.capabilities()` to read these settings later, including address requirements and link expiry.

## 4. Create a payment link

Create **`create-link.mjs`**. This example simulates a customer clicking **Pay**. Running it with a new reference creates a **test order**. It does not collect payment.

```js
import { client } from './payments.mjs';

const payment = await client.createPayment({
  reference: 'demo-earbuds-001',
  amount: '49.90',
  currency: 'EUR',
  description: 'Wireless earbuds',
  customer: { name: 'Sample Buyer', email: 'buyer@example.org' }
});

const paymentUrl = payment.payment_url;
console.log('Order', payment.order_id, 'Status', payment.status);
if (paymentUrl) {
  console.log('Open this test payment link', paymentUrl);
} else {
  console.log('No payable link. Check the order status before continuing.');
}
```

Run **`node create-link.mjs`**. Open the printed HTTPS link in your browser to see hosted checkout. Keep payment links private. Only print them during local testing.

**One call creates the order and returns its link.** Repeating the same request with the same reference retrieves the existing order. A paid, expired or cancelled order may have no `payment_url`. Use a new reference only for a genuinely new checkout.

### Replace the sample data with your checkout data

- After the customer confirms, calculate the total from trusted server prices and save the attempt before calling TruBuy. Never create a payment when rendering a cart or product page.
- Save a unique `reference` for each attempt. Use 1–96 ASCII letters, digits, periods, underscores, colons or hyphens. Reuse the reference and identical details for retries.
- Send the amount as a positive decimal string in major currency units. Use up to two decimal places, or a whole amount when `currency_decimals[code]` is zero. The SDK does not convert currencies.
- Supply a description, customer name and email. Optional fields include `customer.phone`, `billing` and `shipping`. Address objects accept `address1`, `address2`, `city`, `state`, `country` and `zip`. Use a two-letter country code.
- Save the returned `order_id` with the reference, expected amount and currency. Your application chooses how to store them.

## 5. Open checkout

### AJAX checkout (recommended)

Use the [working React frontend](examples/react/main.jsx) and [Express backend](examples/react/app.mjs) together. For a plain JavaScript frontend, use the same Express routes with the example below.

1. Load the cart and establish a session with `GET /api/order`. Page loads and reloads never call `createPayment()`. Do not run the terminal example from step 4 on a page GET or inside a React effect.
2. After the customer clicks **Pay with TruBuy**, hide the actions and send one AJAX POST to `/api/checkout`. Keep credentials, pricing and the saved reference on the server.
3. The backend creates the payment on the first submission. Concurrent requests for the same attempt share one pending operation in the example. Once an order ID is saved, the backend calls `getPayment()` to recover the existing link. If a response was lost before an ID was saved, retry using the identical saved input and reference.
4. After checking the order, the server returns JSON containing `status`, the configured `site` and, when payable, `paymentUrl` from **`payment.payment_url`**. The browser opens it using `redirectToPayment()`. A redirect inside `fetch()` alone does not navigate the customer's tab.
5. **Refresh status** calls `/api/status` only. It never creates a payment or opens a link. On return, use this same status check and ignore any payment status supplied in the query string.

The following HTML and browser module assume you have already loaded `/api/order` on the same origin. Use a bundler to resolve the browser import. For a ready-to-run project including session setup, start with the [React walkthrough](examples/react/README.md).

```html
<div id="actions">
  <button type="button" id="pay">Pay with TruBuy</button>
  <button type="button" id="refresh">Refresh status</button>
</div>
<p id="message" role="status"></p>
```

```js
import { redirectToPayment } from '@trubuy/checkout/browser';

const actions = document.querySelector('#actions');
const message = document.querySelector('#message');
const pay = document.querySelector('#pay');
const refresh = document.querySelector('#refresh');

async function submit(action) {
  if (actions.hidden) return;
  actions.hidden = true;
  message.textContent = action === 'checkout' ? 'Preparing checkout...' : 'Checking payment...';
  try {
    const response = await fetch('/api/' + action, {
      method: 'POST', credentials: 'same-origin', redirect: 'error',
      headers: { 'Content-Type': 'application/json' }, body: '{}'
    });
    if (!response.ok) throw new Error('Request failed');
    const { paymentUrl, status, site } = await response.json();
    if (action === 'checkout' && paymentUrl) {
      message.textContent = 'Opening secure checkout...';
      redirectToPayment(paymentUrl, site);
      return;
    }
    pay.hidden = !['pending', 'failed'].includes(status);
    message.textContent = 'Status: ' + status;
  } catch {
    message.textContent = 'Unable to confirm payment. Check status before retrying.';
  }
  actions.hidden = false;
}

pay.onclick = () => submit('checkout');
refresh.onclick = () => submit('status');
window.addEventListener('pageshow', event => {
  if (event.persisted) {
    actions.hidden = false;
    submit('status');
  }
});
```

For a multi-server deployment, persist the attempt before contacting TruBuy and coordinate creation with a database constraint or lock. A disabled button alone cannot prevent duplicate orders. Keep payment URLs private and use the same trusted storefront origin as your server.

## 6. Verify payment

Complete the hosted checkout using your gateway's test instructions. Create **`status.mjs`** and run `node status.mjs` with the same reference as step 4.

```js
import { client } from './payments.mjs';

const payment = await client.getPayment('demo-earbuds-001');
console.log(payment.order_id, payment.status, payment.net_paid);
```

On the return page, identify the customer's saved attempt from your server session or an authorized order lookup. Query TruBuy using the saved reference. A customer can return without paying.

| Status | What your store should do |
| --- | --- |
| `paid` | Match the reference, order ID, currency and amount to your saved order. Fulfill once. |
| `pending`, `authorized`, `partial` | Show the current status and wait for full payment. |
| `failed` | Offer another attempt only if `can_retry` and `payment_url` are present. |
| `expired`, `cancelled` | Stop offering the old link. |
| `refunded`, `partially_refunded` | Update the refund record and remaining net payment. |

## 7. Receive webhooks

Use webhooks to update your store even if the customer closes the browser. Create a public POST route matching the webhook URL from step 2. This example uses a Web Request handler. **You supply `savePayment` in `orders.mjs`** using your own database.

Read the raw body before JSON parsing. The SDK verifies the signature, merchant, mode and timestamp. Keep your server clock synchronized within the five-minute verification window.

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

In `savePayment`, match the order as in step 6, ignore older revisions and record each event ID only once. Save the update and mark the event processed together. Use the same fulfillment check for both the return page and webhook so they cannot fulfill twice. Acknowledge already processed events without repeating their effects.

Deploy the route, save its URL in Custom API, then select **Send test webhook**. Expect **HTTP 200** and **Test webhook received and signature verified.** This test creates no order. A normal payment notification returns **204** after your handler saves it. TruBuy makes the first delivery immediately and uses the configured retry count for unsuccessful deliveries.

## 8. Cancel an unused payment

Only cancel after an authorized user requests it. To test, use a separate unpaid checkout with a new reference and check it before opening the hosted page. Pass its saved reference to this server function.

```js
import { client } from './payments.mjs';

export async function cancelUnusedPayment(reference) {
  const payment = await client.getPayment(reference);
  if (!payment.can_cancel) return payment.status;
  const result = await client.cancelPayment(reference);
  return result.status;
}
```

A successful cancellation returns `cancelled`. Cancellation disables an unused link. It does not refund a payment.

## Troubleshooting

| Symptom | Next action |
| --- | --- |
| Authentication fails | Check the storefront root, credentials, test/live settings, server clock and allowed IPs. |
| No link appears | Check `status`, `expires_at` and the saved reference. Look for an existing order before retrying. |
| Request times out | Call `getPayment(reference)` first. A timeout can occur after TruBuy creates the order. |
| Webhook returns 401 | Pass the unmodified body and original headers. Check the API key, merchant, mode and clock. |
| Webhook returns 503 | Check the status lookup and database write. Allow delivery retries. |

For a `TruBuyError`, inspect `code`, `status`, `retryable` and `action`. Transport failures have status 0. For `retry_same_reference`, retry only with the original data and a limited delay between attempts. For `review_order`, inspect the original order in TruBuy. For `check_request`, correct the input or configuration. The SDK never resubmits automatically. Invalid local input can raise a `TypeError` or `RangeError`.

## Before going live

Test success, decline, retry, duplicate submission, cancellation, refund and duplicate webhook delivery. Confirm each order is fulfilled at most once. Verify the return and webhook URLs, then deliberately switch the gateway, Custom API and server client to live mode together.

## For SDK contributors

Run `npm test` in a clone of this repository. The standalone tests use simulated responses and temporary signing keys. To install from an archive, run `npm pack` in the clone, then use `npm install /path/to/trubuy-checkout-0.2.1.tgz` in the merchant project.
