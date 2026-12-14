import { libraryFolder } from '@virelo/core/library-names';
import type { SharedVideo } from './peer';

function relativeFolder(value:unknown) {
  if (typeof value!=='string' || /^[a-z]:/i.test(value)) return '';
  try { return libraryFolder(value); } catch { return ''; }
}

// Send only directory components that belong to this authorized video.
// A label uses its depth so unrelated folders and absolute paths stay private.
export function sharedFolder(value:string, labels?:Record<string,string>) {
  const folder=relativeFolder(value);
  if (!folder || !labels) return {folder};
  const folderLabels:Record<number,string>={};
  let prefix='';
  let remaining=4096;
  for (const [index,part] of folder.split('/').entries()) {
    prefix=prefix ? prefix+'/'+part : part;
    const label=Object.hasOwn(labels,prefix) ? labels[prefix] : undefined;
    if (typeof label==='string' && label && label.length<=Math.min(400,remaining)) {
      remaining-=label.length;
      folderLabels[index]=label;
    }
  }
  return {folder,folderLabels};
}

export function readSharedFolder(video:SharedVideo,labels:Record<string,string>) {
  const folder=relativeFolder(video.folder);
  if (folder && video.folderLabels) {
    let prefix='';
    for (const [index,part] of folder.split('/').entries()) {
      prefix=prefix ? prefix+'/'+part : part;
      const label=video.folderLabels[index];
      if (typeof label==='string' && label.length<=400) labels[prefix]=label;
    }
  }
  return folder;
}
