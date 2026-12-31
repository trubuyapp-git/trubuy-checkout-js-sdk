export function redirectToPayment(paymentUrl,storeOrigin){
  const url=new URL(paymentUrl);
  if(url.origin!==new URL(storeOrigin).origin||url.username||url.password||
    (url.protocol!=='https:'&&!(url.protocol==='http:'&&url.hostname==='127.0.0.1')))
    throw new Error('Invalid hosted payment URL');
  window.location.assign(url.href);
}
