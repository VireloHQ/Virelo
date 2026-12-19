export async function shareQr(url:string) {
  if(url.length>2000)throw new Error('The link is too long for a QR code.');
  const image=new Image();image.src='/virelo-icon-192.png?v=ribbon-3';
  const [{default:qrcode},logo]=await Promise.all([import('qrcode-generator'),image.decode().then(()=>image,()=>null)]);
  const code=qrcode(0,'H');code.addData(url);code.make();
  const count=code.getModuleCount(),cell=12,margin=4;
  // Leave whole modules intact. Neighbours bordering the logo get rounded ends too.
  const center=(count-1)/2,clearance=count*.145;
  const reserved=(row:number,col:number)=>logo && Math.hypot(row-center,col-center)<clearance;
  const canvas=document.createElement('canvas');canvas.width=canvas.height=(count+margin*2)*cell;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('QR rendering is unavailable.');
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);
  const dark=(row:number,col:number)=>row>=0&&col>=0&&row<count&&col<count&&!reserved(row,col)&&code.isDark(row,col);
  const rounded=(x:number,y:number,width:number,height:number,radius:number|number[],color:string)=>{
    ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(x,y,width,height,radius);ctx.fill();
  };
  const ink='#17141c';
  for(let row=0;row<count;row++)for(let col=0;col<count;col++){
    if(!dark(row,col)||(row<7&&(col<7||col>=count-7))||(col<7&&row>=count-7))continue;
    const up=dark(row-1,col),down=dark(row+1,col),left=dark(row,col-1),right=dark(row,col+1),radius=cell*.42;
    rounded((col+margin)*cell,(row+margin)*cell,cell,cell,
      [!up&&!left?radius:0,!up&&!right?radius:0,!down&&!right?radius:0,!down&&!left?radius:0],ink);
  }
  for(const [col,row] of [[0,0],[count-7,0],[0,count-7]]){
    const x=(col+margin)*cell,y=(row+margin)*cell;
    rounded(x,y,7*cell,7*cell,1.6*cell,ink);
    rounded(x+cell,y+cell,5*cell,5*cell,cell,'#ffffff');
    rounded(x+2*cell,y+2*cell,3*cell,3*cell,.7*cell,ink);
  }
  if(logo){
    // Center the painted ribbon, accounting for the transparent padding in ribbon-3.
    const size=count*.26*cell,mid=canvas.width/2;
    ctx.drawImage(logo,mid-size*.485,mid-size*.51,size,size);
  }
  return canvas.toDataURL('image/png');
}
