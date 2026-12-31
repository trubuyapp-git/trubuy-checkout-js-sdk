import { createTruBuy } from '@trubuy/checkout';
import { appFor } from './app.mjs';

const site = process.env.TRUBUY_SITE;
const client = createTruBuy({
  site,
  merchantId: process.env.TRUBUY_MERCHANT_ID,
  apiKey: process.env.TRUBUY_API_KEY,
  mode: 'test'
});

const connection = await client.testConnection();
if (!connection.ready || !connection.authenticated || !connection.currencies.includes('EUR')) {
  throw new Error('Check test credentials, checkout readiness and EUR support.');
}
appFor(client, site).listen(3000, '127.0.0.1', () => {
  console.log('Test checkout at http://127.0.0.1:3000');
});
