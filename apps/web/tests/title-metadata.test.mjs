import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/metadata.mjs';
import { exactTitleMatch, searchTitleMetadata, TitleSearchError } from '../web/src/title-metadata.ts';

const base='https://app.example';
const token='test-secret-do-not-echo';
const permit={limit:async()=>({success:true})};
const env={TMDB_READ_TOKEN:token,METADATA_CLIENT_LIMIT:permit,METADATA_LOCATION_LIMIT:permit};
const post=(route, data,origin=base)=>new Request(base+'/api/metadata/'+route,{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json','CF-Connecting-IP':'203.0.113.10'},body:JSON.stringify(data)
});

test('only a valid same-origin metadata action can send a call upstream',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>assert.fail('unexpected upstream call'));
  const settings={query:'Public movie',locale:'ja'};
  for (const [request,bindings,status] of [
    [post('search',settings,'https://other.example'),env,403],
    [new Request(base+'/api/metadata/search'),env,405],
    [post('search',settings),{},503],
    [post('search',{...settings,filename:'private.mp4'}),env,400],
    [post('search',{query:'x'.repeat(1100),locale:'ja'}),env,400],
    [post('search',{query:'x'.repeat(101),locale:'ja'}),env,400],
    [post('search',{...settings,locale:'unsupported'}),env,400],
    [post('poster',{path:'https://other.example/private.png'}),env,400],
    [post('poster',{path:'/../private.png'}),env,400],
    [post('poster',{path:'/file.svg'}),env,400],
    [post('search',settings),{...env,METADATA_CLIENT_LIMIT:{limit:async()=>({success:false})}},429],
    [post('search',settings),{...env,METADATA_LOCATION_LIMIT:{limit:async()=>({success:false})}},429],
  ]) assert.equal((await worker.fetch(request,bindings)).status,status);
  assert.equal(fetch.mock.callCount(),0);
  assert.deepEqual(await (await worker.fetch(post('search',settings),{})).json(),{error:'not-configured'});
  const response=await worker.fetch(new Request(base+'/title/42'),{ASSETS:{fetch:async req=>new Response(new URL(req.url).pathname)}});
  assert.equal(await response.text(),'/title/42','static route handled by Assets');
});

test('search returns bounded movie and TV fields without exposing the key',async t=>{
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url.origin,'https://api.themoviedb.org');
    assert.equal(url.pathname,'/3/search/multi');
    assert.deepEqual(Object.fromEntries(url.searchParams),{query:'Public movie',language:'ja-JP',include_adult:'false'});
    assert.equal(options.headers.Authorization,'Bearer '+token);
    assert.equal(options.redirect,'manual');
    return Response.json({results:[
      {id:8,title:'Example',media_type:'movie',release_date:'2024-02-04',overview:'A story',poster_path:'/cover.jpg'},
      {id:6,name:'Series',media_type:'tv',first_air_date:'2019-12-24',poster_path:'//bad.example/cover.jpg'},
      {id:1,name:'Person',media_type:'person'},
      {id:2,title:'Adult',media_type:'movie',adult:true},
      {id:3,title:'<unsafe>',media_type:'movie',poster_path:'/cover.svg',overview:'a'.repeat(2000)},
    ]});
  });
  const response=await worker.fetch(post('search',{query:' Public movie ',locale:'ja'}),env);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
  const body=await response.text();
  assert.ok(!body.includes(token));
  const {results}=JSON.parse(body);
  assert.deepEqual(results[0],{id:8,kind:'movie',title:'Example',overview:'A story',year:2024,posterPath:'/cover.jpg'});
  assert.deepEqual(results[1],{id:6,kind:'tv',title:'Series',overview:'',year:2019,posterPath:null});
  assert.equal(results.length,3);
  assert.equal(results[2].overview.length,1800);
  assert.equal(results[2].posterPath,null);
});

test('provider redirects are rejected without forwarding the TMDB token',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url.origin,'https://api.themoviedb.org');
    assert.equal(options.redirect,'manual');
    return Response.redirect('https://other.example/redirected',302);
  });
  const response=await worker.fetch(post('search',{query:'Example',locale:'en'}),env);
  assert.equal(response.status,502);
  assert.deepEqual(await response.json(),{error:'provider'});
  assert.equal(fetch.mock.callCount(),1);
});

test('posters never carry the token; provider throttling and size limits are respected',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url.origin,'https://image.tmdb.org');
    assert.equal(url.pathname,'/t/p/w342/cover.webp');
    assert.equal(options.headers.Authorization,undefined);
    return new Response('blob',{headers:{'Content-Type':'image/webp'}});
  });
  const response=await worker.fetch(post('poster',{path:'/cover.webp'}),env);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('Content-Type'),'image/webp');
  assert.equal(await response.text(),'blob');
  fetch.mock.mockImplementation(async()=>new Response('',{status:429,headers:{'Retry-After':'4'}}));
  const busy=await worker.fetch(post('search',{query:'Example',locale:'en'}),env);
  assert.equal(busy.status,429);
  assert.equal(busy.headers.get('Retry-After'),'4');
  fetch.mock.mockImplementation(async()=>new Response('x'.repeat(260000+10000)));
  assert.equal((await worker.fetch(post('search',{query:'Example',locale:'en'}),env)).status,502);
  fetch.mock.mockImplementation(async()=>new Response('<svg/>',{headers:{'Content-Type':'image/svg+xml'}}));
  assert.equal((await worker.fetch(post('poster',{path:'/cover.webp'}),env)).status,502);
});

test('the browser sends only the prepared title and locale; honors throttling',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async (path, request)=>{
    assert.equal(path,'/api/metadata/search');
    assert.deepEqual(JSON.parse(request.body),{query:'Example',locale:'en'});
    assert.equal(request.credentials,'omit');
    return Response.json({results:[]});
  });
  assert.deepEqual(await searchTitleMetadata('Example','en',new AbortController().signal),[]);
  fetch.mock.mockImplementation(()=>Promise.resolve(new Response(null,{status:429,headers:{'retry-after':'4'}})));
  await assert.rejects(searchTitleMetadata('Example','en',new AbortController().signal),
    error=>error instanceof TitleSearchError && error.status===429 && error.retryAfter===4);
  fetch.mock.mockImplementation(()=>Promise.resolve(Response.json({error:'not-configured'},{status:503})));
  await assert.rejects(searchTitleMetadata('Example','en',new AbortController().signal),{status:503,notConfigured:true});
  fetch.mock.mockImplementation(()=>Promise.resolve(new Response('Temporarily down',{status:503})));
  await assert.rejects(searchTitleMetadata('Example','en',new AbortController().signal),{status:503,notConfigured:false});
});

test('automatic matching requires one exact title and the expected kind and release year',()=>{
  const first = {id:1,kind:'movie',title:'作品',originalTitle:'A Movie',year:2001};
  const remake = {...first,id:2,year:2021};
  const tv = {...first,id:3,kind:'tv'};
  const candidates = [first,remake,tv,{...first,id:4,originalTitle:'A Movie Story'}];
  const title = {query:'A-MOVIE',year:2001,kind:'movie'};
  assert.equal(exactTitleMatch(title,candidates),first);
  assert.equal(exactTitleMatch({...title,year:null},candidates),null);
  assert.equal(exactTitleMatch({...title,kind:'tv'},candidates),tv);
  assert.equal(exactTitleMatch({...title,query:'A'},candidates),null);
});
