export type Mode = 'test' | 'live';
export interface Config {site:string;merchantId:string;apiKey:string;mode?:Mode;timeout?:number;localFixture?:boolean}
export interface Address {address1?:string;address2?:string;city?:string;state?:string;country?:string;zip?:string}
export interface PaymentInput {
  reference:string;amount:string;currency:string;description:string;
  customer:{name:string;email:string;phone?:string;billing?:Address;shipping?:Address};
  billing?:Address;shipping?:Address|string;
}
interface Merchant {merchant_id:string;mode:Mode}
export interface Capabilities extends Merchant {
  api_version:string;currencies:string[];default_currency:string|null;currency_decimals:Record<string,number>;
  payment_methods:string[];max_decimals:number;payment_page_ready:boolean;billing_address:string;
  shipping_address:string;webhook_enabled:boolean;webhook_retries:number;payment_link_expiry_minutes:number;
  supports_cancellation:boolean;supports_partial_payment:boolean;
}
export interface PaymentState extends Merchant {
  reference:string;amount:string;currency:string;order_id:string;net_paid:string;revision:number;
  status:'pending'|'paid'|'failed'|'authorized'|'partial'|'cancelled'|'expired'|'refunded'|'partially_refunded';
}
export interface Payment extends PaymentState {
  payment_url?:string;expires_at:string|null;can_cancel:boolean;can_retry:boolean;
}
export type Webhook = {event_id:string} & (PaymentState | (Merchant & {
  event_type:'webhook.test';test:true;status:'test';reference:string;amount:string;currency:string;
}));
export class TruBuyError extends Error {
  constructor(message:string,options?:{code?:string;status?:number;retryable?:boolean;action?:string});
  code:string;status:number;retryable:boolean;action:string;
}
export interface Client {
  testConnection():Promise<Capabilities & {authenticated:boolean;ready:boolean}>;
  capabilities():Promise<Capabilities>;
  createPayment(input:PaymentInput):Promise<Payment>;
  getPayment(reference:string):Promise<Payment>;
  cancelPayment(reference:string):Promise<Payment>;
  verifyWebhook(raw:string|Uint8Array,headers:{get(name:string):string|null}|Record<string,string|string[]|undefined>):Webhook;
}
export function createTruBuy(config:Config):Client;
