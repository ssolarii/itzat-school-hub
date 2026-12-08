import {escape as esc,icon} from './views.js';
const https = value => {try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password?url.href:'';}catch{return '';}};
const linkify = text => text.split(/((?:https:\/\/[^\s<>]+)|(?<![\w@./:-])(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}(?:\/[^\s<>]*)?)/gi).map((part,index)=>{
 if(index%2===0)return esc(part);
 const label=part.replace(/[),.;!?]+$/,'');
 const url=https(/^https:\/\//i.test(label)?label:'https://'+label);
 return url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>${esc(part.slice(label.length))}`:esc(part);
}).join('');
export function noticeContent(notice,{showTitle=false}={}){
 let body=String(notice.body||''),classroomUrl=https(notice.classroomUrl);
 const legacy=body.match(/\n\nOriginal Classroom post: (https:\/\/classroom\.google\.com\/\S+)$/);
 if(legacy){classroomUrl=classroomUrl||legacy[1];body=body.slice(0,legacy.index);}
 if(classroomUrl&&!/^https:\/\/classroom\.google\.com\//.test(classroomUrl))classroomUrl='';
 const title=String(notice.title||'').trim();
 const firstLine=body.trimStart().split('\n',1)[0];
 const generated=showTitle&&classroomUrl&&title&&firstLine.startsWith(title);
 const heading=showTitle&&!generated?`<h3>${esc(title)}</h3>`:'';
 const linked=generated?`<strong>${linkify(firstLine)}</strong>${linkify(body.trimStart().slice(firstLine.length))}`:linkify(body);
 const attachments=(notice.attachments||[]).slice(0,20).map(item=>{
   const url=https(item.url);if(!url)return '';
   const image=https(item.imageUrl),title=String(item.title||'Attachment');
   return `<a class="notice-attachment" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${image?`<img src="${esc(image)}" alt="${esc(title)}" loading="lazy" referrerpolicy="no-referrer" data-notice-preview>`:icon(item.kind==='video'?'play':/\.(?:jpe?g|png|webp|gif|avif)$/i.test(title)?'image':'file')}<span>${esc(title)}<small>${item.kind==='file'?'Open file':item.kind==='video'?'Open video':'Open link'}</small></span>${icon('external-link')}</a>`;
 }).join('');
 return `${heading}<p class="notice-body">${linked}</p>${attachments?`<div class="notice-attachments">${attachments}</div>`:''}${classroomUrl?`<div class="notice-source"><a class="button secondary" href="${esc(classroomUrl)}" target="_blank" rel="noopener noreferrer">${icon('external-link')}Link to Classroom</a></div>`:''}`;
}
