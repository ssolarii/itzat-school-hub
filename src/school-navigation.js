import {escape as esc,icon} from './views.js';
import {APP_SHORT_NAME,APP_VERSION} from './product-info.js';

export function schoolNavigation({nav,route,home,staff,signedIn,teacher,paused,collapsed}){
  const link=([target,symbol,label])=>{
    const disabled=target==='chat'&&paused;
    const current=target===route?' class="active" aria-current="page"':'';
    return `<button type="button" data-route="${target}" title="${disabled?'Chat is paused':esc(label)}" aria-label="${esc(label)}"${current}${disabled?' disabled':''}>${icon(symbol)}<span>${esc(label)}</span></button>`;
  };
  const admin=['admin','sliders-horizontal','Admin'];
  const utility=[['settings','settings','Settings'],['login','lock-keyhole',signedIn?'Your account':teacher?'Staff sign in':'Sign in']];
  const signout=signedIn?`<button data-signout aria-label="Sign out" title="Sign out">${icon('log-out')}<span>Sign out</span></button>`:'';
  const zone='<span class="subtle">America/Belize</span>';
  const extra=nav.filter(([target])=>target==='chat');
  const more=[...extra,...(staff?[admin]:[]),...utility];
  const sidebar=`<aside class="sidebar"><a class="brand" href="${esc(home)}" aria-label="Itz’at Schedule Assistant" title="Itz’at Schedule Assistant"><b>Itz’at</b><span>${APP_SHORT_NAME}</span><small>${APP_VERSION}</small></a><button type="button" class="rail-toggle" data-rail-toggle aria-label="${collapsed?'Expand navigation':'Collapse navigation'}" title="${collapsed?'Expand navigation':'Collapse navigation'}" aria-expanded="${!collapsed}">${icon(collapsed?'arrow-right':'arrow-left')}</button><nav class="side-nav" aria-label="Main navigation">${[...nav,...(staff?[admin]:[])].map(link).join('')}</nav><div class="sidebar-bottom">${utility.map(link).join('')}${signout}${zone}</div></aside>`;
  const mobile=`<nav class="mobile-nav" aria-label="Mobile navigation">${nav.filter(([target])=>target!=='chat').map(([target,symbol,label])=>link([target,symbol,target==='calendar'?'Calendar':label])).join('')}<button type="button" data-open-more aria-label="More" title="More" aria-haspopup="dialog" aria-controls="school-more"${more.some(([target])=>target===route)?' class="active"':''}>${icon('ellipsis')}<span>More</span></button></nav><dialog id="school-more" aria-labelledby="school-more-title"><div class="dialog-head"><h2 id="school-more-title">More</h2><button type="button" data-close-more aria-label="Close menu">${icon('x')}</button></div><nav aria-label="More navigation">${more.map(link).join('')}${signout}</nav>${zone}</dialog>`;
  return {sidebar,mobile};
}
