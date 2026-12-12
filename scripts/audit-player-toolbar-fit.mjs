export async function auditPlayerToolbarFit(page, check) {
  const player=page.locator('.player');
  const viewport=page.viewportSize();
  const expectLayout=async (stacked, label) => {
    await page.waitForFunction(stacked=>{
      const toolbar=document.querySelector('.player-toolbar');
      if(!toolbar)return false;
      const transport=toolbar.querySelector('.player-transport').getBoundingClientRect();
      const tools=toolbar.querySelector('.player-tools').getBoundingClientRect();
      const sameRow=Math.abs((transport.top+transport.bottom-tools.top-tools.bottom)/2)<1;
      if(toolbar.scrollWidth>toolbar.clientWidth+1)return false;
      return stacked ? tools.bottom<=transport.top : sameRow&&transport.right<=tools.left;
    },stacked);
    check(true,label);
  };
  const pip=player.getByRole('button',{name:'Picture in Picture',exact:true});
  await page.evaluate(()=>window.__setExtraTools(true));
  await pip.waitFor();
  for(const width of [918,716]){
    await page.setViewportSize({width,height:900});
    await expectLayout(false,`all controls stay on one row at ${width}px without overlap`);
  }
  await page.setViewportSize(viewport);
  await player.evaluate(element=>{element.style.width='510px';});
  await expectLayout(true,'only a narrow player moves its tools to the upper row');
  await page.evaluate(()=>window.__setExtraTools(false));
  await pip.waitFor({state:'detached'});
  await expectLayout(false,'fewer available tools fit on one row at the same width');
  await player.evaluate(element=>{element.style.width='min(1100px,100%)';});
}
