'use strict';
const {chromium}=require('playwright');
const {io}=require('socket.io-client');
const assert=require('node:assert/strict');
const URL='http://127.0.0.1:3100';
const secret=process.env.BATTLESHIPS_HOST_KEY;
const fs=require('node:fs');
const path=require('node:path');
async function ack(sock,event,data){
 return await new Promise((resolve,reject)=>{
  sock.timeout(7000).emit(event,data,(err,res)=>{
   if(err)return reject(err);
   if(!res?.ok)return reject(new Error(event+': '+(res?.error||'Rejected')));
   resolve(res);
  });
 });
}
async function main(){
 assert(secret,'Temporary test HOST_KEY is required');
 let browser,host,hostState=null,pages=[];
 try{
  host=io(URL,{reconnection:false,transports:['websocket']});
  host.on('state',value=>{hostState=value});
  await new Promise((resolve,reject)=>{host.once('connect',resolve);host.once('connect_error',reject)});
  const roomCode=(await ack(host,'host:create-room',secret)).roomCode;
  await ack(host,'host:reset',null);
  await ack(host,'host:remove-all',null);
  browser=await chromium.launch({headless:true});
  const ctx=await browser.newContext({viewport:{width:1440,height:900}});
  // Game Master is an observer: fleet grids are hidden by default and may be revealed.
  const gmPage=await ctx.newPage();pages.push(gmPage);
  await gmPage.goto(URL+'/host.html?room='+roomCode,{waitUntil:'domcontentloaded'});
  await gmPage.locator('#key').fill(secret);
  await gmPage.locator('#open-room').click();
  await gmPage.locator('#dashboard').waitFor({state:'visible',timeout:8000});
  assert.equal(await gmPage.locator('#gm-room-code').innerText(),roomCode,'GM room code mismatch');
  assert.equal(await gmPage.locator('#copy-room-link').isVisible(),true,'Room invite link control missing');

  assert.equal(await gmPage.locator('#host-team-grids').isVisible(),false,'GM ship grids should start hidden');
  assert.equal(await gmPage.locator('#start').isVisible(),true,'Start control should remain visible');
  assert.equal(await gmPage.locator('#pause').isVisible(),true,'Pause control should remain visible');
  assert.equal(await gmPage.locator('#reset').isVisible(),true,'Reset control should remain visible');
  assert.equal(await gmPage.locator('#clear-disconnected').isVisible(),true,'Player cleanup should remain visible');
  assert.equal(await gmPage.locator('#host-player-form').count(),0,'GM player registration should be removed');
  assert.equal(await gmPage.locator('#battle-sound').getAttribute('aria-pressed'),'true','GM battle sound defaults to on');
  assert.equal(await gmPage.evaluate(()=>typeof window.BattleAudio?.observe),'function','GM battle audio runtime missing');

  await gmPage.locator('#toggle-team-grids').click();
  assert.equal(await gmPage.locator('#host-team-grids').isVisible(),true,'GM grids did not reveal');
  assert.equal(await gmPage.locator('#blue .cell').count(),100,'Blue grid should retain 100 squares');
  assert.equal(await gmPage.locator('#red .cell').count(),100,'Red grid should retain 100 squares');
  await gmPage.locator('#toggle-team-grids').click();
  assert.equal(await gmPage.locator('#host-team-grids').isVisible(),false,'GM grids did not hide');
  assert.equal(await gmPage.locator('#players').isVisible(),true,'GM player management disappeared after hiding grids');
  await gmPage.close();pages=[];
  console.log('PASS Chromium: GM toggles private fleet grids while start/stop and roster tools remain visible');
  for(const name of ['BrowserBlue1','BrowserRed1','BrowserBlue2','BrowserRed2']){
   const p=await ctx.newPage();pages.push(p);
   await p.goto(URL+'/?room='+roomCode,{waitUntil:'domcontentloaded'});
   await p.locator('#name').fill(name);
   await p.getByRole('button',{name:'JOIN ROOM'}).click();
   await p.locator('#dashboard').waitFor({state:'visible',timeout:8000});
  }
  // Radar must visibly rotate after joining, even before the Game Master starts battle.
  const sweep=pages[0].locator('.radar-sweep');
  await sweep.waitFor({state:'visible',timeout:8000});
  const before=await sweep.evaluate(el=>getComputedStyle(el).transform);
  await pages[0].waitForTimeout(300);
  const after=await sweep.evaluate(el=>getComputedStyle(el).transform);
  assert.notEqual(after,before,'Sonar beam must rotate while in the lobby');
  assert.equal(await sweep.evaluate(el=>getComputedStyle(el).animationPlayState),'running','Sonar must not be paused in lobby');
  console.log('PASS Chromium: radar beam rotates continuously before battle starts');
  await ack(host,'host:start',null);
  const blue1=pages[0],red1=pages[1],blue2=pages[2],red2=pages[3];
  for(const p of pages)await p.locator('#enemy button.cell[data-cell="0,0"]').waitFor({state:'visible'});
  assert.equal(await blue1.locator('#own button.cell').count(),100,'Blue own grid must have 100 cells');
  assert.equal(await red1.locator('#enemy button.cell').count(),100,'Red enemy grid must have 100 cells');
  console.log('PASS Chromium: both grids render exactly 100 squares');
  for(const page of [blue1,red1,blue2,red2]){
    assert.equal(await page.locator('#battle-sound').getAttribute('aria-pressed'),'true','Battle effects should default on for all players');
    assert.equal(await page.evaluate(()=>typeof window.BattleAudio?.observe),'function','Player battle-audio runtime missing');
  }
  await blue1.locator('#battle-sound').click();
  assert.equal(await blue1.locator('#battle-sound').getAttribute('aria-pressed'),'false','Player must be able to mute explosions and misses');
  await blue1.locator('#battle-sound').click();
  assert.equal(await blue1.locator('#battle-sound').getAttribute('aria-pressed'),'true','Player must be able to restore sound');
  assert.equal(await blue1.locator('#radar-sound').getAttribute('aria-pressed'),'false','Battle sounds must be independent of sonar sounds');
  console.log('PASS Chromium: battle effects enabled for both teams, independent toggle and Game Master control');

  assert.equal(await blue1.locator('.radar-sweep').count(),1,'Animated radar sweep element missing');
  assert.equal(await blue1.locator('#radar-points').count(),1,'Radar contact layer missing');
  assert.equal(await blue1.locator('#radar-pings').count(),1,'Sonar echo layer missing');
  assert.equal(await blue1.locator('#radar-sound').getAttribute('aria-pressed'),'false','Sonar audio must be opt-in');
  assert.equal(await blue1.locator('#radar-audio-status').innerText(),'SOUND OFF','Sonar should start muted');
  assert.equal(await blue1.locator('.radar-sweep').evaluate(el=>getComputedStyle(el).animationDuration),'4.5s','Radar period should be 4.5 seconds');
  await blue1.locator('#radar-pings .sonar-echo').waitFor({state:'attached',timeout:9000});
  assert.equal(await blue1.locator('#radar-pings .sonar-echo').count(),1,'Sonar should have a single live ripple');
  assert.equal(await blue1.locator('#chat-form').count(),0,'Retired chat still visible');
  assert.equal(await blue1.locator('#intelligence').count(),0,'Retired intelligence still visible');
  assert.equal(await blue1.locator('.radar-sweep').evaluate(el=>getComputedStyle(el).animationName),'sonar-spin','Radar sweep should spin during active gameplay');
  console.log('PASS Chromium: live animated sonar, no chat or intelligence panels');

  // Blue attacks first: Red must be able to lock, without being allowed to vote.
  await red1.waitForFunction(()=>document.getElementById('turn').textContent.includes('ENEMY TURN'));
  await blue1.waitForFunction(()=>document.getElementById('turn').textContent.includes('YOUR TURN'));
  assert.match(await red1.locator('#turn').innerText(),/ENEMY TURN/);
  assert.match(await blue1.locator('#turn').innerText(),/YOUR TURN/);
  assert.equal(await blue1.locator('#enemy button.cell[data-cell="0,0"]').getAttribute('aria-label'),'Square A10');
  assert.equal(await blue1.locator('#enemy button.cell[data-cell="9,9"]').getAttribute('aria-label'),'Square J1');
  assert((await blue1.locator('#enemy button.cell').allInnerTexts()).every(text=>text===''||text==='▲'),'Empty enemy cells must not show coordinates');
  assert.equal((await blue1.locator('.axis-top').first().innerText()).replace(/\s+/g,''),'ABCDEFGHIJ');
  for(const shell of await blue1.locator('.board-shell').all()){
    const grid=await shell.locator('.board').boundingBox();
    const letters=await shell.locator('.axis-top').boundingBox();
    assert(grid&&letters&&letters.y>=grid.y+grid.height-1,'Letters should appear below the grid');
  }
  assert.equal((await blue1.locator('.axis-left').first().innerText()).replace(/\s+/g,''),'10987654321');
  assert.equal(await blue1.locator('#instruction').count(),0,'Yellow grid-shifting instruction must be gone');
  assert.equal(await blue1.locator('#enemy .cell').count(),100,'Enemy board still has 100 cells');
  console.log('PASS Chromium: chess coordinates and YOUR TURN / ENEMY TURN banners');
  assert.equal(await blue1.locator('#peek-mode').isVisible(),true,'Peek control missing');
  assert.equal(await blue1.locator('#peek-left').innerText(),'1 LEFT','Player should receive one peek for the entire game');
  assert.equal(await blue1.locator('#own .cell.island,#enemy .cell.island').count(),0,'Island cells must be removed');
  await red1.locator('#peek-mode').click();
  await red1.locator('#enemy button.cell[data-cell="0,1"]').click();
  await red1.waitForFunction(()=>document.getElementById('peek-result').textContent.includes('SHARED INTEL'));
  assert.match(await red1.locator('#peek-result').innerText(),/HIT|MISS/,'Peek result not shown to requester');
  await red1.waitForFunction(()=>document.getElementById('peek-left').textContent==='USED');
  assert.equal(await red1.locator('#peek-mode').isDisabled(),true,'Second peek must be unavailable');
  const privateMarker=red1.locator('#enemy button.cell[data-cell="0,1"] .my-peek-indicator');
  await privateMarker.waitFor({state:'visible',timeout:8000});
  assert.equal(await privateMarker.innerText(),'','Private peek result should be represented by a color square without a letter');
  const peekWasHit=(await red1.locator('#peek-result').innerText()).includes('HIT');
  assert.equal(await privateMarker.evaluate(el=>el.classList.contains('peek-hit')),peekWasHit,'Private peek hit/miss indicator has wrong color class');
  assert.equal(await privateMarker.evaluate(el=>Math.round(el.getBoundingClientRect().width)),9,'Private peek indicator should be a compact 9px square');
  assert.equal(await privateMarker.evaluate(el=>getComputedStyle(el).backgroundColor),peekWasHit?'rgb(211, 47, 69)':'rgb(228, 197, 107)','Private peek color should match red hit / yellow miss');

  await red2.locator('#enemy button.cell[data-cell="0,1"] .my-peek-indicator').waitFor({timeout:8000});
  assert.equal(await red2.locator('#enemy button.cell[data-cell="0,1"] .my-peek-indicator').evaluate(el=>el.classList.contains('peek-hit')),peekWasHit,'Teammates do not see shared Peek outcome');
  await blue1.locator('#own button.cell[data-cell="0,1"] .my-peek-indicator').waitFor({timeout:8000});
  assert.equal(await blue1.locator('#own button.cell[data-cell="0,1"] .my-peek-indicator').evaluate(el=>el.classList.contains('peek-hit')),peekWasHit,'Opposing team does not see shared Peek outcome');
  assert.match(await red2.locator('#peek-history').innerText(),/BrowserRed1/,'Shared Peek should identify the peeking player');
  console.log('PASS Chromium: once-per-game Peek result visible to both teams');

  await red1.locator('#lock-mode').click();
  assert.equal(await red1.locator('#lock-mode').getAttribute('aria-checked'),'true');
  assert.equal(await red1.locator('#lock-mode').getAttribute('role'),'switch');
  await red1.locator('#enemy button.cell[data-cell="0,0"]').click();
  await red1.locator('#enemy button.cell[data-cell="0,0"].locked-square').waitFor({timeout:8000});
  await red2.locator('#enemy button.cell[data-cell="0,0"].locked-square').waitFor({timeout:8000});
  assert.match(await red1.locator('#lock-status').innerText(),/LOCKED/);
  assert.equal(await blue1.locator('#enemy button.cell[data-cell="0,0"].locked-square').count(),0);
  console.log('PASS Chromium: Red locks a target with a normal click while Blue is attacking; the lock synchronizes to Red teammates only');
  await red2.locator('#lock-mode').click();
  await red2.locator('#enemy button.cell[data-cell="0,0"].locked-square').click();
  await red1.locator('#enemy button.cell[data-cell="0,0"]:not(.locked-square)').waitFor({timeout:8000});
  console.log('PASS Chromium: a second teammate unlocks the same tile with a normal click');
  // In vote mode, left-click still votes normally, including after switching modes off.
  await blue1.locator('#enemy button.cell[data-cell="0,0"]').click();
  await blue1.locator('#enemy button.cell[data-cell="0,0"].voted').waitFor({timeout:8000});
  await red1.locator('#own button.cell[data-cell="0,0"] .vote-name-tags').waitFor({timeout:8000});
  assert.match(await red1.locator('#own button.cell[data-cell="0,0"] .vote-name-tags').innerText(),/BrowserBlue1/,'Opposing voter name not visible on grid');
  assert.match(await red1.locator('#opponent-vote-roster').innerText(),/BrowserBlue1/,'Opponent voter name not visible in list');
  assert.match(await blue2.locator('#vote-roster').innerText(),/BrowserBlue1/,'Own team voter name not visible');
  assert.match(await red1.locator('#enemy-activity').innerText(),/BrowserBlue1/,'Opponent vote telemetry missing');
  await blue2.locator('#enemy button.cell[data-cell="0,0"]').click();
  await blue1.locator('#enemy button.cell[data-cell="0,0"].hit, #enemy button.cell[data-cell="0,0"].miss').first().waitFor({timeout:8000});
  console.log('PASS Chromium: ordinary clicks still cast attack votes and resolve a majority');
  await blue1.locator('#radar-points .radar-blip.outgoing').first().waitFor({timeout:8000});
  await red1.locator('#radar-points .radar-blip.incoming').first().waitFor({timeout:8000});
  await blue1.locator('#history .battle-event').first().waitFor({timeout:8000});
  assert.match(await blue1.locator('#history .battle-event .event-time').first().innerText(),/^\d{2}:\d{2}:\d{2}$/,'Battle event missing time');
  console.log('PASS Chromium: radar plots confirmed attacks and battle results include HH:MM:SS');

  // Continue a complete browser match to verify both sides see the correct final result.
  await red1.locator('#lock-mode').click();
  await red2.locator('#lock-mode').click();
  const targetCells=hostState.admin.Red.ships.flatMap(ship=>ship.cells);
  const ownShipCells=new Set(hostState.admin.Blue.ships.flatMap(ship=>ship.cells));
  const allCells=Array.from({length:100},(_,i)=>Math.floor(i/10)+','+(i%10));
  async function votePair(a,b,team,cell){
   const locator='#enemy button.cell[data-cell="'+cell+'"]';
   await a.waitForFunction(()=>document.getElementById('turn').textContent.includes('YOUR TURN'));
   await b.waitForFunction(()=>document.getElementById('turn').textContent.includes('YOUR TURN'));
   await a.locator(locator).click();
   await b.locator(locator).click();
   const deadline=Date.now()+10000;
   while(Date.now()<deadline){
    if(hostState?.admin?.[team]?.shots?.includes(cell))return;
    await new Promise(resolve=>setTimeout(resolve,40));
   }
   throw Error('Browser votes did not fire '+team+' at '+cell);
  }
  for(const cell of targetCells){
   if(hostState.phase==='finished')break;
   if(!hostState.admin.Blue.shots.includes(cell)){
    if(hostState.turn==='Red'){
     const miss=allCells.find(c=>!ownShipCells.has(c)&&!hostState.admin.Red.shots.includes(c));
     assert(miss,'No safe Red miss remaining');
     await votePair(red1,red2,'Red',miss);
    }
    await votePair(blue1,blue2,'Blue',cell);
    if(cell===targetCells[0]&&hostState.phase!=='finished'){
     assert.equal(await blue1.locator('#enemy button.cell[data-cell="'+cell+'"]').innerText(),'✕','A partially hit enemy ship must still display X');
     assert.equal(await red1.locator('#own button.cell[data-cell="'+cell+'"]').innerText(),'✕','A partially hit friendly ship must still display X');
    }
   }
  }
  assert.equal(hostState.phase,'finished','Browser-driven game should reach victory');
  assert.equal(hostState.winner,'Blue','Expected Blue to win browser match');
  await red1.locator('#enemy .revealed-survivor').first().waitFor({timeout:8000});
  const revealed=await red1.locator('#enemy .cell.revealed-survivor, #enemy .cell.sunk-ship').count();
  assert(revealed>=17,'Finished game should show all 17 enemy ship segments');
  assert.equal(await red1.locator('#enemy .revealed-survivor').count()>0,true,'Remaining unsunk enemy ships not highlighted');
  assert.equal(await blue1.locator('#enemy .sunk-ship').count()>=17,true,'Winning side should see all defeated fleet segments');
  const shipSegments=new Set(['◀','━','▶','▲','┃','▼']);
  for(const cell of hostState.admin.Red.ships.flatMap(ship=>ship.cells)){
   const enemy=blue1.locator('#enemy button.cell[data-cell="'+cell+'"]');
   const own=red1.locator('#own button.cell[data-cell="'+cell+'"]');
   assert(shipSegments.has(await enemy.innerText()),'Sunk enemy segment must show bow/hull/stern instead of X: '+cell);
   assert(shipSegments.has(await own.innerText()),'Sunk friendly segment must show bow/hull/stern instead of X: '+cell);
   assert.equal(await own.evaluate(el=>el.classList.contains('friendly-sunk-hull')),true,'Friendly sunk hull needs distinct styling');
  }
  console.log('PASS Chromium: partial hits retain X; fully sunk ships render connected hull shapes on both grids');
  console.log('PASS Chromium: endgame reveals all missed enemy ships');

  await blue1.locator('#endgame.victory').waitFor({state:'visible',timeout:10000});
  await red1.locator('#endgame.defeat').waitFor({state:'visible',timeout:10000});
  assert.match(await blue1.locator('#endgame-title').innerText(),/YOU WIN/);
  assert.match(await red1.locator('#endgame-title').innerText(),/YOUR FLEET IS SUNK/);
  assert(await blue1.locator('#endgame-effects .firework').count()>=10,'Winner fireworks missing');
  assert(await red1.locator('#endgame-effects .pirate-flag').count()>=1,'Loser pirate flags missing');
  console.log('PASS Chromium: final victory shows fireworks and explosions; defeat shows pirate skull flags');

 }catch(e){
  if(pages[0])try{await pages[0].screenshot({path:path.join(__dirname,'browser-lock-failure.png'),fullPage:true})}catch{}
  throw e;
 }finally{
  if(host?.connected){
   try{await ack(host,'host:reset',null);await ack(host,'host:remove-all',null)}catch(e){console.warn('Browser test cleanup: '+e.message)}
   host.disconnect();
  }
  if(browser)await browser.close();
 }
}
main().catch(e=>{console.error('FAIL Chromium browser lock test: '+e.stack);process.exitCode=1});
