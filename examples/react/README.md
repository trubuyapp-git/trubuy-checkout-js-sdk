# React.js checkout with Node.js and Express

Buy one pair of wireless earbuds for EUR 49.90 in test mode. React renders the item and opens hosted checkout. Express sets the price, creates the payment link and checks the payment status. The browser never receives the API key.

## 1. Build and run the offline test

Use Git, npm and Node.js 22.12+ or 24. From a terminal, run

```sh
git clone https://github.com/trubuyapp-git/trubuy-checkout-js-sdk.git
cd trubuy-checkout-js-sdk/examples/react
npm ci
npm test
npm run build
```

Already cloned the SDK? Start at the `cd` step. This example imports the SDK from the repository root using `file:../..`. For a separate merchant project, install [the GitHub package](../../README.md#1-install-the-sdk) instead.

[The test](checkout.test.mjs) simulates the payment service and uses the SDK to verify signed webhook bodies. It needs no merchant account. It checks for price changes submitted by a browser, duplicate submissions, tampered messages, repeat deliveries and stale revisions.

## 2. Configure one test storefront

1. Copy [.env.example](.env.example) to `.env` in this directory. Use `cp .env.example .env` or PowerShell's `Copy-Item .env.example .env`.
2. Set `TRUBUY_SITE` to the HTTPS storefront root. Enter the Custom API merchant ID and key as `TRUBUY_MERCHANT_ID` and `TRUBUY_API_KEY`. Keep these server-side. Never put the key in a `VITE_` variable.
3. Enable Test mode for both the Custom API and gateway. Choose an EUR-enabled storefront that accepts a name and email without mandatory shipping fields.
4. Route a temporary public HTTPS address to the local Express server on port 3000. Use a private test environment and fictional customer details. In Custom API, save the following URLs with your actual hostname.

| Setting | Example |
| --- | --- |
| Checkout return URL | `https://demo.example/return` |
| Payment webhook URL | `https://demo.example/api/trubuy/webhook` |

Run `npm start`. [server.mjs](server.mjs) checks the connection and EUR support. Open the **public HTTPS address** in your browser so the return page can use the same cookie. TruBuy cannot deliver webhooks to localhost. Keep the server running throughout checkout.

## 3. Create the payment link and open checkout

1. [main.jsx](main.jsx) loads `GET /api/order`. This establishes a browser session and displays the server price. It does not create a TruBuy order.
2. Click **Pay with TruBuy**. React sends an empty JSON object to `POST /api/checkout`. [app.mjs](app.mjs) saves the fixed amount, currency, sample buyer and a reference assigned by the server. The buttons hide while the AJAX request runs. Reloading reads the saved status. Overlapping submissions share one creation request. After the order ID is saved, another Pay click retrieves the current link with `client.getPayment()`. If creation was interrupted, retries reuse the same reference and input.
3. **This is where the payment link is created**, inside the Express handler.

```js
order.creating = client.createPayment(order.input).then(payment => {
  save(order, payment);
  return payment;
}).finally(() => { delete order.creating; });
```

The response contains `payment.order_id`, `payment.status` and, when available, **`payment.payment_url`**. Express checks the order details and returns that URL as `paymentUrl` only for a payable attempt. React then calls

```js
redirectToPayment(result.paymentUrl, result.site);
```

4. Complete or cancel the hosted checkout using your gateway's test instructions. On `/return`, React requests `POST /api/status`. The server calls `client.getPayment()` with the saved reference. **Refresh status** repeats this check without creating another payment. A browser redirect alone cannot confirm payment.

## 4. Verify webhook delivery

Use **Send test webhook** in the storefront. Expect HTTP 200 and “Test webhook received and signature verified.” This checks delivery without updating an order.

The [webhook route](app.mjs) runs before the JSON middleware. It uses `express.raw()` so the SDK receives the original bytes.

```js
event = client.verifyWebhook(req.body, req.headers);
```

The SDK checks the signature, timestamp, merchant and mode. Invalid notifications receive 401. For a payment event, the server looks up the reference, fetches current payment data from TruBuy, matches the order ID, amount and currency, and ignores stale revisions. It acknowledges a recorded event with 204. A temporary lookup failure returns 503 for retry.

The webhook works even if the shopper closes the browser. To check it independently, complete a test payment, inspect webhook delivery in the storefront, then open `/api/order` in the same browser. That endpoint reads the saved status without contacting TruBuy.

## 5. Adapt the example to your store

This is a single-process, single-order demo. A fresh browser profile starts another attempt. Restarting the server clears all sessions, orders and event IDs. Do not restart between submitting and retrying a payment.

Before going live, authenticate the shopper, add CSRF protection and rate limits, and bind each attempt to an authorized cart. Calculate totals and any required addresses on your server. Use secure cookies on HTTPS and configure trusted proxy handling for your deployment. Store attempts and event IDs durably. Use unique constraints and a transaction for revision checks, event recording and a single fulfillment decision. Only fulfill once after matching a fully paid order. This demo never fulfills orders.

See [payment statuses](../../README.md#6-verify-payment) and [troubleshooting](../../README.md#troubleshooting).
