// Local synthetic Stripe responses only. No network or real account data.
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHmac} from 'node:crypto';

const dir=mkdtempSync(join(tmpdir(),'pass-tests-'));
Object.assign(process.env,{DATA_DIR:dir,ACCOUNT_MODE:'accounts',PUBLIC_URL:'https://example.invalid',
  STRIPE_SECRET_KEY:'mock',STRIPE_API_BASE:'https://example.invalid',
  STRIPE_WEBHOOK_SECRET:'fixture',VIBE_PASSES_ENABLED:'1'});
const db=await import('../server/db.js');
const {configurePasses,hasPass,passEvent}=await import('../server/passes.js');
const {verifyWebhook}=await import('../server/payments.js');
const routes={};
configurePasses({giftAudience:()=>['a','b'],route:(method,path,handler)=>routes[path]=handler,limit(){},fail(status){throw Error(String(status))}});
let request;
globalThis.fetch=async(url,{body})=>{
  request=Object.fromEntries(body);
  return Response.json(url.endsWith('/checkout/sessions')?
    {id:'cs_'+request.mode,url:'https://example.invalid/checkout'}:{cancel_at_period_end:true});
};
function event(type,object){
  const raw=JSON.stringify({type,data:{object}});
  const time=Math.floor(Date.now()/1000);
  const signature=createHmac('sha256','fixture').update(time+'.'+raw).digest('hex');
  passEvent(verifyWebhook(Buffer.from(raw),'t='+time+',v1='+signature));
}

try{
  await db.open(join(dir,'db.json'));
  db.insert('users',{id:'dev',displayName:'Studio',creator:{status:'active'},payouts:{ready:true,accountId:'acct_mock'}});
  const user={id:'player'},body={demo:false,channel:'dev'};
  await routes['/api/passes/buy']({user,body});
  assert.equal(request['subscription_data[transfer_data][destination]'],'acct_mock');
  assert.equal(request['subscription_data[transfer_data][amount_percent]'],'90');
  const id=request['metadata[passId]'];
  const end=Math.floor(Date.now()/1000)+86400;
  const invoice=until=>event('invoice.paid',{parent:{subscription_details:{subscription:'sub_1',metadata:{passId:id}}},
    amount_paid:499,lines:{data:[{amount:499,currency:'usd',period:{end:until}}]}});
  assert.equal(hasPass(user.id,'dev'),false);
  invoice(end);
  assert.equal(hasPass(user.id,'dev'),true);
  invoice(end+86400);
  invoice(end);
  assert.equal(db.get('passes',id).until,(end+86400)*1000);
  const cancel=routes['/api/passes/:id/cancel'];
  await assert.rejects(cancel({user:{id:'stranger'},params:{id}}),/404/);
  await cancel({user,params:{id}});
  assert.equal(request.cancel_at_period_end,'true');
  assert.equal(hasPass(user.id,'dev'),true);
  await routes['/api/passes/buy']({user,body:{...body,gift:true}});
  assert.equal(request['payment_intent_data[transfer_data][amount]'],'449');
  const gift=db.get('passes',request['metadata[passId]']);
  const session={id:'cs_payment',metadata:{passId:gift.id},currency:'usd',amount_subtotal:499};
  event('checkout.session.completed',session);
  assert.ok(!gift.code);
  session.payment_status='paid';
  event('checkout.session.completed',session);
  assert.ok(gift.code);
  routes['/api/passes/claim']({user:{id:'friend'},body:{code:gift.code}});
  event('checkout.session.completed',session);
  assert.equal(gift.code,null);
  assert.ok(hasPass('friend','dev'));
  event('charge.refunded',{metadata:session.metadata,refunded:true});
  assert.equal(hasPass('friend','dev'),false);
  for(const id of ['a','b'])db.insert('users',{id});
  await routes['/api/passes/buy']({user,body:{...body,gift:true,room:'room',quantity:2}});
  assert.equal(request['line_items[0][quantity]'],'2');
  assert.equal(request['payment_intent_data[transfer_data][amount]'],'898');
  session.metadata.passId=request['metadata[passId]'];
  event('checkout.session.completed',session);
  assert.ok(!hasPass('a','dev'));
  session.amount_subtotal=998;
  event('checkout.session.completed',session);
  event('checkout.session.completed',session);
  assert.ok(hasPass('a','dev') && hasPass('b','dev'));
  assert.equal(db.filter('passes',p=>p.batch===session.metadata.passId).length,1);
  event('charge.refunded',{metadata:session.metadata,refunded:true});
  assert.ok(!hasPass('a','dev') && !hasPass('b','dev'));
  console.log('PASS mocked Checkout, signed renewals, duplicate events, cancellation, gift and refund');
}finally{
  await db.close();
  rmSync(dir,{recursive:true,force:true});
}
