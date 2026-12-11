// LOCAL FIXTURE ONLY. No hosted endpoints, no production credentials.
import { spawn, spawnSync } from "node:child_process"
import { readFileSync, existsSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { join } from "node:path"
import { createServer } from "node:http"
import { createServer as createTcpServer } from "node:net"
import { randomUUID, randomBytes } from "node:crypto"
import { createClient } from "@supabase/supabase-js"

const root=fileURLToPath(new URL("../../",import.meta.url))
const project="manual-print-side-local-20261211"
const dbName="supabase_db_"+project
const gatewayName="supabase_kong_"+project
const appHost="localhost"
const appOrigin="http://"+appHost+":3311"
const parentOrigin="http://127.0.0.1:3312"
const checks=[]
let app, server, phase="local configuration"
function assert(condition,message) { if(!condition) throw new Error(message) }
function pass(name) { checks.push(name); process.stdout.write("PASS "+name+"\n") }
function loopback(url,protocol) {
  const u=new URL(url)
  assert(u.protocol===protocol && ["127.0.0.1","localhost"].includes(u.hostname),"Non-loopback endpoint rejected")
  return u
}
function command(args,input) {
  const r=spawnSync("docker",args,{input,encoding:"utf8",windowsHide:true,maxBuffer:8*1024*1024})
  if(r.status!==0) throw new Error("Dedicated local Docker command failed")
  return r.stdout.trim()
}
function verifyDockerContext() {
  assert(!process.env.DOCKER_HOST && !process.env.DOCKER_TLS_VERIFY,"Custom Docker endpoint rejected")
  const current=command(["context","show"])
  const contexts=JSON.parse(command(["context","inspect",current]))
  const host=contexts[0]?.Endpoints?.docker?.Host??""
  assert(host.startsWith("npipe://") || host.startsWith("unix://"),"Remote Docker context rejected")
}
async function requireFreePort(port,host="127.0.0.1") {
  const probe=createTcpServer()
  await new Promise((resolve,reject)=>{
    probe.once("error",()=>reject(new Error("Local port "+port+" is already in use")))
    probe.listen({host,port,exclusive:true},()=>probe.close(resolve))
  })
}
function verifyContainer(name,port) {
  const x=JSON.parse(command(["inspect",name]))[0]
  assert(x.Name==="/"+name && x.State?.Running===true,"Wrong or stopped Docker container")
  const ports=Object.values(x.NetworkSettings?.Ports??{}).flat().filter(Boolean)
  assert(ports.some(p=>Number(p.HostPort)===port),"Local Docker port mismatch")
}
function sql(source) {
  return command(["exec","-i",dbName,"psql","-X","-U","postgres","-d","postgres","-qAt","-v","ON_ERROR_STOP=1"],source)
}
function quote(s) { return "'"+String(s).replaceAll("'","''")+"'" }
function read(path){ return readFileSync(join(root,path),"utf8") }
function sleep(ms){ return new Promise(r=>setTimeout(r,ms)) }
function newClient(url,key){return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})}
function cookieFrom(response) {
  const c=response.headers.get("set-cookie")??""
  const m=c.match(/(?:^|,\s*)(ps_erp_access_token=[^;,]+)/)
  assert(m,"ERP session cookie missing")
  return m[1]
}

try {
  assert(process.argv[2]==="LOCAL_ONLY_MANUAL_PRINT_SIDE","Explicit local-only confirmation required")
  assert(existsSync(join(root,"node_modules","next","dist","bin","next")),"Install repository dependencies first")
  // Supabase CLI status JSON must be piped from the NEW, dedicated local project.
  // Do not print its contents: it contains local-only credentials.
  const status=JSON.parse(readFileSync(0,"utf8").replace(/^\uFEFF/,""))
  const api=loopback(status.API_URL??status.api_url,"http:")
  const db=loopback(status.DB_URL??status.db_url,"postgresql:")
  const publicKey=status.ANON_KEY??status.PUBLISHABLE_KEY
  const adminKey=status.SERVICE_ROLE_KEY??status.SECRET_KEY
  assert(typeof publicKey==="string" && typeof adminKey==="string" && publicKey!==adminKey,"Missing local keys")
  assert(api.port && db.port && api.pathname==="/" && !api.username && !api.password,"Invalid local endpoint")
  verifyDockerContext()
  await requireFreePort(3311,appHost)
  await requireFreePort(3312)
  verifyContainer(dbName,Number(db.port))
  verifyContainer(gatewayName,Number(api.port))
  const localApi="http://127.0.0.1:"+api.port
  pass("dedicated local DB and gateway")
  phase="fresh fixture schema"
  const browserOnly=process.argv.includes("--browser-only")
  assert(!(browserOnly && process.argv.includes("--http-only")),"Conflicting run modes")
  const resume=process.argv.includes("--resume-empty-fixture")
  assert(!resume,"Use a fresh dedicated side-extension fixture; resume disabled")
  if(browserOnly){
    assert(sql("SELECT to_regclass('public.manual_print_local_fixture_marker') IS NOT NULL;")==="t","Existing dedicated local fixture required")
    assert(sql("SELECT count(*) FROM public.manual_print_local_fixture_marker;")==="1","Fixture marker missing")
    assert(sql("SELECT to_regprocedure('public.manage_manual_print_job(text,uuid,timestamp with time zone,jsonb)') IS NOT NULL;")==="t","Manual job RPC missing")
    assert(sql("SELECT count(*) FROM public.projects_legacy WHERE order_code IN ('99999999999901','99999999999902');")==="3","Synthetic order fixtures missing")
    assert(sql("SELECT count(*) FROM public.users WHERE name IS DISTINCT FROM 'LOCAL TEST ONLY' OR email IS NULL OR email NOT LIKE 'manual-print-%@example.invalid';")==="0","Non-fixture employee found")
    assert(sql("SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='print_items' AND column_name='manual_side');")==="t","Print side migration missing")
    pass("existing dedicated side fixture preserved; no schema changes or job writes")
  }else if(resume){
    assert(sql("SELECT to_regclass('public.manual_print_local_fixture_marker') IS NOT NULL;")==="t","Existing dedicated fixture marker required")
    assert(sql("SELECT count(*) FROM public.manual_print_local_fixture_marker;")==="1","Fixture marker missing")
    assert(sql("SELECT (SELECT count(*) FROM public.print_items)+(SELECT count(*) FROM public.print_units)+(SELECT count(*) FROM public.schedule_blocks)+(SELECT count(*) FROM public.print_item_details)+(SELECT count(*) FROM public.print_schedule_mq);")==="0","Fixture contains job data; refusing to resume or erase it")
    assert(sql("SELECT count(*) FROM public.users WHERE name IS DISTINCT FROM 'LOCAL TEST ONLY' OR email IS NULL OR email NOT LIKE 'manual-print-%@example.invalid';")==="0","Non-fixture employee found")
    assert(sql("SELECT count(*) FROM public.projects_legacy WHERE project_code='TEST-LOCAL-MANUAL' AND order_code='99999999999901';")==="1" && sql("SELECT count(*) FROM public.projects_legacy;")==="1","Unexpected legacy project data")
    assert(sql("SELECT to_regprocedure('public.manage_manual_print_job(text,uuid,timestamp with time zone,jsonb)') IS NOT NULL;")==="t","Manual job RPC missing")
    pass("existing empty synthetic fixture verified; no schema overwrite")
  }else{
    assert(sql("SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('manual_print_local_fixture_marker','users','machines','print_items','schedule_blocks');")==="0","Local database is not fresh; refusing to overwrite")
    sql(read("scripts/manual-print-local/fixture-base.sql"))
    sql(read("supabase/sql/print_schedule_mq.sql"))
    sql(read("supabase/sql/manual_print_jobs.sql"))
    sql(read("supabase/sql/manual_print_order_side.sql"))
    sql(read("scripts/manual-print-local/fixture-order-lookup.sql"))
  }
  sql("NOTIFY pgrst, 'reload schema';")
  assert(sql("SELECT count(*) FROM public.machines WHERE is_active;")==="9","Machine seed incomplete")
  assert(sql("SELECT count(*) FROM public.manual_print_local_fixture_marker;")==="1","Fixture marker missing")
  pass("schema and nine synthetic machine records")
  phase="real local authentication"
  const admin=newClient(localApi,adminKey)
  const suffix=randomUUID().slice(0,8)
  const email="manual-print-"+suffix+"@example.invalid"
  const password=randomBytes(24).toString("base64url")+"!aA9"
  const created=await admin.auth.admin.createUser({email,password,email_confirm:true})
  assert(!created.error && created.data?.user?.id,"Local test account creation failed")
  const id=created.data.user.id
  assert(/^[0-9a-f-]{36}$/.test(id),"Unexpected local user ID")
  sql("INSERT INTO public.users(name,email,auth_user_id,is_active) VALUES('LOCAL TEST ONLY',"+quote(email)+","+quote(id)+"::uuid,true);")
  const client=newClient(localApi,publicKey)
  const login=await client.auth.signInWithPassword({email,password})
  assert(!login.error && login.data?.session?.access_token,"Real local sign-in failed")
  const token=login.data.session.access_token
  const user=await client.auth.getUser(token)
  assert(!user.error && user.data.user?.id===id,"Auth user verification failed")
  let permitted=false
  for(let i=0;i<20;i++){const r=await client.rpc("check_printing_schedule_access");if(!r.error&&r.data===true){permitted=true;break}await sleep(500)}
  assert(permitted,"ERP employee session RPC rejected real Auth session")
  pass("real local Auth and ERP session RPC")
  phase="Next.js local preview"
  // Force the application's existing configuration to the verified local gateway.
  const env={...process.env,NEXT_PUBLIC_SUPABASE_URL:localApi,NEXT_PUBLIC_SUPABASE_ANON_KEY:publicKey,NEXT_PUBLIC_ERP_ORIGIN:parentOrigin,NODE_ENV:"development"}
  // Never allow a remote service credential to be inherited by this test process.
  for(const k of Object.keys(env)) if(/SUPABASE.*(?:SERVICE_ROLE|SECRET|DB_PASSWORD|ACCESS_TOKEN)/i.test(k)) delete env[k]
  delete env.NODE_OPTIONS
  app=spawn(process.execPath,[join(root,"node_modules","next","dist","bin","next"),"dev","--hostname",appHost,"--port","3311"],{cwd:root,env,stdio:["ignore","ignore","ignore"],windowsHide:true})
  let ready=false
  for(let i=0;i<90;i++){
    assert(app.exitCode===null,"Next dev exited; check port 3311/dependencies")
    try {const r=await fetch(appOrigin+"/api/schedule/auth/session",{signal:AbortSignal.timeout(1500)}); if(r.ok){const j=await r.json();if(j.authenticated===false){ready=true;break}}}catch{}
    await sleep(1000)
  }
  assert(ready,"Local Next server did not start")
  if(!browserOnly){
  const headers={"Content-Type":"application/json",Origin:appOrigin}
  let cookie=""
  async function call(path,{method="GET",body,auth=true,origin=appOrigin}={}) {
    const r=await fetch(appOrigin+path,{method,headers:{...headers,Origin:origin,...(auth&&cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(30000)})
    const data=await r.json().catch(()=>null)
    return {status:r.status,data,response:r}
  }
  const rpc=(action,itemId,payload,expectedUpdatedAt)=>call("/api/schedule/manual-jobs",{method:"POST",body:{action,itemId,payload,expectedUpdatedAt}})
  const success=(r,label)=>{assert(r.status===200&&r.data?.success===true,label+" failed (HTTP "+r.status+")");return r.data.data}
  const anonymousProbe={action:"create",itemId:randomUUID(),payload:{kind:"色校",name:"TEST ONLY unauthorized probe",paid:false}}
  const invalid=await call("/api/schedule/manual-jobs",{method:"POST",auth:false,body:anonymousProbe})
  const csrf=await call("/api/schedule/manual-jobs",{method:"POST",auth:false,origin:"http://127.0.0.1:9999",body:anonymousProbe})
  process.stdout.write("HTTP anonymous="+invalid.status+" cross_origin="+csrf.status+"\n")
  assert(sql("SELECT count(*) FROM public.print_items;")==="0","Unauthorized request created an item")
  assert(invalid.status===401 && invalid.data?.success===false,"Anonymous rejection expected 401 (actual HTTP "+invalid.status+")")
  assert(csrf.status===403 && csrf.data?.success===false,"Cross-origin rejection expected 403 (actual HTTP "+csrf.status+")")
  const session=await call("/api/schedule/auth/session",{method:"POST",auth:false,body:{accessToken:token}})
  assert(session.status===200 && session.data?.authenticated===true,"Real session handoff failed (HTTP "+session.status+")")
  cookie=cookieFrom(session.response)
  pass("anonymous / cross-origin rejection and actual HTTP session handoff")
  phase="manual jobs API and weekly view"
  const today=new Date().toISOString().slice(0,10)
  async function weekly(){
    const r=await call("/api/schedule/weekly?date="+today)
    assert(r.status===200&&r.data?.manualJobsAvailable===true,"Manual weekly data unavailable (HTTP "+r.status+")")
    return r.data
  }
  const getRows=w=>[...(w.unassignedBlocks??[]),...Object.values(w.cells??{}).flatMap(x=>x.blocks??[])]
  const row=async id=>getRows(await weekly()).find(b=>b.print_item_id===id)
  const w=await weekly()
  assert(new Set(w.machineRows.map(m=>m.machine_id)).size===9 && w.machineRows.length===13,"Machine list mismatch")
  const jet=w.machineRows.find(m=>m.machine_name==="Jet Press 750S")
  const pod=w.machineRows.find(m=>m.machine_name==="POD PC1120S")
  assert(jet&&pod,"JET/POD missing")
  const a=randomUUID(),b=randomUUID(),bad=randomUUID()
  const unpaid={kind:"色校",name:"TEST ONLY 無償色校 "+suffix,count:10,minutes:30,paid:false,machine_id:jet.machine_id,date:today,shift:"day"}
  const first=success(await rpc("create",a,unpaid),"assigned create")
  const duplicate=success(await rpc("create",a,unpaid),"retry")
  assert(duplicate.replayed===true,"Duplicate retry was not recognized")
  let ar=await row(a)
  assert(ar?.manual_kind==="色校"&&ar?.order_number===null&&ar?.machine_id===jet.machine_id&&ar?.mq_is_first!==true,"Unpaid assigned row incorrect")
  const badShift=await rpc("create",bad,{...unpaid,shift:"night"})
  assert(badShift.status===400,"Unavailable night shift accepted")
  const denyMq=await call("/api/schedule/mq",{method:"PATCH",body:{key:"item:"+a,amount:100}})
  assert(denyMq.status===500&&denyMq.data?.success===false,"Unpaid manual MQ rejection not verified (HTTP "+denyMq.status+")")
  pass("direct assignment / idempotency / invalid shift / unpaid MQ")
  const paid={kind:"束見本",name:"TEST ONLY 有償束見本 "+suffix,paid:true,count:2}
  const second=success(await rpc("create",b,paid),"unassigned create")
  let br=await row(b)
  assert(br?.block_status==="unassigned"&&br?.machine_id===null,"Unassigned row incorrect")
  success(await call("/api/schedule/block/"+second.block_id,{method:"PATCH",body:{machine_id:pod.machine_id,scheduled_date:today,shift_category:"day",status:"assigned"}}),"drag-equivalent assignment")
  br=await row(b)
  assert(br?.machine_id===pod.machine_id&&br?.mq_is_first===true,"Paid assigned MQ key missing")
  success(await call("/api/schedule/mq",{method:"PATCH",body:{key:"item:"+b,amount:500}}),"paid MQ write")
  br=await row(b)
  assert(br?.mq_amount===500,"Paid MQ value not persisted")
  const search=await call("/api/schedule/search?q="+encodeURIComponent("手動")+"&scope=all")
  assert(search.status===200&&search.data?.results?.some(x=>x.block_id===second.block_id),"Manual cross-week search missing")
  pass("unassigned registration / existing assignment API / paid MQ / search")
  const old=ar.print_item_updated_at
  const edit=success(await rpc("edit",a,{kind:"色校",name:unpaid.name+" 編集",count:12,paid:false},old),"edit")
  const stale=await rpc("edit",a,{kind:"色校",name:"stale",paid:false},old)
  assert(stale.status===409,"Stale edit accepted")
  ar=await row(a)
  assert(ar?.print_count===12&&ar?.machine_id===jet.machine_id,"Edit failed or changed assignment")
  const generic=await call("/api/schedule/block/"+first.block_id+"/cancel",{method:"PATCH"})
  assert(generic.status===500&&generic.data?.success===false,"Generic cancellation rejection not verified (HTTP "+generic.status+")")
  success(await rpc("cancel",a,{},edit.updated_at),"dedicated cancel")
  assert(!(await row(a)),"Canceled job visible")
  pass("edit / stale rejection / dedicated cancellation")
  success(await call("/api/schedule/block/"+second.block_id+"/work-time",{method:"PATCH",body:{action:"start"}}),"work start")
  success(await call("/api/schedule/block/"+second.block_id+"/work-time",{method:"PATCH",body:{action:"stop"}}),"work stop")
  br=await row(b)
  assert(br?.printing_completed===true&&br?.actual_end_at,"Work completion not persisted")
  success(await rpc("link",b,{linked_order:"99999999999901"},br.print_item_updated_at),"completed order link")
  br=await row(b)
  assert(br?.manual_linked_order_number==="99999999999901"&&br?.mq_is_first!==true&&br?.printing_completed===true,"Order link did not suppress MQ or altered work")
  pass("work time / completed order linking / MQ double-count exclusion")
  phase="additional order lookup and print-side API"
  const order="99999999999901"
  const unauthLookup=await call("/api/schedule/manual-jobs?order="+order,{auth:false})
  assert(unauthLookup.status===401,"Anonymous lookup not rejected")
  const lookup=await call("/api/schedule/manual-jobs?order="+order)
  assert(lookup.status===200&&lookup.data?.candidates?.length===1&&lookup.data.candidates[0].name==="TEST ONLY formal order"&&lookup.data.candidates[0].customer==="TEST ONLY customer","Exact lookup failed (HTTP "+lookup.status+")")
  const multiple=await call("/api/schedule/manual-jobs?order=99999999999902")
  assert(multiple.status===200&&multiple.data?.candidates?.length===2,"Multiple project candidates missing (HTTP "+multiple.status+")")
  const missing=await call("/api/schedule/manual-jobs?order=99999999999999")
  assert(missing.status===404,"Unknown lookup was not rejected")
  const malformed=await call("/api/schedule/manual-jobs?order=ABC")
  assert(malformed.status===400,"Malformed lookup was not rejected")
  pass("authenticated exact lookup / multiple candidates / unknown and invalid order")
  const frontId=randomUUID(),backId=randomUUID(),overId=randomUUID(),invalidId=randomUUID()
  const baseSide={name:"TEST ONLY extra process",linked_order:order,paid:true,count:10}
  const frontJob=success(await rpc("create",frontId,{...baseSide,kind:"片面印刷",side:"front"}),"front print")
  await sleep(30)
  success(await rpc("create",backId,{...baseSide,kind:"片面印刷",side:"back"}),"back print")
  await sleep(30)
  success(await rpc("create",overId,{...baseSide,kind:"刷り込み"}),"overprint")
  const all=await weekly()
  assert(all.unassignedBlocks.slice(0,3).map(x=>x.print_item_id).join(",")===[overId,backId,frontId].join(","),"Newest-first order failed")
  for(const [id,side] of [[frontId,"front"],[backId,"back"],[overId,null]]){
    const x=await row(id)
    assert(x?.manual_linked_order_number===order && x?.manual_side===side && x?.order_number===null && x?.manual_mq_enabled===false,"Linked manual row or side invalid")
  }
  const invalidSide=await rpc("create",invalidId,{...baseSide,kind:"片面印刷"})
  assert(invalidSide.status===400,"Missing print side accepted")
  const invalidOrder=await rpc("create",invalidId,{...baseSide,kind:"刷り込み",linked_order:"99999999999999"})
  assert(invalidOrder.status===400,"Unknown linked order accepted")
  const machine=w.machineRows.find(m=>m.machine_name==="10号機"&&m.shift_category==="day")
  assert(machine,"10 machine missing")
  success(await call("/api/schedule/block/"+frontJob.block_id,{method:"PATCH",body:{machine_id:machine.machine_id,scheduled_date:today,shift_category:"day",status:"assigned"}}),"linked job assignment")
  const linkedRow=await row(frontId)
  assert(linkedRow?.machine_id===machine.machine_id&&linkedRow?.mq_is_first!==true,"Linked assigned job counted in MQ")
  const denyLinked=await call("/api/schedule/mq",{method:"PATCH",body:{key:"item:"+frontId,amount:500}})
  assert(denyLinked.status===500&&denyLinked.data?.success===false,"Linked MQ write rejection not verified")
  const orderSearch=await call("/api/schedule/search?q="+order+"&scope=all")
  assert(orderSearch.status===200&&orderSearch.data?.results?.some(x=>x.block_id===frontJob.block_id&&x.manual_linked_order_number===order),"Linked order search missing")
  pass("front / back / overprint / newest first / 10 machine / linked MQ / order search")
  phase="session revocation"
  const logout=await call("/api/schedule/auth/session",{method:"DELETE"})
  assert(logout.status===200&&logout.data?.authenticated===false,"App logout failed")
  cookie=""
  const after=await call("/api/schedule/manual-jobs",{method:"POST",body:{}})
  assert(after.status===401,"Write without cookie accepted after logout")
  const signout=await client.auth.signOut({scope:"local"})
  assert(!signout.error,"Local sign-out failed")
  const oldSession=await call("/api/schedule/auth/session",{method:"POST",auth:false,body:{accessToken:token}})
  assert(oldSession.status===401||oldSession.status===403,"Revoked real session accepted")
  pass("cookie deletion and revoked Auth session rejected")
  process.stdout.write(JSON.stringify({mode:"LOCAL_ORDER_SIDE_HTTP_VERIFIED",checks:checks.length,cloud_writes:0,production_changes:0})+"\n")
  if(process.argv.includes("--http-only")){
    app?.kill()
    process.exit(0)
  }
  }else{
    process.stdout.write(JSON.stringify({mode:"LOCAL_ORDER_SIDE_BROWSER_RESUME",cloud_writes:0,production_changes:0,job_writes:0})+"\n")
  }
  // Start a separate local-only ERP opener for the remaining manual browser check.
  phase="local browser opener"
  const browserLogin=browserOnly ? login : await client.auth.signInWithPassword({email,password})
  assert(!browserLogin.error&&browserLogin.data?.session?.access_token,"Browser test sign-in failed")
  let browserToken=browserLogin.data.session.access_token
  const html="<!doctype html><meta charset=utf-8><title>LOCAL TEST ONLY</title><h1>手動印刷案件・ローカル試験専用</h1><p>本番ERPとは接続しません。架空の社員・案件だけを使用します。</p><button id=open>印刷スケジュールを開く</button> <button id=logout>テストログアウト</button><p id=status></p><script>let child; let token="+JSON.stringify(browserToken)+"; const target="+JSON.stringify(appOrigin)+"; document.querySelector('#open').onclick=()=>{child=window.open(target+'/schedule','manual_print_local');}; window.addEventListener('message',e=>{if(e.origin!==target||e.source!==child||typeof e.data?.nonce!=='string')return; if(!token){child.postMessage({type:'printing-schedule:auth-error',nonce:e.data.nonce,message:'no-session'},target);return;} if(e.data.type==='printing-schedule:auth-request')child.postMessage({type:'printing-schedule:auth-response',nonce:e.data.nonce,accessToken:token},target);if(e.data.type==='printing-schedule:auth-check')child.postMessage({type:'printing-schedule:auth-status',nonce:e.data.nonce},target);}); document.querySelector('#logout').onclick=async()=>{const r=await fetch('/logout',{method:'POST'});if(r.ok){token='';if(child)child.postMessage({type:'printing-schedule:auth-revoked'},target);document.querySelector('#status').textContent='ログアウト済み';}};</script>"
  server=createServer(async(req,res)=>{
    if(req.headers.host!=="127.0.0.1:3312"){res.writeHead(403);res.end();return}
    res.setHeader("Cache-Control","no-store")
    res.setHeader("Referrer-Policy","no-referrer")
    if(req.method==="GET"&&new URL(req.url,parentOrigin).pathname==="/"&&browserToken){res.setHeader("Content-Type","text/html; charset=utf-8");res.end(html);return}
    if(req.method==="POST"&&req.url==="/logout"&&req.headers.origin===parentOrigin){const r=await client.auth.signOut({scope:"local"});if(!r.error)browserToken="";res.writeHead(r.error?500:200);res.end();return}
    res.writeHead(404);res.end()
  })
  await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(3312,"127.0.0.1",resolve)})
  process.stdout.write("BROWSER TEST ONLY: "+parentOrigin+"/\nPress Ctrl+C when finished. No hosted services are connected.\n")
  process.on("SIGINT",()=>{server?.close();app?.kill();process.exit(0)})
  process.on("SIGTERM",()=>{server?.close();app?.kill();process.exit(0)})
} catch(e) {
  // Never echo CLI status, credentials, JWT, response bodies or database error payloads.
  // The script's assertions use static diagnostic messages; do not print remote/SDK exception bodies.
  const message=e instanceof Error?e.message:"unknown error"
  const scrubbed=message.replace(/https?:\/\/\S+/g,"[URL]").replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g,"[JWT]").replace(/sb_(?:secret|publishable)_[A-Za-z0-9_-]+/g,"[KEY]")
  console.error("STOP at "+phase+": "+scrubbed.slice(0,240))
  server?.close()
  app?.kill()
  process.exitCode=1
}
