import type { FragmentReader } from '../browser-stream';
import type { SharedVideo } from './peer';
import { blockSize } from './peer';

const peerHeights=[720,480,360] as const;
export type QualityBlock = {mime:string;through:number;done:boolean};
export type OpenQuality = (id:number,height:number,start:number,restart:()=>void)=>FragmentReader;

export function canReduce(video:Pick<SharedVideo,'height'|'width'|'duration'>,height:number) {
  return !!video.duration && video.duration>0 && !!video.width && !!video.height &&
    Math.min(video.width,video.height)>height && peerHeights.some(option=>option===height);
}

type Encoding = {
  stream:string;
  video:SharedVideo;
  height:number;
  reader?:FragmentReader;
  bytes?:Uint8Array;
  info?:QualityBlock;
};

// Keep one pull-driven encoder per peer and at most two across the host tab.
let encoders=0;
let capability:Promise<boolean>|undefined;

export function supportsSharedQuality() {
  if (typeof VideoEncoder==='undefined' || typeof VideoDecoder==='undefined') return Promise.resolve(false);
  return capability??=VideoEncoder.isConfigSupported({
    codec:'avc1.42001f',width:640,height:360,bitrate:800000,framerate:24
  }).then(result=>!!result.supported).catch(()=>false);
}
export function peerEncoder() {
  let current:Encoding|undefined;
  let timer:ReturnType<typeof setTimeout>|undefined;

  function stop(stream?:string) {
    if (!current || (stream!==undefined && current.stream!==stream)) return;
    clearTimeout(timer);
    current.reader?.cancel();
    current=undefined;
    encoders--;
  }

  async function pull(file:File,video:SharedVideo,stream:string,height:number,start?:number) {
    if (typeof stream!=='string' || stream.length>64 || !canReduce(video,height)) throw new Error();
    if (start!==undefined) {
      if (!Number.isSafeInteger(start) || start<0 || start>=video.duration!) throw new Error();
      stop();
      if (encoders>=2) throw new Error();
      current={stream,video,height};
      encoders++;
    }
    const job=current;
    if (!job || job.stream!==stream || job.video!==video || job.height!==height) return null;
    clearTimeout(timer);
    timer=setTimeout(()=>stop(stream),45000);
    if (start!==undefined) {
      const {prepareSharedQuality}=await import('../browser-transcode');
      if (job!==current) throw new Error();
      const reader=await prepareSharedQuality(file,height,start,video.width!<video.height!);
      if (job!==current) { reader.cancel(); throw new Error(); }
      job.reader=reader;
    }
    if (!job.bytes?.length) {
      const {chunks,mime,through,done}=await job.reader!.read();
      if (job!==current) throw new Error();
      const size=chunks.reduce((total,chunk)=>total+chunk.byteLength,0);
      if (size>8*1024*1024 || !mime.startsWith('video/mp4')) throw new Error();
      job.bytes=new Uint8Array(size);
      let offset=0;
      for (const chunk of chunks) {
        job.bytes.set(chunk,offset);
        offset+=chunk.byteLength;
      }
      job.info={mime,through,done};
    }
    const bytes=job.bytes.slice(0,blockSize).buffer;
    job.bytes=job.bytes.subarray(bytes.byteLength);
    const info=job.bytes.length ? {mime:job.info!.mime,through:0,done:false} : job.info!;
    if (info.done) stop(stream);
    return {bytes,info};
  }

  return {pull,stop,get video(){return current?.video;}};
}
