import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { redirectToPayment } from '@trubuy/checkout/browser';

async function request(path, post = false) {
  const response = await fetch('/api/' + path, post ? {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}'
  } : {});
  if (!response.ok) throw new Error('Request failed');
  return response.json();
}

function Checkout() {
  const [order, setOrder] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(action) {
    setBusy(true);
    setError('');
    try {
      const result = await request(action, true);
      setOrder(previous => ({ ...previous, status: result.status }));
      if (action === 'checkout' && result.paymentUrl) {
        redirectToPayment(result.paymentUrl, result.site);
      }
    } catch {
      setOrder(previous => previous.status === 'new' ? { ...previous, status: 'pending' } : previous);
      setError('Unable to confirm payment. Refresh status before retrying.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    request('order').then(data => {
      setOrder(data);
      if (location.pathname === '/return') {
        if (data.status === 'new') setError('No saved order in this session.');
        else run('status');
      }
    }).catch(() => setError('Could not load checkout. Reload this page.'));
  }, []);

  if (!order) return <p>{error || 'Loading checkout...'}</p>;
  return <section>
    <h1>{order.description}</h1>
    <p>Test total {order.currency} {order.amount}</p>
    <p role="status">{busy ? 'Please wait...' : 'Status: ' + order.status}</p>
    {error && <p role="alert">{error}</p>}
    {!busy && ['new', 'pending', 'failed'].includes(order.status) &&
      <button onClick={() => run('checkout')}>Pay with TruBuy</button>}
    {!busy && order.status !== 'new' && <button onClick={() => run('status')}>Refresh status</button>}
  </section>;
}

createRoot(document.getElementById('root')).render(<Checkout />);
