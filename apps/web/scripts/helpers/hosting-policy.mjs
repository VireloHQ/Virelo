export async function startWebHosting(page) {
  await page.getByRole('button',{name:'Start hosting',exact:true}).click();
  const choose=page.getByRole('button',{name:'Continue in browser',exact:true});
  const accept=page.getByRole('button',{name:'Agree and start hosting',exact:true});
  const live=page.getByText('Hosting via WebRTC',{exact:true});
  await choose.or(accept).or(live).first().waitFor();
  if (await choose.isVisible()) await choose.click();
  await accept.or(live).first().waitFor();
  if (await accept.isVisible()) {
    await page.getByRole('checkbox',{name:'I agree to the Web sharing terms',exact:true}).check();
    await accept.click();
  }
  await live.waitFor();
}
