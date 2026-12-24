import {api} from './api.js';
import {state} from './state.js';
import {modal,icons,esc,toast} from './ui.js';
import {openAuth} from './views/auth.js';

export const badge = '<span class="passBadge" title="Vibe Pass member">'+icons.bolt+' PASS</span>';
const error=e=>toast(esc(e.message),{kind:'error'});

function wireCopy(box){
  box.querySelectorAll('[data-copy-pass]').forEach(button=>button.onclick=async()=>{
    try{await navigator.clipboard.writeText(button.previousElementSibling.textContent);button.textContent='Copied'}
    catch{toast('Select the code to copy it manually.')}
  });
}
const giftCode=code=>`<div class="passCode"><code>${esc(code)}</code><button class="btn btn-sm" data-copy-pass>Copy code</button></div>`;

function sendPasses({channel,name,room,demo},message,recipient){
  const direct=!!message;
  modal(`<form class="confirm passConfirm">
    <div class="passTicket">${badge}<h3>${direct?'Gift to '+esc(recipient):'Vibe Drop'}</h3>
      <strong>${esc(name)}</strong><p data-total></p></div>
    ${direct?'':`<label>Random viewers <input aria-label="Number of passes" type="number" min="1" max="50" value="5" required></label>
      <p>We’ll choose distinct signed-in viewers watching now. You, the creator and current members are excluded.</p>`}
    <p>Each pass lasts one month and never renews. If a recipient joins before payment clears, you’ll get a spare code in Profile.</p>
    <p>${demo?'Preview only · No charge':'Applicable taxes may be added at checkout.'}</p>
    <p role="alert"></p>
    <div class="co-actions"><button class="btn" type="button">Back</button>
    <button class="btn passJoin" type="submit">${demo?'Send demo gift':'Continue to Stripe'}</button></div>
  </form>`,{onMount(el,close){
    const form=el.querySelector('form'),qty=form.querySelector('input'),submit=form.querySelector('[type=submit]');
    form.querySelector('[type=button]').onclick=close;
    const count=()=>direct?1:qty.valueAsNumber;
    function total(){
      form.querySelector('[data-total]').textContent=form.checkValidity()?count()+' × $4.99 = $'+(count()*499/100).toFixed(2)+' USD once':'Choose 1–50 passes';
      form.querySelector('[role=alert]').textContent='';
    }
    form.oninput=total;
    total();
    form.onsubmit=async e=>{
      e.preventDefault();
      if(submit.disabled)return;
      submit.disabled=true;
      const quantity=count();
      try{
        const result=await api.passes.buy({channel,gift:true,demo,room,message,quantity});
        if(result.url){location.assign(result.url);return}
        close();
        toast(direct?'Pass sent to '+esc(recipient):'Vibe Drop delivered to '+quantity+' viewers');
      }catch(err){form.querySelector('[role=alert]').textContent=err.message;submit.disabled=false}
    };
  }});
}

export async function passActions(box,channel,name,room){
  try{
    const {available,member,demo}=await api.passes.channel(channel);
    if(!available && !member)return;
    box.innerHTML=(member?`<a href="/profile?passes" data-link>${badge} Active</a>`:
      `<button class="btn btn-sm passJoin">${icons.bolt} Vibe Pass</button>`)+
      (available?'<button class="btn btn-sm" data-gift>Gift a Pass</button>':'');
    if(room && available){
      box.insertAdjacentHTML('beforeend','<button class="btn btn-sm" data-drop>Vibe Drop</button>');
      const chat=box.closest('.watching').querySelector('.chatLog');
      chat.classList.add('canGift');
      chat.onclick=e=>{
        const button=e.target.closest('[data-chat-gift]');
        if(!button)return;
        if(!state.user)return openAuth({reason:'Sign in to gift a Vibe Pass'});
        sendPasses({channel,name,room,demo},button.dataset.chatGift,button.dataset.name);
      };
    }
    for(const button of box.querySelectorAll('button'))button.onclick=()=>{
      if(!state.user)return openAuth({reason:'Sign in to support '+name,onDone:()=>passActions(box,channel,name,room)});
      if(button.hasAttribute('data-drop'))return sendPasses({channel,name,room,demo});
      const gift=button.hasAttribute('data-gift');
      modal(`<div class="confirm passConfirm">
        <div class="passTicket">${badge}<h3>${gift?'Gift a Pass':'Vibe Pass'}</h3>
        <strong>${esc(name)}</strong><p>$4.99 ${gift?'once':'per month'} · USD</p></div>
        <p>${gift?'Give someone a month of membership and a channel badge. Share a private, single-use code. Their month starts at redemption and never renews.':'Support this creator and get a Vibe Pass badge beside your name in their chat.'}</p>
        ${demo?'<p><b>Preview only</b> · No charge or renewal. Demo passes last one month.</p>':
          '<p>Applicable taxes may be added at checkout. '+(gift?'Find your code in Profile after payment.':'Renews monthly until canceled. Stop renewal in Profile and keep your badge through the paid month.')+'</p>'}
        <div class="co-actions"><button class="btn" data-close>Back</button>
        <button class="btn passJoin" data-confirm>${demo?(gift?'Create demo gift':'Try demo pass'):'Continue to Stripe'}</button></div>
      </div>`,{onMount(el,close){
        el.querySelector('[data-close]').onclick=close;
        el.querySelector('[data-confirm]').onclick=async e=>{
          const confirm=e.currentTarget;
          confirm.disabled=true;
          try{
            const result=await api.passes.buy({channel,gift,demo});
            if(result.url){location.assign(result.url);return}
            close();
            if(gift)modal(`<div class="confirm"><h3>Your demo gift is ready</h3>
              <p>Share privately. Another account can redeem it in Profile → Vibe Passes on this server.</p>
              ${giftCode(result.code)}<button class="btn" data-done>Done</button></div>`,
              {onMount(m,done){wireCopy(m);m.querySelector('button[data-done]').onclick=done}});
            else{toast('Demo Vibe Pass activated');passActions(box,channel,name,room)}
          }catch(err){error(err);confirm.disabled=false}
        };
      }});
    };
  }catch(e){error(e)}
}

export async function passProfile(box,query){
  try{
    const {passes,supporters}=await api.passes.list();
    const status=p=>p.refunded?'Refunded':p.pending?'Awaiting checkout confirmation':p.sent?
      (p.code?'Ready to share':p.direct?'Delivered':'Redeemed'):(p.recurring?(p.active?'Renews':'Check payment'):
      p.active?'Ends':'Expired')+' · '+new Date(p.until).toLocaleDateString();
    box.innerHTML=`<summary>${icons.bolt} Vibe Passes · ${passes.filter(p=>p.active&&!p.sent).length} active
      ${supporters?' · '+supporters+' supporting your channel':''}</summary>
      ${query?.get('passes')==='paid'?'<p>Passes appear after payment confirmation. Refresh if still pending.</p>':''}
      <form><input required aria-label="Gift code" placeholder="Enter a gift code" maxlength="64"><button class="btn btn-sm passJoin">Redeem</button></form>
      ${passes.map(p=>`<article><div><b>${esc(p.name)}</b> · ${p.demo?'Demo · ':''}${p.sent?'Gift sent':p.gift?'Gift received':'Vibe Pass'}
      <div class="muted">${status(p)}</div></div>${p.code?giftCode(p.code):''}
      ${p.recurring?`<button class="btn btn-sm" data-stop="${esc(p.id)}">Stop renewal</button>`:''}</article>`).join('')}`;
    if(query?.has('passes'))box.open=true;
    wireCopy(box);
    box.querySelector('form').onsubmit=async e=>{
      e.preventDefault();
      try{const result=await api.passes.claim(box.querySelector('input').value);toast('Activated for '+esc(result.name));passProfile(box)}
      catch(err){error(err)}
    };
    for(const btn of box.querySelectorAll('[data-stop]'))btn.onclick=async()=>{
      if(!confirm('Stop renewal at the end of this billing period?'))return;
      try{await api.passes.cancel(btn.dataset.stop);passProfile(box)}
      catch(err){error(err)}
    };
  }catch(e){error(e)}
}
