/** Small single-colour etchings shared by the HUD and the map. */
const graphics={
 zip:`<circle cx="27" cy="13" r="9"/><path d="M3 29 19 17M11 37l12-16M8 32l7-7m9-12 3-3 3 3-3 3Z" stroke-width="2.6"/>`,
 spider:`<path fill="currentColor" stroke="none" d="m20 9 2.8 3.2-.75 2.5L25 19l-2.4 9.5L20 34l-2.6-5.5L15 19l2.95-4.3-.75-2.5z"/>
 <path fill="currentColor" stroke="none" d="M17 15 13 8 4 1.5l7.3 8.2L17.5 20l-9-8.1L1 8l6.2 6.7L17 22l-8.1-.4L2 33l8.6-9.2 6.9.8-6.2 3.1-.9 11.5 3.2-10.1L19 27Zm6 0 4-7 9-6.5-7.3 8.2L22.5 20l9-8.1L39 8l-6.2 6.7L23 22l8.1-.4L38 33l-8.6-9.2-6.9.8 6.2 3.1.9 11.5-3.2-10.1L21 27Z"/>`,
 web:`<path d="M5 12Q19 15 19 3Q22 15 35 12Q26 19 35 29Q21 24 19 37Q17 25 5 29Q14 19 5 12ZM12 16Q19 17 19 11Q21 17 28 16Q23 20 28 24Q21 22 19 29Q18 22 12 24Q17 19 12 16ZM19 4v32M6 12l29 17M6 29l29-17"/>`,
 bolt:`<path fill="currentColor" stroke="none" d="m23 1-16 22 10 1-4 15 20-24-12 1z"/><path d="m9 31-5 2M15 6 9 8 6 13m20 18 5-1 4-6m-4-15 5-3"/>`,
 fist:`<path d="M9 20 6 12Q5 9 9 8l4-1 1 2q0-4 4-4l3 .2.8 2c1.2-3 6-3 7 0l1 4q5-1 5 3l-1 9-6 8v4H13v-4l-5-5-2-6q-1-4 4-4h11c4 1 4 5 0 6l-6 1q6 3 6 7M14 9l1 7m7-8 1 8m6-5-1 6M14 31h14"/>`,
 wing:`<path d="m20 34-6-11L3 6l17 10L37 6 25 23Zm0 0V16 M3 6l13 12 4 16 4-16L37 6M10 11l6 7 4-2 4 2 6-7M13 21l4 1 3-2 3 2 4-1"/>`,
 jump:`<path d="M6 21 20 8l14 13M6 32l14-13 14 13" stroke-width="3.7"/>`,
 swing:`<path d="M5 27C22 31 30 20 33 5M27 2l10 6M16 11l6 6" /><circle cx="16" cy="14" r="4" fill="currentColor"/><path d="m22 16-5 6-8 1-4-5M17 22l5 7-4 7m-2-13-3 6-8 3" stroke-width="3.6"/>`,
 play:`<path fill="currentColor" stroke="none" d="m11 6 23 14-23 14z"/>`,
 pause:`<path stroke-width="5" d="M14 8v24M26 8v24"/>`,
 map:`<path d="m5 10 10-5 10 5 10-5v25l-10 5-10-5-10 5zM15 5v25m10-20v25"/>`,
 pin:`<path d="M20 36C14 28 8 25 8 16a12 12 0 0 1 24 0c0 9-6 12-12 20Z"/><circle cx="20" cy="16" r="4.8"/>`,
 objective:`<path d="M20 2 38 20 20 38 2 20Z"/><path d="M20 10 30 20 20 30 10 20Z" fill="currentColor" stroke="none"/>`,
 turn:`<path d="M20 1 39 20 20 39 1 20Z" fill="currentColor" stroke="none"/><path d="M26 26V18a6 6 0 0 0-12 0v6m-4-4 4 4 4-4" stroke="#122334" stroke-width="3.4"/>`,
 threat:`<path d="M20 3 38 34H2ZM20 14v10"/><path stroke-width="3" d="M20 28v.8"/>`,
 star:`<path d="m20 3 4.7 11 12.3 1-9.3 8 3.2 12L20 28l-10.9 7 3.2-12L3 15l12.3-1z"/>`,
 check:`<path stroke-width="3" d="m7 19 9 9 17-17"/>`,
 level:`<path stroke-width="3" d="m5 30 15-12 15 12M5 18 20 6l15 12"/>`,
 info:`<circle cx="20" cy="20" r="15"/><path d="M15 15a5.5 5.5 0 1 1 8 5q-3.3 1.5-3.3 5M20 29v.6"/>`,
 close:`<path d="m9 9 22 22M9 31 31 9"/>`,
 camera:`<rect x="3" y="11" width="34" height="22" rx="4"/><path d="m12 11 3-5h10l3 5"/><circle cx="20" cy="22" r="7"/>`,
 crosshair:`<circle cx="20" cy="20" r="11"/><path d="M20 2v10m0 16v10M2 20h10m16 0h10"/>`,
 mute:`<path d="M4 25V15h6l9-8v26l-9-8ZM26 15l10 10m0-10L26 25"/>`,
 audio:`<path d="M4 25V15h6l9-8v26l-9-8ZM26 14q7 6 0 12M30 8q12 12 0 24"/>`,
 search:`<circle cx="17" cy="17" r="11"/><path d="m25 25 10 10"/>`,
 menu:`<path d="M5 10h30M5 20h30M5 30h30"/>`,
 arrow:`<path d="M6 20h28M22 8l12 12-12 12"/>`,
 flag:`<path d="M9 36V5c8-5 14 6 23 0v16c-9 6-15-5-23 0"/>`,
}
export type Icon=keyof typeof graphics
export const icon=(id:Icon,cls='')=>'<svg class="ico '+cls+'" aria-hidden="true" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">'+graphics[id]+'</svg>'
export const safe=(v:string)=>v.replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';')
export const el=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id)! as T
export const keycap=(text:string)=>'<kbd>'+safe(text)+'</kbd>'
