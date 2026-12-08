import {studentUpdateComposer} from './community-views.js';
import { schoolDateTime } from './school-date.js';
import {appInstallView,bindAppInstall,isAppleMobile} from './app-install.js';
import './app-install.css';
import {classRemindersView,bindClassReminders} from './class-reminders.js';
import {createAdvertising} from './advertising.js';
import './advertising.css';
import {saveThemePreference} from './theme-preference.js';
import {teacherAvailabilityPanel,teachingLinksFromForm} from './teacher-availability.js';
import {teacherAssignmentEditor,teacherAssignmentProposal,digitizedTeacherSchedulePreview} from './teacher-timetable.js';
import {createChatToasts} from './chat-toasts.js';
import './chat-toasts.css';
import {sendOnEnter} from './chat-input.js';
import {bindComposer,setComposerCaret} from './emoji-composer.js';
import {positionEmojiPopover} from './emoji-popover.js';
import './emoji-ui.css';
import {captureChatScroll,restoreChatScroll} from './chat-scroll.js';
import './fonts.css';
import './app.css';
import './layout-v57.css';
import './community.css';
import './chat-shell.css';
import './profile-modal.css';
import './school-space.css';
import './schedule-theme.css';
import './tutorial.css';
import './school-navigation.css';
import {schoolNavigation} from './school-navigation.js';
import {createTutorials} from './tutorial.js';
import {createCommunityController} from './community-controller.js';
import {APP_NAME,APP_SHORT_NAME,APP_VERSION} from './product-info.js';
import {paintIcons} from './icons.js';
import seed from '../school-data.json';
import schoolConfig from '../school-config.json';
import {createRepository} from './repository.js';
import {createBackend} from './backend.js';
import {dateKey,addDays,getDayStatus} from './schedule.js';
import {escape as esc,icon,empty,studentView,calendarView,calendarMonth,parentView,teacherView,notices,timerValue} from './views.js';
import {renderAdmin,handleAdminSubmit} from './admin.js';
import {renderChanges,renderReviewPayload} from './review.js';
import {parseAudienceCookie,audienceCookie,clearAudienceCookie} from './preferences.js';
import {loginView,renderTeacherRequests} from './staff-views.js';
import {welcomeView,settingsView,communityAccountView,parseProfileCookie,profileCookie,normalizeProfile,DEFAULT_INTERESTS} from './welcome.js';
const baseURL=new URL(import.meta.env.BASE_URL,document.baseURI);
const chatPage=location.pathname.endsWith('/chat.html');
const defaultChatPaused=schoolConfig.chatPaused===true;
let chatPaused=defaultChatPaused;
const landingPage=!chatPage&&!location.pathname.endsWith('/schedule.html');
const authCallback=/[?&#](?:code|access_token|refresh_token|type)=/.test(location.search+location.hash);
let authBooted=false;
function skipNextStartup(url) {
  try{sessionStorage.setItem('isa-internal-navigation',JSON.stringify({path:url.pathname,at:Date.now()}));}catch{}
}
const cookieOptions={secure:location.protocol==='https:',basePath:baseURL.pathname};

const root=document.getElementById('app');
window.schoolStartup?.progress(50);
const chatToasts=createChatToasts();
root.addEventListener('keydown',sendOnEnter);
const appInstall = bindAppInstall(root);
const visitToasts = createChatToasts({label:'Schedule Assistant setup',regionClass:'visit-toast-region',max:2});
bindComposer(root,target=>community.input(target));
let chatPickersBound=false;
function setupChatPickers(){if(chatPickersBound||!root.querySelector('emoji-picker,.chat-icon-picker'))return;chatPickersBound=true;import('./chat-pickers.js').then(({bindChatPickers})=>bindChatPickers(root,target=>community.input(target),(id,emoji)=>community.react(id,emoji).catch(error=>notice(error.message,true)),()=>community.model)).catch(()=>{chatPickersBound=false;});}
const safeStorage={getItem:k=>{try{return localStorage.getItem(k)}catch{return null}},setItem:(k,v)=>{try{localStorage.setItem(k,v);return true}catch{return false}}};
let backend=null,configurationError='';
try {backend=createBackend({url:import.meta.env.VITE_SUPABASE_URL||schoolConfig.url,key:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||schoolConfig.publishableKey});}catch(e){configurationError=e.message;}
const repo=createRepository({seed,backend,storage:safeStorage});
let state=repo.getState(), membership=null,session=null,route=chatPage?'chat':location.hash.slice(1)||safeStorage.getItem('school-route')||'home';
let audience=parseAudienceCookie(document.cookie),group=safeStorage.getItem('school-group')||'3CS',view='today',adminTab='schedule',adminDay=1,calendarDate=null,calendarPickerMonth=null,pending=null,reviewRevision=null,busy=false,feedback='',drafts=[],members=[],permissionAccount=null,teacherTimetableUpload=null,teacherTimetableQueue=[],updateWorker=null;
const remindersURL = import.meta.env.VITE_REMINDERS_URL;
const refreshClassReminders = bindClassReminders({root, url: remindersURL, storage: safeStorage, preferences: () => ({audience, group: audience === 'teacher' ? 'school' : group})});
let teacherProfiles=[],teacherCheckouts=[],teacherAvailabilityReady=false,teacherAvailabilityError='',publicTeacherCheckouts=[],availabilityError='',availabilityBusy=false;
let staffMode=safeStorage.getItem('school-account-mode')||'login',staffEmail='',teacherRequests=[],staffGeneration=0;
let profile=parseProfileCookie(document.cookie),welcomeStep=audience?'personalize':'role',welcomeRole=audience,welcomeName=profile?.name||'',welcomeInterests=profile?.interests||[...DEFAULT_INTERESTS],requestIntent=safeStorage.getItem('school-request-intent')||'';
let updateTimer=null,applyingUpdate=false;
let developerUpdates=[], developerUpdatesRequest=null;
let showRooms=safeStorage.getItem('school-show-rooms')==='true';
const onboarding=()=>!audience||!profile?.completed||profile.role!==audience;
function saveProfile(value){profile=normalizeProfile(value);if(!profile)throw Error('Choose a valid school view.');audience=profile.role;document.cookie=profileCookie(profile,cookieOptions);if(cookieOptions.basePath!=='/')document.cookie=clearAudienceCookie({...cookieOptions,basePath:'/'});document.cookie=audienceCookie(audience,cookieOptions);}
function renderWelcome(){root.innerHTML=welcomeView({step:!onboarding()?'returning':welcomeStep,role:welcomeRole,name:welcomeName,group,groups:activeGroups(),interests:welcomeInterests,intent:requestIntent,online:!!backend&&navigator.onLine,session,feedback,domainMoved:new URLSearchParams(location.search).get('moved')==='1'});paint();}
function welcomeTransition(step){const update=()=>{welcomeStep=step;feedback='';render();document.getElementById('welcome-title')?.focus({preventScroll:true});};if(document.startViewTransition&&!window.matchMedia('(prefers-reduced-motion: reduce)').matches)document.startViewTransition(update);else update();}
function finishWelcome(target){saveProfile({role:welcomeRole,name:welcomeName,interests:welcomeInterests,completed:true});if(target==='signup')staffMode='signup';else staffMode='login';safeStorage.setItem('school-account-mode',staffMode);goto(target==='signup'||target==='login'?'login':'schedule');}
function clearStaff(){chatPaused=defaultChatPaused;community.reset();staffGeneration++;membership=null;drafts=[];members=[];permissionAccount=null;teacherTimetableUpload=null;teacherTimetableQueue=[];teacherRequests=[];teacherProfiles=[];teacherCheckouts=[];teacherAvailabilityReady=false;teacherAvailabilityError='';pending=null;}
const leadership=()=>membership?.active&&['developer','principal'].includes(membership.role);
const ownRequest=()=>teacherRequests.find(r=>r.user_id===session?.user.id);
const today=()=>dateKey();
const doc=()=>state.document;
const displayDoc=()=>({...doc(),teacherCheckouts:publicTeacherCheckouts});
const availabilityPanel=(isLeadership=false)=>teacherAvailabilityPanel({profiles:teacherProfiles,checkouts:teacherCheckouts,teacher:session?.user.id,today:today(),ready:teacherAvailabilityReady,error:teacherAvailabilityError,leadership:isLeadership,doc:doc()});
async function refreshAvailability(){
 if(!backend||chatPage||landingPage||availabilityBusy)return;
 availabilityBusy=true;
 try{publicTeacherCheckouts=await backend.getTeacherUnavailability(addDays(today(),-31),addDays(today(),366));availabilityError='';}
 catch(error){availabilityError='Live teacher availability is unavailable. Refresh to try again.';}
 finally{availabilityBusy=false;}
}
async function refreshTeacherAvailability(){
 const generation=staffGeneration,userId=session?.user.id;
 if(!backend||!userId||!membership?.active||!['teacher','developer','principal'].includes(membership.role)||chatPage)return;
 try{const [profiles,checkouts]=await Promise.all([backend.getTeacherProfiles(),backend.listTeacherCheckouts(today())]);if(generation!==staffGeneration||session?.user.id!==userId)return;teacherProfiles=profiles;teacherCheckouts=checkouts;teacherAvailabilityReady=true;teacherAvailabilityError='';}
 catch(error){if(generation!==staffGeneration)return;teacherAvailabilityReady=false;teacherAvailabilityError=error.message;}
}
const activeGroups=()=>Object.keys(doc().groups).filter(g=>!doc().archivedGroups?.includes(g)).sort((a,b)=>a.localeCompare(b,undefined,{numeric:true}));
const isCommunityRoute=target=>target==='chat'||target==='qa'||target==='profile'&&!chatPaused;
const community=createCommunityController({enabled:schoolConfig.communityEnabled===true,chatPaused:()=>chatPaused,client:backend?.client,storage:safeStorage,getContext:()=>({session,membership,audience,group,groups:activeGroups(),name:profile?.name,online:!!backend&&navigator.onLine}),onChange:()=>{if(isCommunityRoute(route)&&!landingPage&&(!onboarding()||chatPage))render();},onNavigate:(target,updateReturn)=>{if(target==='login')safeStorage.setItem('school-updates-auth-return',updateReturn||'');goto(target);},onAlert:(message,options)=>chatToasts.show(message,options),onClearAlerts:()=>chatToasts.clear()});
const advertising=createAdvertising({root,config:schoolConfig.ads||{},getRoute:()=>route});
let railCollapsed=(safeStorage.getItem('school-rail-collapsed')??String(matchMedia('(max-width:1023px)').matches))==='true';
const mobileQuery=window.matchMedia('(max-width: 760px)');
const tutorials=createTutorials({storage:safeStorage,root:()=>root,getContext:()=>({audience,onboarding:onboarding()})});
const paint=()=>{queueMicrotask(showVisitPrompts);appInstall.sync();void refreshClassReminders();window.schoolStartup?.finish();scheduleWebsiteUpdate();advertising.mount();if(mobileQuery.matches)root.querySelectorAll('details.earlier-lessons').forEach(d=>d.removeAttribute('open'));paintIcons();setupChatPickers();positionEmojiPopover(root,community.model,()=>{const message=community.model.emojiPicker==='message',offset=community.model.composerCaret;community.action({dataset:{communityAction:'cancel-emoji-picker'}}).then(()=>{const editor=root.querySelector('[data-emoji-composer]');if(message&&editor){editor.focus();setComposerCaret(editor,offset);}});});const modal=root.querySelector('.profile-management-dialog');if(modal&&!modal.matches(':modal')){modal.removeAttribute('open');modal.showModal();modal.addEventListener('cancel',e=>{e.preventDefault();if(community.model.profileModalOpen||community.model.spaceOnboardingOpen||community.model.chatSpace==='campus'&&(!community.model.spaceState?.profile?.space_onboarded||!community.model.spaceState?.profile?.cosmetic_roles?.length))community.closeModal();},{once:true});}if(!root.querySelector('.profile-management-dialog')&&(!landingPage&&(authBooted||!backend)))tutorials.check(chatPaused&&route==='profile'||isCommunityRoute(route)&&schoolConfig.communityEnabled!==true?'unavailable':route);};
mobileQuery.addEventListener('change',()=>root.querySelectorAll('details.earlier-lessons').forEach(d=>d.open=!mobileQuery.matches));
const canPublishNotices=()=>membership?.active&&(['developer','principal'].includes(membership.role)||membership.capabilities?.includes('notices.publish'));
const classPalette=()=>{const palettes=[['#512393','#ebe3fc','#d5baff','#362747'],['#632985','#f0e3f6','#e0bef2','#3b2845'],['#3d337f','#e9e6fa','#cfc7ff','#302b48'],['#6c2b69','#f2e3ef','#ecc0e7','#422a40']];return palettes[[...group].reduce((sum,c)=>sum+c.charCodeAt(0),0)%palettes.length]};
const isTeacherView=()=>audience==='teacher'||membership?.active&&membership.role==='teacher';
const chatAllowed=()=>!['parent','teacher'].includes(audience)&&!['teacher','principal'].includes(membership?.role);
function animateWorkspace() {
 window.scrollTo({top:0,behavior:'instant'});
 if(window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 root.querySelector('.workspace .content')?.animate([{opacity:.78,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{duration:160,easing:'ease-out'});
}
const goto=(target)=>{if(target==='chat'&&!chatAllowed())target='schedule';if(target==='chat'&&!chatPage){const url=new URL('chat.html?from=schedule#chat',baseURL);skipNextStartup(url);location.assign(url.href);return;}if(landingPage||chatPage&&target!=='chat'){const url=new URL('schedule.html#'+target,baseURL);skipNextStartup(url);location.assign(url.href);return;}const changed=target!==route;route=target;location.hash=target;safeStorage.setItem('school-route',target);render();if(changed)animateWorkspace();if(isCommunityRoute(target))community.enter(target);if(target==='updates')void refreshDeveloperUpdates();};
const mobileDevice = navigator.userAgentData?.mobile || /Android|iPhone|iPod/.test(navigator.userAgent) || isAppleMobile();
let installOffered = false;
try { installOffered = sessionStorage.getItem('isa.install-invite.v1') === 'shown'; } catch {}
let notificationsOffered = Boolean(safeStorage.getItem('isa.notification-invite.v1'));
function showVisitPrompts() {
  if (chatPage || document.querySelector('dialog:modal')) return;
  if (mobileDevice && !appInstall.isInstalled() && !installOffered) {
    installOffered = true;
    try { sessionStorage.setItem('isa.install-invite.v1','shown'); } catch {}
    visitToasts.show('Schedule Assistant is available as an app.', {
      actionLabel:'Add to Home Screen', onAction:appInstall.install, timeout:10000
    });
  }
  if (!remindersURL || notificationsOffered || landingPage || onboarding()
    || isAppleMobile() && !appInstall.isInstalled() || !('PushManager' in window)
    || globalThis.Notification?.permission === 'denied') return;
  notificationsOffered = true;
  safeStorage.setItem('isa.notification-invite.v1','shown');
  let enrolled = false;
  try { enrolled = Boolean(JSON.parse(safeStorage.getItem('isa.class-reminders.v1'))?.group); } catch {}
  if (enrolled) return;
  visitToasts.show('Get notifications for classes and school updates.', {
    actionLabel:'Set up notifications', timeout:0,
    onAction:() => {
      goto('settings');
      root.querySelector('[data-class-reminders]')?.scrollIntoView({block:'start'});
    }
  });
}
document.addEventListener('click', () => queueMicrotask(showVisitPrompts));
document.addEventListener('keyup', event => {if(event.key==='Escape')queueMicrotask(showVisitPrompts);});
function openUpdatePoll(id){
 feedback='';goto('qa');
 return community.action({dataset:{communityAction:'open-update-poll',id}});
}
function returnToUpdate(){
 const target=safeStorage.getItem('school-updates-auth-return');
 if(!target||!session||landingPage||chatPage||route!=='login'||audience==='teacher'&&!membership?.active)return false;
 safeStorage.setItem('school-updates-auth-return','');
 if(target==='updates')goto(target);
 else if(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(target))void openUpdatePoll(target);
 else return false;
 return true;
}
function notice(message,isError=false){const profileDialog=root.querySelector('.profile-management-dialog');if(profileDialog){let feedback=profileDialog.querySelector('.profile-modal-feedback');if(!feedback){feedback=document.createElement('p');feedback.className='profile-modal-feedback';feedback.setAttribute('role','alert');profileDialog.querySelector('form').before(feedback);}feedback.textContent=message;return;}if(route==='chat'){chatToasts.show(message,{tone:isError?'error':'info'});return;}feedback=`<div class="${isError?'error':'notice'}" role="${isError?'alert':'status'}">${icon(isError?'circle-alert':'check-circle-2')}<span>${esc(message)}</span></div>`;render();}
function login(){if(audience!=='teacher'&&!membership?.active)return communityAccountView({mode:staffMode,name:profile?.name,email:staffEmail,session,role:audience,ready:!!backend&&navigator.onLine});const request=ownRequest();const mode=session&&!membership?.active?(staffMode==='request'?'request':request?'pending':'request'):staffMode;return loginView({backendReady:!!backend,mode,email:staffEmail,membership,session,document:doc(),request,requestIntent,preferredName:profile?.name});}
async function lookupPermissionAccount(identifier){if(!membership?.active||membership.role!=='developer')throw Error('Developer access required.');const token=staffGeneration;const account=await backend.lookupAccount(identifier);if(token!==staffGeneration||membership?.role!=='developer')throw Error('Your account changed. Open Permissions again.');return account;}
function admin(){if(!session)return login();if(!membership?.active)return login();let content=renderAdmin({document:doc(),membership,tab:adminTab,group,day:adminDay,today:today(),permissionAccount});if(adminTab==='notices')content+=`<section class="section"><h3>Notice review queue</h3>${drafts.length?drafts.map(d=>`<article class="notice-item"><div class="notice-icon">${icon('file-clock')}</div><div><div class="meta">${esc(d.notice.audience)} · ${esc(d.status)}</div><h3>${esc(d.notice.title)}</h3><p>${esc(d.notice.body)}</p>${d.status==='pending'&&canPublishNotices()?`<button class="button primary" data-approve="${esc(d.id)}">Review for publication</button>`:''}</div></article>`).join(''):empty('No notices awaiting review','Teacher drafts will appear here after they are submitted.','file-check') }</section>`;if(adminTab==='permissions')content+=`<section class="section"><h3>Active staff access</h3>${members.length?`<div class="permission-list">${members.map(m=>`<article><div><strong>${esc(m.role)}</strong><p>${esc(m.user_id)}</p><p>${esc(m.groups.join(', '))} · ${esc(m.capabilities.join(', '))}</p></div><div><span class="badge">${m.active?'Active':'Revoked'}</span>${membership.role==='developer'&&m.user_id!==session.user.id?`<button class="button secondary" data-member-edit="${esc(m.user_id)}">Edit access</button>${m.active?`<button class="button secondary" data-member-revoke="${esc(m.user_id)}">Revoke access</button>`:''}`:''}</div></article>`).join('')}</div>`:empty('No accounts listed','Only your permitted staff accounts are shown.','shield-check')}</section>`;if(leadership()&&adminTab==='teachers'){content+=availabilityPanel(true)+renderTeacherRequests(teacherRequests,doc());content+=`<section class="section"><h3>Teacher timetables to digitize</h3>${teacherTimetableQueue.length?teacherTimetableQueue.map(upload=>`<article class="notice-item"><div><strong>${esc(teacherRequests.find(r=>r.user_id===upload.teacher_id)?.display_name||upload.teacher_id)}</strong><p>${esc(upload.status)} · ${esc(schoolDateTime(upload.uploaded_at))}</p>${upload.image_url?`<a href="${esc(upload.image_url)}" target="_blank" rel="noopener">Open private timetable image</a>`:''}${digitizedTeacherSchedulePreview(upload,doc())}${upload.status==='digitized'&&upload.digitized_schedule?'':teacherAssignmentEditor(doc(),upload.teacher_id)}</div></article>`).join(''):'<p class="subtle">Approved teachers can upload their timetables from their teaching day.</p>'}</section>`;}return content;}
function render(){const cycleScroll=root.querySelector('.cycle-grid')?.scrollLeft;
const replayOpen=root.querySelector('[data-toggle-replay]')?.getAttribute('aria-expanded')==='true';
const restorePicker=route==='calendar'&&root.querySelector('#calendar-picker')?.open;advertising.detach();if(chatPage&&chatPaused&&(!backend||authBooted)){root.innerHTML=community.render('chat');window.schoolStartup?.finish();paintIcons();return;}const earlierWasOpen=mobileQuery.matches&&root.querySelector('details.earlier-lessons')?.open;if(landingPage){if(authCallback&&authBooted&&session&&safeStorage.getItem('school-auth-return')==='chat'){safeStorage.setItem('school-auth-return','');location.replace(new URL('chat.html#chat',baseURL).href);return;}if(!onboarding()&&authCallback){if(authBooted)goto('login');else root.innerHTML='<main class="welcome-shell"><h1>Signing you in…</h1></main>';return;}if(!onboarding()){const requested=location.hash.slice(1);const target=['schedule','admin','calendar','updates','login','settings','chat','qa','profile'].includes(requested)?requested:'schedule';const url=new URL('schedule.html#'+target,baseURL);const draft=new URLSearchParams(location.search).get('draft');if(draft)url.searchParams.set('draft',draft);skipNextStartup(url);location.replace(url.href);return;}renderWelcome();return;}if(onboarding()){const welcome=new URL('index.html',baseURL);if(new URLSearchParams(location.search).get('moved')==='1')welcome.searchParams.set('moved','1');location.replace(welcome.href);return;}if(backend&&!authBooted&&(chatPage||audience==='teacher')){root.innerHTML='<main class="welcome-shell"><h1>Loading your account…</h1></main>';return;}if(chatPage&&!chatAllowed()&&authBooted){location.replace(new URL('schedule.html#schedule',baseURL).href);return;}if(route==='chat'&&!chatAllowed())route='schedule';if(route==='home'||route==='request-admin')route='schedule';if(audience==='teacher'&&!membership?.active&&route!=='login'&&route!=='settings'){route='login';if(location.hash!=='#login')location.hash='login';}if(!doc().groups[group]||doc().archivedGroups?.includes(group))group=activeGroups()[0]||Object.keys(doc().groups)[0];if(chatPage&&route!=='chat'){goto(route);return;}if(route==='chat'){if(!chatPage){goto('chat');return;}const priorHistory=captureChatScroll(root);root.innerHTML=community.render('chat');if(updateWorker)root.insertAdjacentHTML('beforeend','<div class="chat-update-prompt" role="status">A chat update is ready. <button class="chat-secondary" data-update>Update Chat</button></div>');paint();restoreChatScroll(root,priorHistory,community.model.activeConversationId);return;}const aud=route==='admin'?'admin':isTeacherView()?'teacher':audience;const title=route==='home'?APP_SHORT_NAME:route==='calendar'?'School calendar':route==='updates'?'ISA Updates':route==='admin'?'School admin':route==='settings'?'Settings':route==='chat'?'Chat':route==='qa'?'Q+A':route==='profile'?'My profile':route==='login'?(audience==='teacher'?'Staff access':'Your account'):isTeacherView()?'Teacher schedule':audience==='parent'?'Parent view':'Your schedule';const nav=[['schedule','calendar-clock',isTeacherView()?'Teaching day':audience==='parent'?'Overview':'Schedule'],['calendar','calendar-days','School calendar'],['updates','megaphone','Updates'],...(chatAllowed()?[['chat','message-circle','Chat']]:[]),['qa','vote','Q+A']];const navigation=schoolNavigation({nav,route,home:new URL('index.html',baseURL).href,staff:membership?.active,signedIn:!!session,teacher:audience==='teacher',paused:chatPaused,collapsed:railCollapsed});const banners=doc().banners.filter(b=>(!b.startsAt||Date.parse(b.startsAt)<=Date.now())&&(!b.expiresAt||Date.parse(b.expiresAt)>Date.now()));root.innerHTML=`<div class="app-shell ${showRooms||isTeacherView()?'':'hide-rooms'}" data-audience="${esc(aud)}" data-rail-collapsed="${railCollapsed}" data-screen="${esc(route)}" style="${aud==='student'?'--accent:'+classPalette()[0]+';--class-wash:'+classPalette()[1]+';--class-dark-text:'+classPalette()[2]+';--class-dark-wash:'+classPalette()[3]:''}">${navigation.sidebar}<main class="workspace"><header class="topbar"><div${['calendar','updates'].includes(route)?' hidden':''}><h1>${route==='schedule'&&profile?.name?'Hello, '+esc(profile.name)+'!':title}</h1>${route==='schedule'&&profile?.name?`<p class="subtle">${title}</p>`:''}</div><div data-website-status>${updateWorker?updateCaption():''}</div></header><div class="content">${feedback}${availabilityError&&route==='schedule'?`<p class="warning" role="status">${esc(availabilityError)}</p>`:''}${configurationError?`<div class="error">${esc(configurationError)}</div>`:''}${state.source!=='remote'&&state.error?`<div class="warning">${icon('wifi-off')}<span>Showing the last available timetable. ${esc(state.error)} Changes made since this copy may be missing.</span></div>`:''}${banners.map(b=>`<div class="${b.tone==='info'?'notice':b.tone==='urgent'?'error':'warning'}">${icon(b.tone==='info'?'info':'triangle-alert')}${esc(b.text)}</div>`).join('')}${route==='profile'&&chatPaused?empty('Chat is paused','Profiles will be available when Itz’at Chat reopens.','user-round-x'):isCommunityRoute(route)?community.render(route):route==='settings'?settingsView({profile:profile||(isTeacherView()?{role:'teacher'}:null),group,groups:activeGroups(),session,showRooms,themeDark:document.documentElement.dataset.accountTheme==='dark',adsReady:schoolConfig.ads?.ready===true})+appInstallView()+(remindersURL?classRemindersView():'')+'<section class="section"><h2>Quick guides</h2><p>Replay a guide whenever you need it.</p><div class="tutorial-replay-actions">'+['schedule',...(chatAllowed()&&!chatPaused?['chat']:[]),'qa',...(chatPaused?[]:['profile']),'calendar'].map(area=>'<button class="button secondary" data-tutorial-replay="'+area+'">'+({schedule:'Schedule',chat:'Chat',qa:'Q+A',profile:'Profile',calendar:'Calendar'}[area])+'</button>').join('')+'</div></section>'+(membership?.active?'<section class="section"><button class="button secondary" data-route="admin">School administration</button></section>':''):route==='login'?login():route==='admin'?admin():route==='updates'?`<div class="page-heading"><div><h1>ISA Updates</h1><p>${isTeacherView()?'Schoolwide announcements and developer updates.':'Schoolwide announcements, '+esc(group)+' notices, and developer updates.'}</p></div></div>${schoolConfig.communityEnabled?studentUpdateComposer({session,audience,membership,online:!!backend&&navigator.onLine}):''}${notices(doc(),isTeacherView()?'school':group,{developerUpdates,audience:isTeacherView()?'teacher':audience})}`:route==='calendar'?calendarView({document:displayDoc(),group,calendarDate,teacher:isTeacherView()}):isTeacherView()?teacherView(doc(),today(),session?.user.id||'',teacherTimetableUpload,ownRequest()?.approval_message,availabilityPanel()):audience==='parent'?parentView(displayDoc(),group,today(),profile?.interests):studentView({document:displayDoc(),group,view,showRooms,developerUpdates})}<footer class="footer"><span>${APP_SHORT_NAME} ${APP_VERSION}${isTeacherView()?'':' · '+esc(group)}</span><span>${state.revision?'Timetable V'+state.revision:'Uploaded timetables'}${state.publishedAt?' · '+esc(schoolDateTime(state.publishedAt)):''}</span></footer></div></main>${navigation.mobile}</div><dialog id="review-dialog" aria-labelledby="review-title"><div class="dialog-head"><h2 id="review-title">Review changes</h2><button data-cancel aria-label="Close review">${icon('x')}</button></div><div id="review-content"></div><div id="review-error" role="alert"></div><div class="dialog-actions"><button class="button secondary" data-cancel>Keep editing</button><button class="button primary" id="confirm-publish">Publish changes</button></div></dialog>`;paint();
const cycleGrid=root.querySelector('.cycle-grid');
if(cycleGrid&&matchMedia('(max-width:767px)').matches){
  const active=cycleGrid.querySelector('[aria-current="date"]');
  cycleGrid.scrollLeft=cycleScroll??(active?active.offsetLeft-cycleGrid.offsetLeft:0);
}
if(replayOpen){
  const toggle=root.querySelector('[data-toggle-replay]');
  if(toggle){toggle.setAttribute('aria-expanded','true');root.querySelector('#replay-lessons').hidden=false;}
}
if(restorePicker)openCalendarPicker();if(earlierWasOpen){const earlier=root.querySelector('details.earlier-lessons');if(earlier)earlier.open=true;}}
async function refreshDeveloperUpdates(){
 if(!backend||!schoolConfig.communityEnabled||!navigator.onLine||developerUpdatesRequest)return;
 developerUpdatesRequest=backend.listDeveloperUpdates();
 try{const posts=await developerUpdatesRequest;const changed=JSON.stringify(posts)!==JSON.stringify(developerUpdates);developerUpdates=posts;if(changed&&['schedule','updates'].includes(route)&&canRefreshView())render();}
 catch{/* Keep the school announcements visible if the community feed is unavailable. */}
 finally{developerUpdatesRequest=null;}
}
async function refresh(){
 const posts=!chatPage&&!landingPage&&['schedule','updates'].includes(route)?refreshDeveloperUpdates():null;
 await Promise.all([repo.load().then(next=>state=next),refreshAvailability(),posts]);
 if(backend&&session)await refreshStaff();
 render();
 if(isCommunityRoute(route))await community.load();
}
async function refreshChatAvailability(){
 const actor=session?.user.id,generation=staffGeneration;
 if(!backend||!actor)return;
 const available=await backend.isChatAvailable().catch(()=>false);
 if(generation===staffGeneration&&session?.user.id===actor)chatPaused=!available;
}
async function refreshStaff(){const generation=staffGeneration,userId=session?.user.id;if(!backend||!userId)return;try{const nextMembership=await backend.getMembership();const nextDrafts=nextMembership?.active&&!chatPage?await backend.listDrafts():[];const nextMembers=nextMembership?.role==='developer'&&!chatPage?await backend.listMembers():[];let nextRequests=[];try{if(!chatPage)nextRequests=(await backend.listTeacherRequests({leadership:nextMembership?.active&&['developer','principal'].includes(nextMembership.role)})).map(r=>({...r,display_name:r.name,groups:r.requested_groups}));}catch(e){if(generation===staffGeneration&&session?.user.id===userId)feedback=`<div class="warning">Teacher account requests are not available yet. ${esc(e.message)}</div>`;}const nextTimetableQueue=nextMembership?.active&&['developer','principal'].includes(nextMembership.role)&&!chatPage?await backend.listTeacherTimetables().catch(()=>[]):[];const nextTimetable=nextMembership?.active&&!chatPage?await backend.getTeacherTimetable().catch(()=>null):null;if(generation!==staffGeneration||session?.user.id!==userId)return;teacherTimetableUpload=nextTimetable;teacherTimetableQueue=nextTimetableQueue;membership=nextMembership;drafts=nextDrafts;members=nextMembers;teacherRequests=nextRequests;await refreshTeacherAvailability();}catch(e){if(generation!==staffGeneration||session?.user.id!==userId)return;membership=null;feedback=`<div class="error">${esc(e.message)}</div>`;}}
function switchScheduleView(target) {
  if(target===view)return;
  const update=()=>{
    view=target;
    render();
    root.querySelector('[data-view="'+target+'"]')?.focus({preventScroll:true});
  };
  const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(!reducedMotion&&document.startViewTransition&&CSS.supports('selector(:active-view-transition-type(schedule-tab))')){
    document.startViewTransition({update,types:['schedule-tab']});
    return;
  }
  update();
  if(!reducedMotion)root.querySelector('.schedule-primary')?.animate([
    {opacity:0,transform:'translateY(8px)'},
    {opacity:1,transform:'translateY(0)'}
  ],{duration:180,easing:'cubic-bezier(.2,0,0,1)'});
}
function openCalendarPicker() {
  const dialog=root.querySelector('#calendar-picker');
  dialog.innerHTML=calendarMonth(calendarPickerMonth,calendarDate,today());
  paintIcons();
  dialog.showModal();
  (dialog.querySelector('[aria-pressed="true"]')||dialog.querySelector('[aria-current="date"]')||dialog.querySelector('[data-pick-date]'))?.focus();
}
function review(result){pending=result;reviewRevision=state.revision;const isAnnouncement=result.kind==='notice'||result.kind==='document'&&result.document.announcements.length>doc().announcements.length;document.getElementById('review-title').textContent=isAnnouncement?'Review announcement':'Review changes';document.getElementById('review-error').textContent='';const dialog=document.getElementById('review-dialog');document.getElementById('review-content').innerHTML=`<p>${esc(result.summary)}</p>${['member','teacher-review','teacher-links'].includes(result.kind)?`<div class="review-panel"><p>${result.kind==='teacher-links'?'Confirm only the subjects and classes this teacher teaches. This does not grant new staff permissions.':result.kind==='member'?'This changes staff access. Check the account ID, role, capabilities, and class scope before saving.':result.kind==='notice'?'This notice will be submitted privately for review. It will appear publicly only after approval.':'This will update the public school timetable. Students will receive this version the next time their browser connects.'}</p></div>`:''}${result.kind==='document'?renderChanges(doc(),result.document):''}${result.payload?renderReviewPayload(result,doc()):''}`;document.getElementById('confirm-publish').textContent=result.kind==='teacher-links'?'Save teaching links':result.kind==='teacher-review'?'Confirm teacher access decision':result.kind==='member'?'Save staff permissions':result.kind==='notice'?'Submit for review':isAnnouncement?'Publish announcement':'Save changes';dialog.showModal();}
root.addEventListener('click',async e=>{const adminLink=e.target.closest('[data-request-admin]');if(adminLink){e.preventDefault();document.getElementById('admin-request-confirmation')?.showModal();return;}const b=e.target.closest('button');if(!b)return;try{if(b.hasAttribute('data-open-more')){document.getElementById('school-more').showModal();return;}
if(b.hasAttribute('data-close-more')){b.closest('dialog').close();return;}
if(b.hasAttribute('data-rail-toggle')){railCollapsed=!railCollapsed;safeStorage.setItem('school-rail-collapsed',String(railCollapsed));render();root.querySelector('[data-rail-toggle]')?.focus();return;}
if(b.hasAttribute('data-dismiss-admin-request')){b.closest('dialog').close();return;}if(b.hasAttribute('data-confirm-admin-request')){b.closest('dialog').close();requestIntent='admin';safeStorage.setItem('school-request-intent','admin');welcomeRole='teacher';saveProfile({role:'teacher',name:welcomeName,interests:welcomeInterests,completed:false});welcomeTransition('personalize');return;}if(b.hasAttribute('data-toggle-replay')){
 const open=b.getAttribute('aria-expanded')!=='true';
 b.setAttribute('aria-expanded',String(open));
 document.getElementById('replay-lessons').hidden=!open;
 return;
}if(b.hasAttribute('data-open-calendar')){
 calendarPickerMonth=(calendarDate||today()).slice(0,7);
 openCalendarPicker();
 return;
}if(b.hasAttribute('data-close-calendar')){
 b.closest('dialog').close();
 return;
}if(b.dataset.monthShift){
 const offset=Number(b.dataset.monthShift);
 const [year,month]=calendarPickerMonth.split('-').map(Number);
 calendarPickerMonth=new Date(Date.UTC(year,month-1+offset,1)).toISOString().slice(0,7);
 const dialog=b.closest('dialog');
 dialog.innerHTML=calendarMonth(calendarPickerMonth,calendarDate,today());
 paintIcons();
 const button=dialog.querySelector('[data-month-shift="'+offset+'"]');
 (button.disabled?dialog.querySelector('[data-pick-date]'):button).focus();
 return;
}if(b.dataset.pickDate||b.dataset.calendarShift){
 const shift=b.dataset.calendarShift;
 calendarDate=b.dataset.pickDate||addDays(calendarDate,Number(shift));
 root.querySelector('#calendar-picker')?.close();
 render();
 const control=shift?root.querySelector('[data-calendar-shift="'+shift+'"]'):null;
 (control&&!control.disabled?control:root.querySelector('#calendar-date')).focus();
 return;
}if(b.dataset.cancelCheckout){b.disabled=true;await backend.cancelTeacherCheckout(b.dataset.cancelCheckout);await Promise.all([refreshTeacherAvailability(),refreshAvailability()]);notice('Check-out cancelled.');return;}if(b.hasAttribute('data-theme-toggle')){saveThemePreference(document.documentElement.dataset.accountTheme==='dark'?'light':'dark');community.applyThemePreference();if(b.closest('#welcome-settings')){const dark=document.documentElement.dataset.accountTheme==='dark';b.innerHTML=icon(dark?'sun':'moon')+(dark?'Switch to light mode':'Switch to dark mode');paintIcons();}else render();return;}if(b.hasAttribute('data-member-lookup')){const identifier=root.querySelector('[data-admin-kind="member"] [name="userId"]').value.trim();permissionAccount=await lookupPermissionAccount(identifier);render();return;}if(b.dataset.memberEdit){permissionAccount=await lookupPermissionAccount(b.dataset.memberEdit);render();return;}if(b.dataset.memberRevoke){const m=members.find(m=>m.user_id===b.dataset.memberRevoke);review({kind:'member',payload:{userId:m.user_id,role:m.role,capabilities:[],groups:m.groups,active:false},summary:'Revoke staff and schoolwide moderator access for '+m.user_id+'?'});return;}if(b.dataset.updatePoll){await openUpdatePoll(b.dataset.updatePoll);return;}if(b.dataset.communityAction){await community.action(b);paintIcons();return;}if(b.dataset.welcomeBack){welcomeTransition(b.dataset.welcomeBack);return;}if(b.dataset.welcomeNext){welcomeTransition(b.dataset.welcomeNext==='role'&&audience?'personalize':b.dataset.welcomeNext);return;}if(b.dataset.welcomeRole){if(profile?.completed)return;welcomeRole=b.dataset.welcomeRole;saveProfile({role:welcomeRole,name:welcomeName,interests:welcomeInterests,completed:false});welcomeTransition('personalize');return;}if(b.dataset.welcomeFinish){finishWelcome(b.dataset.welcomeFinish);return;}if(b.dataset.accountMode){staffMode=b.dataset.accountMode;feedback='';goto('login');return;}if(b.dataset.route){feedback='';goto(b.dataset.route)}else if(b.dataset.staffMode){staffMode=b.dataset.staffMode;feedback='';render()}else if(b.dataset.view){switchScheduleView(b.dataset.view)}else if(b.dataset.action==='admin-tab'){adminTab=b.dataset.tab;render()}else if(b.hasAttribute('data-signout')){await backend.client.auth.signOut();session=null;clearStaff();goto(chatPage?'chat':audience==='teacher'?'login':'schedule')}else if(b.hasAttribute('data-cancel')){document.getElementById('review-dialog').close();pending=null;}else if(b.dataset.approve){const d=drafts.find(d=>d.id===b.dataset.approve);review({kind:'approval',payload:{id:d.id},summary:`Publish “${d.notice.title}” for ${d.notice.audience}?`});}else if(b.id==='confirm-publish'&&pending){b.disabled=true;try{let completionWarning='';if(pending.kind==='teacher-links'){await backend.setTeacherSubjectLinks(pending.payload.teacher,pending.payload.links);await refreshTeacherAvailability();await refreshAvailability();}else if(pending.kind==='teacher-review')await backend.reviewTeacherAccess(pending.payload);else if(pending.kind==='member')permissionAccount=await backend.setMember(pending.payload);else if(pending.kind==='notice')await backend.submitNotice(pending.payload);else if(pending.kind==='approval'){await backend.approveNotice(pending.payload.id,reviewRevision);state=await repo.load();}else {state=await repo.publish(pending.document,{expectedRevision:reviewRevision});if(pending.teacherUpload&&pending.document.teacherAssignments.some(a=>a.teacher===pending.teacherUpload.teacher_id)){try{await backend.completeTeacherTimetable(pending.teacherUpload,state.revision);}catch(error){completionWarning='Lessons were published. '+error.message;}}}pending=null;document.getElementById('review-dialog').close();await refreshStaff();notice(completionWarning||'Changes saved.',!!completionWarning);}catch(error){document.getElementById('review-error').innerHTML=`<div class="error">${esc(error.message)}</div>`;b.disabled=false;}}else if(b.hasAttribute('data-update')){activateWebsiteUpdate();}}catch(error){notice(error.message,true)}});
root.addEventListener('input',e=>{community.input(e.target);if(e.target.id==='settings-name')e.target.setCustomValidity('');if(e.target.id==='welcome-name')welcomeName=e.target.value;});
function saveSettings(form){
  const values=new FormData(form),role=String(values.get('role')),name=String(values.get('name')||'').trim();
  if(!name){form.elements.name.setCustomValidity('Enter a name for your greeting.');form.elements.name.reportValidity();return false;}
  if(role!=='teacher'&&activeGroups().includes(values.get('group'))){group=values.get('group');safeStorage.setItem('school-group',group);}
  showRooms=form.elements.showRooms.checked;safeStorage.setItem('school-show-rooms',String(showRooms));
  root.querySelector('.app-shell')?.classList.toggle('hide-rooms',!showRooms&&!isTeacherView());
  const interests=form.querySelector('[name=interests]')?values.getAll('interests'):profile?.interests||DEFAULT_INTERESTS;
  saveProfile({role,name,interests,completed:true});requestIntent='';safeStorage.setItem('school-request-intent','');
  welcomeRole=role;welcomeName=name;welcomeInterests=profile.interests;
  return true;
}
root.addEventListener('change',e=>{const t=e.target;community.change(t);
if(t.form?.id==='welcome-settings'){
  if(!t.form.reportValidity()||!saveSettings(t.form))return;
  if(t.id==='settings-role'||t.id==='settings-group'){const id=t.id;render();root.querySelector('#'+id)?.focus();}
  const status=root.querySelector('#settings-save-status');if(status)status.textContent='Preferences saved.';
  return;
}
if(t.hasAttribute('data-show-rooms')){showRooms=t.checked;safeStorage.setItem('school-show-rooms',String(showRooms));root.querySelector('.app-shell')?.classList.toggle('hide-rooms',!showRooms);}else if(t.id==='welcome-group'){group=t.value;}else if(t.closest('#welcome-personalize')&&t.name==='interests'){welcomeInterests=[...t.form.querySelectorAll('[name=interests]:checked')].map(input=>input.value);}else if(t.dataset.action==='admin-group'){group=t.value;safeStorage.setItem('school-group',group);render()}else if(t.dataset.action==='admin-day'){adminDay=Number(t.value);render()}});
root.addEventListener('submit',async e=>{if(e.defaultPrevented)return;e.preventDefault();const form=e.target;try{if(form.id==='student-update-form'){
 const button=form.querySelector('button'),error=form.querySelector('[data-post-error]'),status=form.querySelector('[data-post-status]');
 if(button.disabled)return;
 const values=new FormData(form),actor=session?.user.id;
 if(!actor||!backend||!navigator.onLine){error.textContent='Sign in and connect to submit your post.';return;}
 const title=String(values.get('title')||'').trim(),body=String(values.get('body')||'').trim();
 if(!title||!body){error.textContent='Enter a title or question and add details.';form.elements[title?'body':'title'].focus();return;}
 const fields=[...form.elements];
 for(const field of fields)field.disabled=true;
 error.textContent='';status.textContent='Sending your post for review…';
 try{
   await backend.submitStudentUpdate({kind:values.get('kind'),title,body});
   if(actor===session?.user.id&&form.isConnected){form.reset();status.textContent='Your post was sent for review.';}
 }catch(failure){status.textContent='';error.textContent=failure.message;}
 finally{for(const field of fields)field.disabled=false;if(form.isConnected&&document.activeElement===document.body)button.focus();}
 return;
}if(form.hasAttribute('data-teacher-checkout')){if(!teacherAvailabilityReady||membership?.role!=='teacher')throw Error('Active teacher access and confirmed subject links required.');const values=new FormData(form),sessions=values.getAll('sessions').map(Number);if(!sessions.length)throw Error('Select at least one session.');const button=form.querySelector('button');button.disabled=true;try{await backend.checkoutTeacher(String(values.get('date')),sessions);await Promise.all([refreshTeacherAvailability(),refreshAvailability()]);notice('Check-out saved. You can cancel it below.');}finally{if(button.isConnected)button.disabled=false;}return;}if(form.hasAttribute('data-teacher-links')){if(!leadership())throw Error('School leadership required.');const values=new FormData(form),links=teachingLinksFromForm(values,doc(),{allowEmpty:true});review({kind:'teacher-links',summary:links.length?'Confirm these exact subject/class links for this teacher?':'Remove all teaching links? This teacher will need new confirmed links before checking out.',payload:{teacher:String(values.get('teacher')),links}});return;}if(form.hasAttribute('data-community-form')){await community.submit(form);return;}if(form.hasAttribute('data-teacher-digitize')){if(!leadership())throw Error('School leadership required.');const values=new FormData(form),proposal=teacherAssignmentProposal(doc(),values);proposal.teacherUpload=teacherTimetableQueue.find(u=>u.teacher_id===values.get('teacher'));review(proposal);return;}if(form.hasAttribute('data-teacher-message')){if(!leadership())throw Error('School leadership required.');const values=new FormData(form);await backend.setTeacherApprovalMessage(String(values.get('requestId')),String(values.get('approvalMessage')));notice('Approval message saved for this teacher.');return;}if(form.id==='isa-sync-config'){if(membership?.role!=='developer'||!membership.active)throw Error('Developer access required.');const values=new FormData(form);await backend.configureIsaSync(String(values.get('course')),String(values.get('token')),values.has('autoPublish'));form.reset();notice('ISA Updates connection saved. '+(values.has('autoPublish')?'New and edited source posts will publish automatically.':'Imports will require announcement approval.'));return;}if(form.id==='teacher-timetable-upload'){if(!membership?.active)throw Error('Approved staff access required.');const token=staffGeneration,user=session?.user.id,button=form.querySelector('button');button.disabled=true;try{await backend.uploadTeacherTimetable(new FormData(form).get('timetable'));if(token!==staffGeneration||user!==session?.user.id)throw Error('Your account changed. Open your teaching day again.');const upload=await backend.getTeacherTimetable();if(token!==staffGeneration||user!==session?.user.id)return;teacherTimetableUpload=upload;notice('Your timetable was sent for digitization.');}finally{if(button.isConnected)button.disabled=false;}return;}if(form.id==='welcome-personalize'){const values=new FormData(form);welcomeName=String(values.get('name')||'').trim();if(!welcomeName)throw Error('Enter a name for your greeting.');if(values.get('group')&&activeGroups().includes(String(values.get('group')))){group=String(values.get('group'));safeStorage.setItem('school-group',group);}if(welcomeRole==='parent')welcomeInterests=values.getAll('interests');saveProfile({role:welcomeRole,name:welcomeName,interests:welcomeInterests,completed:false});welcomeTransition('account');return;}if(form.id==='welcome-settings'){if(saveSettings(form))root.querySelector('#settings-save-status').textContent='Preferences saved.';return;}if(form.hasAttribute('data-admin-kind')){if(!backend||!membership||!navigator.onLine)throw Error('Connect and sign in with an authorized staff account before saving.');const result=handleAdminSubmit(form,doc());if(result.kind==='member'){const account=await lookupPermissionAccount(result.payload.userId);result.payload.userId=account.user_id;if(!result.payload.active)result.payload.capabilities=[];result.summary=(result.payload.active?'Set':'Revoke')+' access for '+(account.email||account.user_id)+'. '+result.summary;}review(result);}else {if(!backend)throw Error('Staff sign-in is unavailable.');const values=new FormData(form);const buttons=[...form.querySelectorAll('button')];buttons.forEach(b=>b.disabled=true);try{if(form.id==='password-login'||form.id==='community-login'){staffEmail=String(values.get('email'));const {data,error}=await backend.client.auth.signInWithPassword({email:staffEmail,password:String(values.get('password'))});if(error)throw error;session=data.session;await Promise.all([refreshStaff(),refreshChatAvailability()]);if(!returnToUpdate())goto(chatPage?'chat':audience==='teacher'&&!membership?.active?'login':'schedule');}else if(form.id==='staff-signup'||form.id==='community-signup'){staffEmail=String(values.get('email'));if(chatPage)safeStorage.setItem('school-auth-return','chat');const {data,error}=await backend.client.auth.signUp({email:staffEmail,password:String(values.get('password')),options:{emailRedirectTo:new URL('#login',baseURL).href,data:{full_name:String(values.get('displayName')||profile?.name||'')}}});if(error)throw error;session=data.session;if(form.id==='community-signup'&&session&&returnToUpdate())return;if(form.id==='community-signup'&&session&&chatAllowed()){safeStorage.setItem('school-chat-first-entry:'+session.user.id,'welcome');goto('chat');return;}staffMode=session&&audience==='teacher'?'request':'login';notice(audience==='teacher'?(session?'Account created. Request your teaching access below.':'Check your email to confirm your account, then sign in and request teacher access.'):(session?'Your school account is ready.':'Check your email to confirm your account, then return here to sign in.'));}else if(form.id==='teacher-request'){const teaching=requestIntent==='admin'?undefined:teachingLinksFromForm(values,doc()),groups=teaching?[...new Set(teaching.map(link=>link.group))]:values.getAll('groups');if(!groups.length)throw Error('Select at least one class you teach.');await backend.requestTeacherAccess({name:String(values.get('displayName')),groups,teaching,note:(requestIntent==='admin'?'[Admin role request] ':'')+String(values.get('note')||'').slice(0,requestIntent==='admin'?1979:2000)});const wasAdminRequest=requestIntent==='admin';requestIntent='';safeStorage.setItem('school-request-intent','');staffMode='pending';await refreshStaff();notice(wasAdminRequest?'You’ve sent your admin role request. A Developer must assign permissions after review.':'You’ve sent your teacher request to school leadership.');}else if(form.hasAttribute('data-staff-review')){if(!leadership())throw Error('School leadership must review teacher requests.');const approve=e.submitter?.value==='approve',teaching=approve?teachingLinksFromForm(values,doc()):[],groups=[...new Set(teaching.map(link=>link.group))];review({kind:'teacher-review',summary:approve?'Approve this teacher and the selected teaching classes?':'Reject this teacher access request?',payload:{id:String(values.get('requestId')),approve,teaching,groups:approve?groups:[],message:approve?String(values.get('approvalMessage')||''):''}});}}finally{buttons.forEach(b=>b.disabled=false);}}}catch(error){notice(error.message,true)}});
window.addEventListener('keydown',e=>{if(e.key==='Escape'&&(community.model.profileModalOpen||community.model.spaceOnboardingOpen))community.closeModal();});
window.addEventListener('hashchange',()=>{const next=location.hash.slice(1)||'schedule';if(next!==route){route=next;render();animateWorkspace();if(isCommunityRoute(route))community.enter(route);if(route==='updates')void refreshDeveloperUpdates();}});
window.addEventListener('online',()=>{if(route==='chat')chatToasts.show('You’re back online.');void refresh();});window.addEventListener('offline',()=>{if(route==='chat')chatToasts.show('You’re offline. Messages cannot be sent.',{tone:'error'});render();});
let lastScheduleTick=null;
function tickSchedule(){
 if(onboarding()||route!=='schedule'||audience!=='student'||isTeacherView()||view!=='today'||document.visibilityState!=='visible'){lastScheduleTick=null;return;}
 const now=new Date(), date=dateKey(now);
 const status=getDayStatus(date,group,displayDoc(),now);
 const key=[date,group,status.status,status.current?.session,status.next?.session].join(':');
 const previous=lastScheduleTick;
 lastScheduleTick={date,group,key,at:+now,status};
 if(key!==previous?.key){
   render();
   const crossedBell=previous?.status.current&&previous.date===date&&previous.group===group&&
     +now-previous.at<=2500&&previous.status.remainingSeconds*1000<=+now-previous.at+999;
   const label=crossedBell&&(root.querySelector('.live-subject .meta')||root.querySelector('.student-schedule .page-heading h2'));
   if(label){
     label.insertAdjacentHTML('beforeend',`<span class="class-end-bell" role="status" aria-label="Class ended">${icon('bell-ring')}</span>`);
     paintIcons();
     const bell=label.lastElementChild;
     setTimeout(()=>bell.remove(),2400);
   }
   return;
 }
 const timer=document.getElementById('timer-value');
 if(timer){
   const value=timerValue(status);
   if(status.current){
     const parts=value.split(':');
     timer.querySelectorAll('[data-timer-part]').forEach((node,i)=>node.textContent=parts[i]);
   }else timer.textContent=value;
 }
 const progress=root.querySelector('.class-progress');
 if(progress){progress.max=status.durationSeconds;progress.value=status.elapsedSeconds;}
}
setInterval(tickSchedule,1000);
document.addEventListener('visibilitychange',tickSchedule);
window.schoolStartup?.progress(80);
render();
if(chatPage)void refresh();else if(!landingPage)await refresh();
if(backend){const {data}=await backend.client.auth.getSession();session=data.session;if(session){await Promise.all([refreshStaff(),refreshChatAvailability()]);if(!chatPage)await community.syncPreferences();authBooted=true;if(membership?.active&&['schedule','admin','calendar','updates','login','settings','chat','qa','profile'].includes(location.hash.slice(1)))route=location.hash.slice(1);if(!returnToUpdate()){render();if(isCommunityRoute(route))await community.load();}}else {authBooted=true;if(!landingPage||authCallback)render();}backend.client.auth.onAuthStateChange((event,newSession)=>{const identityChanged=session?.user.id!==newSession?.user.id;if(identityChanged)clearStaff();session=newSession;if(identityChanged&&chatPage)render();if(!identityChanged&&['INITIAL_SESSION','SIGNED_IN','TOKEN_REFRESHED'].includes(event))return;setTimeout(async()=>{if(session){await Promise.all([refreshStaff(),refreshChatAvailability()]);if(!chatPage)await community.syncPreferences();}else membership=null;render();if(isCommunityRoute(route))await community.load()},0)});}
function updateCaption(){return `<span class="website-update" role="status">${icon('refresh-cw')}Website update available</span>`;}
function canRefreshView() {
  return document.visibilityState==='visible'&&!document.querySelector('dialog:modal, .student-update-composer[open]')&&
    (landingPage?welcomeStep==='role':['calendar','updates'].includes(route)||route==='schedule'&&!isTeacherView()&&!chatPage);
}
function activateWebsiteUpdate() {
  if(!updateWorker||applyingUpdate)return;
  applyingUpdate=true;
  updateWorker.postMessage({type:'ACTIVATE_UPDATE'});
}
function scheduleWebsiteUpdate() {
  if(!updateWorker||updateTimer||applyingUpdate||!canRefreshView())return;
  updateTimer=setTimeout(()=>{
    updateTimer=null;
    if(canRefreshView())activateWebsiteUpdate();
  },2500);
}
if(import.meta.env.PROD&&'serviceWorker' in navigator){
  const ready=worker=>{
    updateWorker=worker;
    const status=root.querySelector('[data-website-status]');
    if(status){status.innerHTML=updateCaption();paintIcons();}
    else if(chatPage&&!chatPaused&&!document.querySelector('dialog:modal')&&!root.querySelector('[data-emoji-composer]')?.textContent.trim())render();
    scheduleWebsiteUpdate();
  };
  navigator.serviceWorker.register(new URL('sw.js',baseURL),{scope:baseURL.pathname}).then(reg=>{
    if(reg.waiting)ready(reg.waiting);
    reg.addEventListener('updatefound',()=>{
      const worker=reg.installing;
      worker?.addEventListener('statechange',()=>{
        if(worker.state==='installed'&&navigator.serviceWorker.controller)ready(worker);
      });
    });
  }).catch(()=>{});
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(applyingUpdate)location.reload();});
}


if(!landingPage&&isCommunityRoute(route))community.enter(route);
setInterval(async()=>{
 if(!chatPage||!session||document.visibilityState!=='visible'||!navigator.onLine)return;
 const previous=chatPaused;
 await refreshChatAvailability();
 if(previous===chatPaused)return;
 if(chatPaused)community.reset();
 render();
 if(!chatPaused)await community.load();
},60000);
setInterval(()=>{if(!chatPaused&&!landingPage&&route==='chat'&&document.visibilityState==='visible')void community.poll();},30000);

setInterval(()=>{if(!chatPaused&&!landingPage&&document.visibilityState==='visible')void community.pollNotifications();},60000);

setInterval(async()=>{if(!chatPaused&&!landingPage&&document.visibilityState==='visible'){await community.pollPresence();paintIcons();}},30000);
let lastBackgroundRefresh=Date.now(), refreshing=false;
async function refreshInBackground() {
  scheduleWebsiteUpdate();
  if(!canRefreshView()||landingPage||onboarding()||!navigator.onLine||refreshing||Date.now()-lastBackgroundRefresh<120000)return;
  lastBackgroundRefresh=Date.now();
  refreshing=true;
  try{
    const previous=JSON.stringify(publicTeacherCheckouts)+availabilityError;
    const [next]=await Promise.all([repo.load(),refreshAvailability()]);
    const changed=next.revision!==state.revision||next.error!==state.error||previous!==JSON.stringify(publicTeacherCheckouts)+availabilityError;
    state=next;
    if(changed&&canRefreshView())render();
    if(['schedule','updates'].includes(route))void refreshDeveloperUpdates();
    void navigator.serviceWorker?.getRegistration().then(reg=>reg?.update()).catch(()=>{});
  }finally{refreshing=false;}
}
setInterval(refreshInBackground,120000);
document.addEventListener('visibilitychange',refreshInBackground);
root.addEventListener('close',scheduleWebsiteUpdate,true);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>community.applyThemePreference());

root.addEventListener('error',event=>{if(event.target.matches?.('img[data-notice-preview]'))event.target.hidden=true;},true);
