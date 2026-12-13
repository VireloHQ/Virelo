import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Button, Modal } from '@heroui/react';
import { Check, ImageSquare, PencilSimple, X } from '@phosphor-icons/react';
import { t, useLocale } from '@edition/i18n';
import { Avatar, avatarImage, faceFor, faces } from './Avatar';
import './ConfirmationDialog.css';
import './AvatarPicker.css';

const center={x:0.5,y:0.5,zoom:1};
const clamp=(value:number)=>Math.min(1,Math.max(0,value));

function draw(canvas:HTMLCanvasElement,source:ImageBitmap,crop:typeof center) {
  const ctx=canvas.getContext('2d');
  if (!ctx) throw new Error();
  const side=Math.min(source.width,source.height)/crop.zoom;
  ctx.fillStyle='#25242c';
  ctx.fillRect(0,0,128,128);
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(source,(source.width-side)*crop.x,(source.height-side)*crop.y,side,side,0,0,128,128);
}

// Keep the encoded image small enough to fit in the invitation's ready message.
function encode(canvas:HTMLCanvasElement) {
  for (const quality of [.88,.78,.66,.52,.38,.25]) {
    const data=canvas.toDataURL('image/jpeg',quality);
    if (avatarImage(data)) return data;
  }
  throw new Error();
}

export function AvatarPicker({name,value,onChange,disabled=false}:{
  name:string;value?:string;onChange:(value:string)=>void;disabled?:boolean;
}) {
  useLocale();
  const [open,setOpen]=useState(false);
  return <Modal isOpen={open} onOpenChange={setOpen}>
    <Button type="button" variant="secondary" isDisabled={disabled} className="avatar-edit" aria-label={t("Edit profile picture")}>
      <Avatar name={name} value={value} size={52}/>
      <span>{t("Profile picture")}<small><PencilSimple aria-hidden="true"/>{t("Customize")}</small></span>
    </Button>
    <Modal.Backdrop className="virelo-confirm-backdrop" isDismissable>
      <Modal.Container className="virelo-confirm-container" placement="center" size="sm" scroll="inside">
        <Modal.Dialog className="virelo-confirm-dialog avatar-dialog" aria-label={t("Edit profile picture")}>
          {open && <Editor name={name} value={value} close={()=>setOpen(false)} apply={next=>{onChange(next);setOpen(false);}}/>}
        </Modal.Dialog>
      </Modal.Container>
    </Modal.Backdrop>
  </Modal>;
}

function Editor({name,value,apply,close}:{name:string;value?:string;apply:(value:string)=>void;close:()=>void}) {
  const [draft,setDraft]=useState(value || faceFor(name));
  const [picture,setPicture]=useState<ImageBitmap|null>(null);
  const [crop,setCrop]=useState(center);
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null);
  const file=useRef<HTMLInputElement>(null);
  const drag=useRef<{x:number;y:number;start:typeof center}|null>(null);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  useEffect(()=>()=>picture?.close(),[picture]);
  useEffect(()=>{
    if (picture && canvas.current) draw(canvas.current,picture,crop);
  },[crop,picture]);
  async function upload(source:File) {
    setLoading(true);setError(false);
    try {
      if (!['image/jpeg','image/png','image/webp'].includes(source.type)||source.size>12*1024*1024) throw new Error();
      const bitmap=await createImageBitmap(source);
      if (!mounted.current || bitmap.width*bitmap.height>40000000) {
        bitmap.close();
        throw new Error();
      }
      setPicture(bitmap);
      setCrop(center);
    } catch { if (mounted.current) setError(true); }
    finally { if (mounted.current) setLoading(false); }
  }
  function choose(next:string) {
    setPicture(null);setDraft(next);setError(false);
  }
  const custom=avatarImage(draft);
  const [face,hex]=(custom?faceFor(name):draft).split('-');
  const title=t("Profile picture");
  return <>
    <Modal.Header className="virelo-confirm-header avatar-dialog-heading">
      <Modal.Heading className="virelo-confirm-title">{title}</Modal.Heading>
      <Button isIconOnly variant="ghost" aria-label={t("Cancel")} onPress={close}><X/></Button>
    </Modal.Header>
    <Modal.Body className="virelo-confirm-body avatar-options">
      <div className="avatar-preview">
        {picture?<canvas aria-label={t("Drag to reposition")} tabIndex={0} ref={canvas} width={128} height={128}
          onPointerDown={event=>{
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current={x:event.clientX,y:event.clientY,start:crop};
          }}
          onLostPointerCapture={()=>{drag.current=null;}}
          onPointerMove={event=>{
            if(!drag.current||!event.currentTarget.hasPointerCapture(event.pointerId))return;
            const {x,y,start}=drag.current;
            const side=Math.min(picture.width,picture.height)/start.zoom;
            const scale=side/event.currentTarget.clientWidth;
            setCrop({...start,x:picture.width===side ? 0.5 : clamp(start.x+(x-event.clientX)*scale/(picture.width-side)),
              y:picture.height===side ? 0.5 : clamp(start.y+(y-event.clientY)*scale/(picture.height-side))});
          }}
          onKeyDown={event=>{
            if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
            event.preventDefault();
            setCrop({...crop,x:clamp(crop.x+(event.key==='ArrowLeft' ? 0.05 : event.key==='ArrowRight'?-.05:0)),
              y:clamp(crop.y+(event.key==='ArrowUp' ? 0.05 : event.key==='ArrowDown'?-.05:0))});
          }}/>:<Avatar value={draft} name={name} size={112}/>}
      </div>
      {picture && <div className="avatar-adjust">
        <small>{t("Drag to reposition")}</small>
        <label>{t("Zoom")}<input type="range" min="1" max="3" step=".02" value={crop.zoom}
          onChange={e=>setCrop({...crop,zoom:e.currentTarget.valueAsNumber})}/></label>
      </div>}
      {!picture && <div className="avatar-grid" role="group" aria-label={t("Profile picture")}>
        {faces.map((color,index)=><button key={color} type="button" disabled={loading}
          aria-label={t("Face {number}",{number:index+1})} aria-pressed={!picture&&!custom&&face===String(index)}
          onClick={()=>choose(index+'-'+color)}>
          <Avatar name={name} value={index+'-'+color} size={42}/>
        </button>)}
      </div>}
      {!picture&&!custom&&<div className="avatar-colors" role="group" aria-label={t("Background color")}>
        {['Violet','Sky','Rose','Mint','Amber','Plum'].map((label,index)=><button key={label} type="button"
          aria-label={t(label)} aria-pressed={hex===faces[index]} style={{'--tint':'#'+faces[index]} as CSSProperties}
          onClick={()=>choose(face+'-'+faces[index])}>{hex===faces[index]&&<Check weight="bold"/>}</button>)}
        <input type="color" aria-label={t("Custom color")} value={'#'+hex} onChange={e=>choose(face+'-'+e.target.value.slice(1))}/>
      </div>}
      <input hidden ref={file} type="file" accept="image/png,image/jpeg,image/webp" onChange={event=>{
        const selected=event.currentTarget.files?.[0];event.currentTarget.value='';
        if (selected) void upload(selected);
      }}/>
      <Button variant="secondary" className="avatar-upload" type="button" isPending={loading} onPress={()=>file.current?.click()}><ImageSquare/>{t("Choose image")}</Button>
      <small role={error?'alert':undefined}>{error?t("Could not load this image. Try another file."):t("JPEG, PNG or WebP up to 12 MB. Saved as a 128 × 128 image.")}</small>
    </Modal.Body>
    <Modal.Footer className="virelo-confirm-footer avatar-footer">
      <Button type="button" variant="secondary" isDisabled={loading} onPress={()=>choose(picture?draft:faceFor(name))}>{picture?t("Back"):t("Reset to default")}</Button>
      <Button type="button" isDisabled={loading} onPress={()=>{
        try {
          if (picture && canvas.current) { draw(canvas.current,picture,crop);apply(encode(canvas.current)); }
          else apply(draft);
        } catch { setError(true); }
      }}>{t("Use this picture")}</Button>
    </Modal.Footer>
  </>;
}
