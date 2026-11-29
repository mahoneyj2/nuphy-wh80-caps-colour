// Offline unit test of the redacted browser reference.
// Usage: node tests/test_browser_reference.cjs /path/to/unmodified-v123.bin
// A real vendor binary is supplied locally by the tester, never committed.
const assert = require("node:assert/strict");
const vm = require("node:vm"), fs = require("node:fs"), path = require("node:path");
const {webcrypto, createHash} = require("node:crypto");
const root = path.resolve(__dirname, "..");
const manifest = JSON.parse(fs.readFileSync(path.join(root,"reference/wh80-v123-caps-red.v1.json"),"utf8"));
const sha = b => createHash("sha256").update(b).digest("hex");
if (!process.argv[2]) {
  console.error("Usage: node tests/test_browser_reference.cjs /path/to/unmodified-v123.bin");
  process.exit(2);
}
const stock = fs.readFileSync(process.argv[2]);
assert.equal(sha(stock), manifest.stock.sha256, "Supply the exact V123 stock image.");
const cfg = Array.from({length:3}, (_, i) => {
  const p = Object.fromEntries("adfhkmnrt".split("").map(k => [k, btoa("synthetic-"+i+"-"+k)]));
  p.p="11"; p.v=btoa("123");
  p.c=btoa(JSON.stringify(Object.fromEntries(Object.entries(p).map(([k,v]) => [k,sha(v)]))));
  return p;
});
const digest=sha(JSON.stringify(cfg.map(p=>"adfhkmnrt".split("").map(k=>p[k]))));
const source=fs.readFileSync(path.join(root,"reference/wh80_v123_installer.template.js"),"utf8");
assert(source.includes("__VERIFIED_CONFIG_FINGERPRINT__"));
const script=source.replace("__VERIFIED_CONFIG_FINGERPRINT__",digest);
const metadata={versionNumber:"123",sha256:manifest.stock.sha256,firmwareFileUrl:manifest.stock.archive_url,e2Prom:false};

function setup({confirmation="FLASH WH80 V123 RED", badMeta=false, config=cfg, badStock=false, badBundle=false}={}) {
  let writes=0, dialogs=0, sent;
  const api={getDeviceInfo:()=>({deviceType:11,vendorId:0x19f5,productId:0xa011}),
    getFirmwareInfo:()=>({success:true,version:"123"}), exportConfig:()=>({success:true,data:{cfg:config}}),
    enterIap:()=>{throw Error("Read-only stage must never invoke enterIap")}};
  class Updater {
    constructor(boot=0x8a04){this.rfFlag=0;this.upgraderDevice={vendorId:0x19f5,productId:boot}}
    async downloadFirmware(){const data=Uint8Array.from(stock);if(badStock)data[0]^=1;return data}
    async performFirmwareUpgrade(type,bytes,progress,erase){writes++;sent={type,hash:sha(bytes),erase};return {success:true}}
  }
  const ctx={loadFirmware:async(type,meta,a)=>{assert.equal(type,11);assert.equal(a,api);assert.equal(meta.e2Prom,false);dialogs++},
    loadLatestVersionToBootDevice(){},updateMultipleFirmwaresToLatest(){},setCurrentUpgrader(){}};
  const mods={24968:{f6:Updater,ui:{WH80:11}},39006:{po:()=>badMeta?{...metadata,e2Prom:true}:metadata}};
  const window={keyboardApi:api,webpackChunkNuPhyIO:{push([ids,modules,callback]){callback(id=>mods[id])}}};
  const fiber={child:{memoizedProps:{value:ctx}}};
  const document={scripts:[{src:"https://drive.nuphy.io/static/js/"+(badBundle?"different.js":"main.b3fb29e0.js")}],
    getElementById:()=>({"__reactContainer$test":{stateNode:{current:fiber}}})};
  vm.runInNewContext(script,{window,document,location:{origin:"https://drive.nuphy.io"},crypto:webcrypto,
    Uint8Array,TextEncoder,atob,console:{log:()=>{}},prompt:()=>confirmation});
  return {helper:window.wh80CapsRed,Updater,get writes(){return writes},get dialogs(){return dialogs},get sent(){return sent}};
}

(async()=>{
  let s=setup();
  assert.equal((await s.helper.prepare()).ready,true);
  assert.equal(s.writes,0);assert.equal(s.dialogs,0);
  await s.helper.start(); assert.equal(s.dialogs,1);assert.equal(s.writes,0);
  await assert.rejects(new s.Updater(0x8a05).performFirmwareUpgrade(11,Uint8Array.from(stock),()=>{},false),/bootloader/);
  await assert.rejects(new s.Updater().performFirmwareUpgrade(11,Uint8Array.from(stock),()=>{},true),/EEPROM/);
  await assert.rejects(new s.Updater().performFirmwareUpgrade(12,Uint8Array.from(stock),()=>{},false),/target/);
  assert.equal(s.writes,0);
  assert.equal((await new s.Updater().performFirmwareUpgrade(11,Uint8Array.from(stock),()=>{},false)).success,true);
  assert.equal(s.writes,1);assert.equal(s.sent.erase,false);assert.equal(s.sent.hash,manifest.patch.patched_sha256);
  await assert.rejects(new s.Updater().performFirmwareUpgrade(11,Uint8Array.from(stock),()=>{},false),/already used/);
  s=setup({confirmation:null});await s.helper.prepare();await s.helper.start();assert.equal(s.dialogs,0);assert.equal(s.writes,0);
  s=setup({badMeta:true});await assert.rejects(s.helper.prepare(),/metadata differs/);assert.equal(s.writes,0);
  s=setup({badStock:true});await assert.rejects(s.helper.prepare(),/hash\/size mismatch/);assert.equal(s.writes,0);
  const altered=structuredClone(cfg);altered[0].f=btoa("different");
  s=setup({config:altered});await assert.rejects(s.helper.prepare(),/checksum failed/);assert.equal(s.writes,0);
  const changed=structuredClone(cfg);changed[0].f=btoa("different");
  const cs=JSON.parse(atob(changed[0].c));cs.f=sha(changed[0].f);changed[0].c=btoa(JSON.stringify(cs));
  s=setup({config:changed});await assert.rejects(s.helper.prepare(),/settings differ/);assert.equal(s.writes,0);
  assert.throws(()=>setup({badBundle:true}),/bundle changed/);
  console.log("PASS: read-only verification, pinned hashes, exact patched image, mocked dialog, cancellation, wrong USB ID/type, EEPROM-erase refusal, wrong bundle, corrupted stock/config, changed settings, one-shot guard.");
})().catch(e=>{console.error(e);process.exitCode=1});
