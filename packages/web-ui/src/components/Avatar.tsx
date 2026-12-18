import type { CSSProperties } from 'react';
import './Avatar.css';

export const faces = ['8d75f5','198cdd','e35773','13a388','ec8130','bc59c7'];
export function faceFor(name:string) {
  const index=Array.from(name).reduce((hash,c)=>(hash*31+c.charCodeAt(0))>>>0,0)%faces.length;
  return index+'-'+faces[index];
}

export function avatarImage(value?:string) {
  return !!value && value.length<=12288 && /^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(value);
}

export function Avatar({value,name,size=32}:{value?:string;name:string;size?:number}) {
  const preset=value && /^[0-5]-[0-9a-f]{6}$/i.test(value) ? value : faceFor(name);
  const [face,hex]=preset.split('-');
  const color='#'+hex;
  const brightness=[0,2,4].reduce((sum,offset,index)=>sum+parseInt(hex.slice(offset,offset+2),16)*[.299,.587,.114][index],0);
  const ink=brightness>168?'#231b31':'#fff';
  return <span className="profile-avatar" aria-hidden="true" style={{'--avatar-size':size+'px',backgroundColor:color} as CSSProperties}>
    {avatarImage(value)?<img alt="" src={value}/>:
      <svg viewBox="0 0 64 64" fill={ink} stroke={ink} strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
        {face==='0'?<>
          <ellipse cx="19" cy="27" rx="2" ry="3"/><path d="M41 22l8 5-8 5Z"/>
          <path d="M18 41Q34 54 48 39" fill="none"/>
        </>:face==='1'?<>
          <path d="M10 24h18v5a9 9 0 0 1-18 0Zm26 0h18v5a9 9 0 0 1-18 0ZM28 26h8"/>
          <path fill="none" d="M25 45q8 4 17-2"/>
        </>:face==='2'?<>
          <path fill="none" d="M12 29q6-9 13 0m14 0q6-9 13 0"/><path d="M22 39h20a10 10 0 0 1-20 0Z"/>
        </>:face==='3'?<>
          <path fill="none" d="M13 25l10 4-10 3m29-9v7M17 41q15 12 30-2"/>
        </>:face==='4'?<>
          <circle cx="19" cy="25" r="3"/><circle cx="45" cy="25" r="3"/><ellipse fill="none" cx="32" cy="43" rx="6" ry="7"/>
        </>:<>
          <path d="M18 18l2 7 6 2-6 2-2 7-2-7-6-2 6-2Zm28 0 2 7 6 2-6 2-2 7-2-7-6-2 6-2Z" strokeWidth="2"/>
          <path d="M22 42q10 11 20 0" fill="none"/>
        </>}
      </svg>}
  </span>;
}
