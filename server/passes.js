import { randomBytes } from 'node:crypto';
import * as db from './db.js';
import { stripe, stripeEnabled } from './payments.js';
import { ACCOUNT_MODE, IS_PROD, PUBLIC_URL, STRIPE_WEBHOOK_SECRET, STRIPE_TAX } from './config.js';

const demo = !IS_PROD && !stripeEnabled();
const enabled = process.env.VIBE_PASSES_ENABLED === '1' && stripeEnabled() &&
  !!STRIPE_WEBHOOK_SECRET && PUBLIC_URL.startsWith('https://') && ACCOUNT_MODE === 'accounts';
const price = 499;
const active = p => p.until > Date.now() && !p.refunded && p.demo === demo;
export const hasPass = (member, channel) => !!db.find('passes', p =>
  p.member === member && p.channel === channel && active(p));

function monthFromNow() {
  const end = new Date(), day = end.getUTCDate();
  end.setUTCMonth(end.getUTCMonth()+1,1);
  end.setUTCDate(Math.min(day,new Date(Date.UTC(end.getUTCFullYear(),end.getUTCMonth()+1,0)).getUTCDate()));
  return +end;
}

function issueGift(p) {
  if (!p.code && !p.member && !p.refunded)
    db.update(p,{code:randomBytes(16).toString('hex'),pending:false});
}

function checkout(p, account, email) {
  const form = {
    mode:p.gift?'payment':'subscription',
    success_url:PUBLIC_URL+'/profile?passes=paid',
    cancel_url:PUBLIC_URL+'/profile?passes=cancel',
    'metadata[passId]':p.id,
    'line_items[0][quantity]':1,
    'line_items[0][price_data][currency]':'usd',
    'line_items[0][price_data][unit_amount]':price,
    'line_items[0][price_data][product_data][name]':(p.gift?'Gift a Pass · ':'Vibe Pass · ')+p.name,
    'payment_method_types[0]':'card',
    ...(email?{customer_email:email}:{}),
    ...(STRIPE_TAX?{'automatic_tax[enabled]':'true','line_items[0][price_data][tax_behavior]':'exclusive'}:{}),
  };
  return stripe('POST','/v1/checkout/sessions',{...form,...(p.gift?{
    'payment_intent_data[metadata][passId]':p.id,
    'payment_intent_data[transfer_data][destination]':account,
    'payment_intent_data[transfer_data][amount]':449,
  }:{
    'line_items[0][price_data][recurring][interval]':'month',
    'subscription_data[metadata][passId]':p.id,
    'subscription_data[transfer_data][destination]':account,
    'subscription_data[transfer_data][amount_percent]':90,
  })});
}

// Grant only from verified payment events. Repeated deliveries never extend a term.
export function passEvent({type,data,account}) {
  // Only the platform creates pass subscriptions and charges.
  if(account || !data?.object)return;
  const o=data.object;
  if(type==='invoice.paid'){
    const details=o.parent?.subscription_details || o.subscription_details;
    const p=db.get('passes',details?.metadata?.passId);
    const sub=details?.subscription || o.subscription;
    const line=o.lines?.data?.find(l=>l.amount===price && l.currency==='usd' && l.period?.end);
    if(!p || p.demo || p.gift || !sub || !line || !(o.amount_paid>=price) || (p.sub && p.sub!==sub))return;
    db.update(p,{pending:false,sub,until:Math.max(p.until||0,line.period.end*1000)});
    return;
  }
  const p=db.get('passes',o.metadata?.passId);
  if(!p || p.demo)return;
  if(type==='charge.refunded' && o.refunded && p.gift)db.update(p,{refunded:true,code:null});
  if(type.startsWith('customer.subscription.') && !p.gift && (!p.sub || p.sub===o.id) && !p.ended){
    if(type==='customer.subscription.deleted')db.update(p,{ended:true,stopping:true,pending:false,sub:o.id});
    else if(o.cancel_at_period_end)db.update(p,{stopping:true});
  }
  if(p.session!==o.id)return;
  if(type==='checkout.session.expired')db.update(p,{pending:false});
  if(['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(type) && o.payment_status==='paid' && p.gift &&
    o.amount_subtotal===price && o.currency==='usd')issueGift(p);
}

export function configurePasses({route,fail,limit,samples,publicStreams}) {
  const check=(user,channel)=>db.find('passes',p=>p.member===user && p.channel===channel &&
    p.demo===demo && (active(p)||p.pending||(p.sub&&!p.ended)));
  function offer(id,session){
    const creator=db.get('users',id);
    const sample=demo && publicStreams(session).previews && samples.find(s=>s.id===id);
    if(sample)return {name:sample.creator};
    if(!creator || creator.guest || creator.creator?.status==='suspended')return;
    if(demo || (enabled && creator.creator?.status==='active' && creator.payouts?.ready && creator.payouts.accountId))
      return {name:creator.displayName,account:creator.payouts?.accountId};
  }
  route('GET','/api/passes/channel/:id',({params,user,session})=>({
    available:!!offer(params.id,session) && user?.id!==params.id,
    member:!!user && hasPass(user.id,params.id),demo
  }),{public:true});
  route('GET','/api/passes',({user})=>({
    supporters:db.filter('passes',p=>p.channel===user.id && active(p)).length,
    passes:db.filter('passes',p=>p.demo===demo && (p.buyer===user.id || p.member===user.id) &&
      (p.pending || p.until || p.code || p.refunded)).reverse().map(p=>({
        id:p.id,name:p.name,until:p.until,active:active(p),sent:p.gift && p.buyer===user.id,
        code:p.buyer===user.id?p.code:null,gift:p.gift,refunded:p.refunded,pending:p.pending,
        recurring:!!p.sub && !p.stopping, demo:p.demo
      }))
  }));
  route('POST','/api/passes/buy',async ({user,body,session})=>{
    limit('pass:'+user.id,12,60000);
    const channel=body.channel, gift=body.gift===true;
    const target=offer(channel,session);
    if(user.guest || channel===user.id || !target || body.demo!==demo)fail(403,'This channel is unavailable for passes.');
    const prev=!gift && check(user.id,channel);
    if(prev?.pending && prev.url)return {url:prev.url};
    if(prev)fail(409,'You already have a membership or checkout for this channel.');
    const p=db.insert('passes',{id:db.id('pass'),buyer:user.id,member:gift?null:user.id,
      channel,name:target.name,gift,demo,pending:true,createdAt:db.now()});
    if(demo){
      if(gift)issueGift(p);
      else db.update(p,{until:monthFromNow(),pending:false});
      return {code:p.code};
    }
    try{
      const cs=await checkout(p,target.account,user.email);
      db.update(p,{session:cs.id,url:cs.url});
      await db.flushNow();
      return {url:cs.url};
    }catch(e){
      if(!p.session)db.update(p,{pending:false});
      throw e;
    }
  });
  route('POST','/api/passes/claim',({user,body})=>{
    limit('claim:'+user.id,12,60000);
    const code=String(body.code||'').trim();
    const p=code && db.find('passes',x=>x.code===code && x.demo===demo && !x.refunded);
    if(!p || user.guest || [p.channel,p.buyer].includes(user.id))fail(400,'Use an unused gift code from another player for a channel you don’t own.');
    if(check(user.id,p.channel))fail(409,'You already have a pass for this channel.');
    db.update(p,{member:user.id,code:null,until:monthFromNow()});
    return {name:p.name};
  });
  route('POST','/api/passes/:id/cancel',async ({user,params})=>{
    const p=db.get('passes',params.id);
    if(!p?.sub || p.demo || p.buyer!==user.id || p.stopping)fail(404,'No renewing pass found.');
    const sub=await stripe('POST','/v1/subscriptions/'+encodeURIComponent(p.sub),{cancel_at_period_end:'true'});
    if(!sub.cancel_at_period_end)fail(409,'Please retry cancellation.');
    db.update(p,{stopping:true});
    return {ok:true};
  });
}
