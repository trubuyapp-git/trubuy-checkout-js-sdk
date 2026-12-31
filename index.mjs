import {createHmac,timingSafeEqual} from 'node:crypto';

export class TruBuyError extends Error {
  constructor(message,{code='transport',status=0,retryable=false,action='check_request'}={}){
    super(message);
    this.name='TruBuyError';
    Object.assign(this,{code,status,retryable,action});
  }
}

export function createTruBuy({site,merchantId,apiKey,mode='test',localFixture=false,timeout=15000}){
  const base=new URL(site);
  const local=localFixture&&mode==='test'&&base.hostname==='127.0.0.1'&&base.protocol==='http:';
  if((base.protocol!=='https:'&&!local)||base.username||base.password||base.search||base.hash||
    !['test','live'].includes(mode)||typeof merchantId!=='string'||!merchantId.trim()||!Number.isSafeInteger(timeout)||timeout<1||timeout>2147483647||typeof apiKey!=='string'||apiKey.length<24)
    throw new TypeError('Invalid TruBuy configuration');
  const sign=(path,time,raw)=>createHmac('sha256',apiKey).update([path,time,raw].join('\n')).digest('hex');
  function check(ref){
    if(typeof ref!=='string'||!/^[-A-Za-z0-9_.:]{1,96}$/.test(ref))throw new TypeError('Invalid payment reference');
  }
  async function request(path,input={}){
    const raw=JSON.stringify({...input,merchant_id:merchantId,mode});
    if(Buffer.byteLength(raw)>20000)throw new RangeError('Request too large');
    const time=String(Math.floor(Date.now()/1000));
    let res,result;
    try {
      res=await fetch(base.href.replace(/\/$/,'')+'/wp-json/tba/v2/'+path,{
        method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(timeout),body:raw,
        headers:{'content-type':'application/json','x-timestamp':time,'x-trubuy-signature':sign(path,time,raw)}
      });
      result=await res.json().catch(()=>null);
    } catch {
      throw new TruBuyError('TruBuy request interrupted',{retryable:true,action:'retry_same_reference'});
    }
    if(!res.ok||!result){
      const retryable=result?.data?.retryable??([408,429,502,503,504].includes(res.status)||res.ok);
      throw new TruBuyError(result?.message||'TruBuy unavailable',{
        code:result?.code||'invalid_response',status:res.status,retryable,
        action:result?.data?.action||(retryable?'retry_same_reference':'check_request')
      });
    }
    if(result.mode!==mode||result.merchant_id!==merchantId||result.reference!==input.reference)
      throw new Error('Unexpected TruBuy response');
    if(result.payment_url){
      const url=new URL(result.payment_url);
      if(url.origin!==base.origin||url.username||url.password)throw new Error('Unexpected checkout destination');
    }
    return result;
  }
  return Object.freeze({
    testConnection:()=>request('connection'),
    capabilities:()=>request('capabilities'),
    async createPayment({reference,amount,currency,description,customer,billing,shipping}){
      check(reference);
      if(typeof amount!=='string'||!/^(0|[1-9]\d{0,8})(\.\d{1,2})?$/.test(amount)||Number(amount)<=0||
        !/^[A-Z]{3}$/.test(currency)||typeof description!=='string'||!description.trim()||Buffer.byteLength(description)>240||
        typeof customer?.name!=='string'||!customer.name.trim()||Buffer.byteLength(customer.name)>100||
        typeof customer.email!=='string'||!customer.email.trim())throw new TypeError('Invalid payment details');
      const data=await request('payments',{reference,amount,currency,description,customer,billing,shipping});
      if(data.currency!==currency||data.amount!==Number(amount).toFixed(2))throw new Error('Unexpected payment total');
      return data;
    },
    async cancelPayment(reference){check(reference);return request('payments/cancel',{reference})},
    async getPayment(reference){check(reference);return request('payments/status',{reference})},
    verifyWebhook(raw,headers){
      if(raw instanceof Uint8Array) raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(raw);
      const header=name=>headers.get?.(name)??Object.entries(headers).find(([k])=>k.toLowerCase()===name)?.[1]??'';
      const ts=header('x-timestamp'),sig=header('x-trubuy-signature');
      if(typeof ts!=='string'||typeof sig!=='string'||typeof raw!=='string'||Buffer.byteLength(raw)>20000||!/^\d{10}$/.test(ts)||Math.abs(Date.now()/1000-Number(ts))>300||
         !/^[a-f0-9]{64}$/.test(sig)||!timingSafeEqual(Buffer.from(sig,'hex'),Buffer.from(sign('webhook',ts,raw),'hex')))
        throw new Error('Invalid TruBuy notification');
      const event=JSON.parse(raw);
      check(event.reference);
      if(event.merchant_id!==merchantId||event.mode!==mode||!event.event_id)throw new Error('Wrong merchant or mode');
      return event;
    }
  });
}
