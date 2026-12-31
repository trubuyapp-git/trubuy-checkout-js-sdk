import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { redirectToPayment } from '@trubuy/checkout/browser';

async function request(path, post = false) {
  const response = await fetch('/api/' + path, post ? {
    method: 'POST', redirect: 'error', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: '{}'
  } : {});
  if (!response.ok) throw new Error('Request failed');
  return response.json();
}

function Checkout() {
  const [order, setOrder] = useState(null);
  const running = useRef(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function run(action) {
    if (running.current) return;
    running.current = true;
    setBusy(action === 'checkout' ? 'Preparing checkout...' : 'Checking payment...');
    setError('');
    try {
      const result = await request(action, true);
      setOrder(previous => ({ ...previous, status: result.status }));
      if (action === 'checkout' && result.paymentUrl) {
        setBusy('Opening secure checkout...');
        redirectToPayment(result.paymentUrl, result.site);
        return;
      }
    } catch {
      setOrder(previous => previous.status === 'new' ? { ...previous, status: 'pending' } : previous);
      setError('Unable to confirm payment. Refresh status before retrying.');
    }
    running.current = false;
    setBusy('');
  }

  useEffect(() => {
    function onShow(event) {
      if (event.persisted) {
        running.current = false;
        run('status');
      }
    }
    window.addEventListener('pageshow', onShow);
    request('order').then(data => {
      setOrder(data);
      if (location.pathname === '/return') {
        if (data.status === 'new') setError('No saved order in this session.');
        else run('status');
      }
    }).catch(() => setError('Could not load checkout. Reload this page.'));
    return () => window.removeEventListener('pageshow', onShow);
  }, []);

  if (!order) return <p>{error || 'Loading checkout...'}</p>;
  return <section>
    <h1>{order.description}</h1>
    <p>Test total {order.currency} {order.amount}</p>
    <p role="status">{busy || 'Status: ' + order.status}</p>
    {error && <p role="alert">{error}</p>}
    {!busy && ['new', 'pending', 'failed'].includes(order.status) &&
      <button onClick={() => run('checkout')}>Pay with TruBuy</button>}
    {!busy && order.status !== 'new' && <button onClick={() => run('status')}>Refresh status</button>}
  </section>;
}

createRoot(document.getElementById('root')).render(<Checkout />);
