import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac,randomUUID} from 'node:crypto';
import {createTruBuy,TruBuyError} from '@trubuy/payments';
import {redirectToPayment} from '@trubuy/payments/browser';

const config={site:'https://shop.example',merchantId:'demo',apiKey:randomUUID()};
const client=createTruBuy(config);
const payment={reference:'demo-123',amount:'30.00',currency:'JPY',description:'Example',customer:{name:'Example',email:'buyer@example.org'}};
const sign=(path,time,body)=>createHmac('sha256',config.apiKey).update([path,time,body].join('\n')).digest('hex');

test('all five routes sign the exact request and reuse the reference',async t=>{
  const paths=[];
  t.mock.method(globalThis,'fetch',async(url,{headers,body})=>{
    const path=url.split('/wp-json/tba/v2/')[1];
    paths.push(path);
    assert.equal(headers['x-trubuy-signature'],sign(path,headers['x-timestamp'],body));
    const data=JSON.parse(body);
    assert.equal(data.mode,'test');
    assert.equal(data.merchant_id,'demo');
    if(path.startsWith('payments')) assert.equal(data.reference,payment.reference);
    return Response.json({...data,ready:true,currencies:['JPY'],status:path.endsWith('/cancel')?'cancelled':'pending'});
  });
  assert.ok((await client.testConnection()).ready);
  assert.deepEqual((await client.capabilities()).currencies,['JPY']);
  await client.createPayment(payment);
  await client.getPayment(payment.reference);
  assert.equal((await client.cancelPayment(payment.reference)).status,'cancelled');
  assert.deepEqual(paths,['connection','capabilities','payments','payments/status','payments/cancel']);
});
test('errors keep recovery guidance without automatic resubmission',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({code:'review',message:'Check order',data:{action:'review_order',retryable:false}},{status:409}));
  await assert.rejects(client.createPayment(payment),{name:'TruBuyError',retryable:false,action:'review_order',status:409});
  mock.mock.mockImplementation(async()=>{throw Error('timeout')});
  await assert.rejects(client.createPayment(payment),e=>e instanceof TruBuyError&&e.retryable&&e.action==='retry_same_reference');
  assert.equal(mock.mock.callCount(),2);
});
test('reject incorrect totals and unsafe destinations',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({...payment,merchant_id:'demo',mode:'test',amount:'31.00'}));
  await assert.rejects(client.createPayment(payment),/total/);
  mock.mock.mockImplementation(async()=>Response.json({...payment,merchant_id:'demo',mode:'test',payment_url:'https://wrong.example/'}));
  await assert.rejects(client.createPayment(payment),/destination/);
  assert.throws(()=>redirectToPayment('https://wrong.example/',config.site),/Invalid/);
  assert.throws(()=>createTruBuy({...config,site:'http://shop.example'}));
});
test('signed test events, raw bytes, wrong merchant, tampering and stale timestamps',()=>{
  const raw=JSON.stringify({event_type:'webhook.test',test:true,merchant_id:'demo',mode:'test',reference:'TEST-1',event_id:'abc',status:'test'});
  const headers=(ts=String(Math.floor(Date.now()/1000)))=>({'X-Timestamp':ts,'X-TruBuy-Signature':sign('webhook',ts,raw)});
  assert.equal(client.verifyWebhook(Buffer.from(raw),headers()).reference,'TEST-1');
  assert.equal(client.verifyWebhook(raw,new Headers(headers())).status,'test');
  assert.throws(()=>client.verifyWebhook(raw+' ',headers()));
  assert.throws(()=>client.verifyWebhook(raw,headers('1000000000')));
  assert.throws(()=>createTruBuy({...config,merchantId:'other'}).verifyWebhook(raw,headers()));
});
