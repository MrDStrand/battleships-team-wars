'use strict';
const socket=io(), $=id=>document.getElementById(id);
const roomFromUrl=(new URLSearchParams(location.search).get('room')||'').trim().toUpperCase();
let state=null,lockMode=false,peekMode=false,token=sessionStorage.getItem('battleships-token');
$('room-code').value=roomFromUrl||sessionStorage.getItem('battleships-last-room')||'';

const coord=(r,c)=>`${r},${c}`,label=(r,c)=>`${String.fromCharCode(65+c)}${10-r}`;
function emit(event,data,cb){socket.emit(event,data,res=>{if(!res?.ok) $('error').textContent=res?.error||'Request failed';else cb?.(res);});}
$('join').onsubmit=e=>{e.preventDefault();const room=$('room-code').value.trim().toUpperCase();emit('player:join',{name:$('name').value,room},r=>{token=r.token;sessionStorage.setItem('battleships-token',token);sessionStorage.setItem('battleships-last-room',r.roomCode);$('room-code').value=r.roomCode;$('error').textContent='';});};
function setLockMode(next){
 lockMode=next;
 $('lock-mode').setAttribute('aria-checked',String(next));
 $('enemy').classList.toggle('is-lock-mode',next);
 $('lock-status').textContent=next?'LOCK MODE: pale-grey squares can be locked. Click a grey padlock to unlock. Switch back to vote.':'VOTE MODE: normal clicks vote on your turn. Use Lock mode to mark squares.';
 if(state?.me)render(state);
}
$('lock-mode').onclick=()=>{peekMode=false;setLockMode(!lockMode);$('peek-mode').setAttribute('aria-pressed','false')};
$('peek-mode').onclick=()=>{
 if(!state?.me||!state?.board?.peekRemaining)return;
 peekMode=!peekMode;
 if(peekMode)setLockMode(false);
 $('peek-mode').setAttribute('aria-pressed',String(peekMode));
 $('lock-status').textContent=peekMode?'PEEK MODE: select one enemy square. The result is private.':'VOTE MODE: select your team\'s attack square.';
 if(state?.me)render(state);
};
function usePrivatePeek(cell){
 const loc=label(...cell.split(',').map(Number));
 $('peek-result').textContent='SCANNING '+loc+'…';
 socket.timeout(7000).emit('player:peek',cell,(err,res)=>{
  if(err||!res?.ok){$('peek-result').textContent=res?.error||'Peek unavailable';return}
  peekMode=false;$('peek-mode').setAttribute('aria-pressed','false');
  $('peek-result').textContent='SHARED INTEL · '+loc+' · '+(res.hit?'HIT — ENEMY SHIP PRESENT':'MISS — OPEN WATER')+'. All players can see this result.';
  $('peek-mode').disabled=true;
  // Do not re-render stale state here; the server's next state carries the saved private result.
 });
}
function toggleTargetLock(cell){
 const loc=label(...cell.split(',').map(Number));
 $('lock-status').textContent='Updating '+loc+'…';
 socket.timeout(7000).emit('target:lock',cell,(err,res)=>{
  if(err||!res?.ok){$('lock-status').textContent='Could not change '+loc+': '+(res?.error||'Server did not respond');return}
  $('lock-status').textContent=res.locked?'🔒 '+loc+' LOCKED for your team':'🔓 '+loc+' UNLOCKED for your team';
 });
}
// One delegated handler is attached once, so it survives every live grid redraw.
$('enemy').addEventListener('click',e=>{
 const tile=e.target.closest('button.cell[data-cell]');
 if(!tile||!$('enemy').contains(tile))return;
 const cell=tile.dataset.cell,board=state?.board;
 if(!state?.me||!board)return;
 if(peekMode){
  if((state.phase==='battle'||state.phase==='paused')&&board.peekRemaining)usePrivatePeek(cell);
  else $('peek-result').textContent='Your single peek is unavailable.';
  return;
 }
 const lockable=(state.phase==='battle'||state.phase==='paused')&&!board.attacks.includes(cell);
 if(lockMode||e.shiftKey){
  e.preventDefault();e.stopPropagation();
  if(lockable)toggleTargetLock(cell);
  else $('lock-status').textContent='That square cannot be locked.';
  return;
 }
 if(state.phase==='battle'&&state.turn===state.me.team&&board.options.includes(cell))emit('vote',cell);
});
$('enemy').addEventListener('contextmenu',e=>{
 const tile=e.target.closest('button.cell[data-cell]');
 if(!tile||!$('enemy').contains(tile))return;
 e.preventDefault();
 if(state?.me&&(state.phase==='battle'||state.phase==='paused'))toggleTargetLock(tile.dataset.cell);
});
socket.on('connect',()=>{if(token)socket.emit('player:resume',token,r=>{if(!r?.ok){token=null;sessionStorage.removeItem('battleships-token');$('error').textContent='Your previous session ended. Enter your name to join again.';}});});
socket.on('disconnect',reason=>{if(reason==='io server disconnect'&&!token)socket.connect();});
socket.on('player:kicked',data=>{token=null;sessionStorage.removeItem('battleships-token');state=null;$('login').hidden=false;$('dashboard').hidden=true;$('error').textContent=data?.message||'You were removed by the Game Master.';});
window.BattleAudio.init();
socket.on('state',s=>{
 if(!s.roomCode&&!s.me){$('login').hidden=false;$('dashboard').hidden=true;$('status').textContent='SELECT ROOM';return}
 state=s;
 window.BattleAudio.observe(s.events);
 $('status').textContent=s.phase.toUpperCase();
 $('login').hidden=!!s.me;$('dashboard').hidden=!s.me;
 if(s.me){$('player-room-label').textContent='// ROOM '+s.roomCode;sessionStorage.setItem('battleships-last-room',s.roomCode);render(s)}
});
// Use distinct bow, hull and stern shapes for ships in either orientation.
function shipSegment(cells,cell){
 const [r,c]=cell.split(',').map(Number);
 const coords=cells.map(x=>x.split(',').map(Number));
 const horizontal=coords.every(([row])=>row===coords[0][0]);
 const values=coords.map(x=>horizontal?x[1]:x[0]);
 const position=horizontal?c:r,first=Math.min(...values),last=Math.max(...values);
 if(position===first)return horizontal?'◀':'▲';
 if(position===last)return horizontal?'▶':'▼';
 return horizontal?'━':'┃';
}
function board(el,ships,shots,hits,sunk,selectable,vote,votes={},size=10,latestIncoming=null,locked=[],sunkShips=[],lockEnabled=false,activity={}){
 const occupied=new Set(ships.flatMap(s=>s.cells)),shotSet=new Set(shots),hitSet=new Set(hits),sunkSet=new Set(sunk.flat()),allowed=new Set(selectable),lockedSet=new Set(locked),shipByCell=new Map(),ownShipByCell=new Map();
 for(const ownShip of ships)for(const segment of ownShip.cells)ownShipByCell.set(segment,ownShip);
 for(const ship of sunkShips)for(const cell of ship.cells)shipByCell.set(cell,ship);
 el.style.setProperty('--grid-size',size);el.replaceChildren();
 for(let r=0;r<size;r++)for(let c=0;c<size;c++){
  const cell=coord(r,c),b=document.createElement('button'),ship=shipByCell.get(cell),isLocked=lockedSet.has(cell),canLock=lockEnabled&&!shotSet.has(cell);
  b.type='button';b.className='cell';b.textContent='';b.setAttribute('aria-label','Square '+label(r,c));b.title='Square '+label(r,c);
  if(occupied.has(cell)){b.classList.add('ship','ship-hull');const ownShip=ownShipByCell.get(cell);b.textContent=shipSegment(ownShip.cells,cell);b.title=ownShip.name+' at '+label(r,c)}
  if(shotSet.has(cell)){const hit=hitSet.has(cell);if(hit&&el.id==='own')b.classList.remove('ship');b.classList.add(hit?(el.id==='own'?'own-hit':'hit'):'miss');b.title=(hit?'Hit':'Miss')+' at '+label(r,c);b.textContent=hit?'✕':'•'}
  if(sunkSet.has(cell))b.classList.add('sunk');
  // A completely destroyed friendly ship should retain its full bow/hull/stern
  // silhouette, rather than dissolving into unrelated red X marks.
  const friendlyShip=el.id==='own'?ownShipByCell.get(cell):null;
  if(friendlyShip&&friendlyShip.cells.every(part=>shotSet.has(part))){
   b.classList.add('friendly-sunk-hull','ship-hull');
   b.textContent=shipSegment(friendlyShip.cells,cell);
   b.title=friendlyShip.name+' SUNK at '+label(r,c);
   b.setAttribute('aria-label',friendlyShip.name+' sunk, '+label(r,c));
  }
  if(ship){
   const segments=new Set(ship.cells);
   b.classList.add(ship.remaining?'revealed-survivor':'sunk-ship','ship-hull');
   // Keep X on struck segments of ships still afloat; switch every segment
   // to the continuous hull only once that ship is fully sunk.
   b.textContent=ship.remaining&&shotSet.has(cell)?'✕':shipSegment(ship.cells,cell);
   b.title=ship.name+(ship.remaining?' REVEALED AFTER GAME':' SUNK')+' at '+label(r,c);
   if(!ship.remaining)b.classList.add('destroyed-hull');
   if(segments.has(coord(r,c-1)))b.classList.add('sunk-join-left');
   if(segments.has(coord(r,c+1)))b.classList.add('sunk-join-right');
   if(segments.has(coord(r-1,c)))b.classList.add('sunk-join-top');
   if(segments.has(coord(r+1,c)))b.classList.add('sunk-join-bottom');
   b.setAttribute('aria-label',ship.name+(ship.remaining?' remaining ship revealed, ':' sunk, ')+label(r,c));
  }
  if(isLocked){b.classList.add('locked-square');b.textContent='🔒';b.title='Locked by your team. Switch to Lock mode and click to unlock';b.setAttribute('aria-label',label(r,c)+' locked. Use Lock mode and click to unlock')}
  if(cell===latestIncoming){b.classList.add('latest-incoming');b.title='LATEST ENEMY ATTACK at '+label(r,c)+(hitSet.has(cell)?' — HIT':' — MISS');b.setAttribute('aria-label',b.title);const marker=document.createElement('span');marker.className='latest-attack-symbol';marker.textContent='⌖';marker.setAttribute('aria-hidden','true');b.append(marker)}
  b.dataset.cell=cell;
  // Keep grid buttons enabled in every phase; disabled buttons suppress pointer events in some browsers.
  // All actions are handled centrally, with server validation.
  if(canLock)b.classList.add('lockable');
  if(allowed.has(cell)&&!lockMode)b.classList.add('selectable');
  if(canLock&&lockMode)b.classList.add('lock-target');
  if(vote===cell)b.classList.add('voted');
  const myVoters=activity.voteNames?.[cell]||[];
  const enemyVoters=activity.opponentVoteNames?.[cell]||[];
  if(myVoters.length||enemyVoters.length){
   b.classList.add(enemyVoters.length?'enemy-vote-activity':'named-vote-activity');
   const names=document.createElement('span');
   names.className='vote-name-tags '+(enemyVoters.length?'enemy-name-tags':'friendly-name-tags');
   const voters=enemyVoters.length?enemyVoters:myVoters;
   names.textContent=voters.join(', ');
   names.title=(enemyVoters.length?'Opponent votes':'Your team votes')+': '+voters.join(', ');
   b.title+=(enemyVoters.length?' · Opponent votes: ':' · Votes: ')+voters.join(', ');
   b.append(names);
  }
  const peekReports=el.id==='own'?(activity.opponentPeeks||[]):(activity.teamPeeks||[]);
  const report=peekReports.find(p=>p.cell===cell);
  if(report){
   b.classList.add('peek-revealed');
   const tag=document.createElement('span');
   tag.className='my-peek-indicator '+(report.hit?'peek-hit':'peek-miss');
   tag.textContent='';tag.setAttribute('aria-hidden','true');
   tag.title='PEEK by '+report.by+': '+(report.hit?'HIT':'MISS')+' at '+label(r,c);
   b.title=tag.title;
   b.append(tag);
  }
  if(activity.peekMode&&el.id==='enemy'&&!shotSet.has(cell))b.classList.add('peek-target');

  el.append(b);
 }
}
function setupBoardAxes(){
 for(const shell of document.querySelectorAll('.board-shell')){
  const top=shell.querySelector('.axis-top'),left=shell.querySelector('.axis-left');
  const letters=Array.from({length:10},(_,i)=>String.fromCharCode(65+i));
  top.replaceChildren(...letters.map(v=>{const e=document.createElement('span');e.textContent=v;return e}));
  left.replaceChildren(...Array.from({length:10},(_,i)=>{const e=document.createElement('span');e.textContent=10-i;return e}));
 }
}
setupBoardAxes();
function updateTurn(s){
 const el=$('turn'),mine=s.turn===s.me.team;
 el.classList.toggle('your-turn',s.phase==='battle'&&mine);
 el.classList.toggle('enemy-turn',s.phase==='battle'&&!mine);
 el.classList.toggle('end-turn',s.phase==='finished');
 if(s.phase==='battle')el.textContent=mine?'⚡ YOUR TURN — VOTE TO ATTACK':'⏳ ENEMY TURN — DEFEND YOUR FLEET';
 else if(s.phase==='finished')el.textContent=s.winner===s.me.team?'🏆 VICTORY!':'🏴‍☠️ DEFEAT';
 else if(s.phase==='paused')el.textContent='⏸ BATTLE PAUSED';
 else el.textContent='⚓ WAITING FOR BATTLE';
}
let announcedEndgame=null,closedEndgame=null;
$('endgame-close').onclick=()=>{$('endgame').hidden=true;closedEndgame=announcedEndgame};
function updateEndgame(s){
 const overlay=$('endgame');
 if(s.phase!=='finished'||!s.winner){overlay.hidden=true;announcedEndgame=null;closedEndgame=null;return}
 const won=s.winner===s.me.team,ending=s.winner+'-'+s.me.team;
 if(announcedEndgame===ending)return;
 announcedEndgame=ending;
 if(closedEndgame===ending)return;
 overlay.hidden=false;
 overlay.classList.toggle('victory',won);
 overlay.classList.toggle('defeat',!won);
 $('endgame-emblem').textContent=won?'🏆':'🏴‍☠️';
 $('endgame-title').textContent=won?'YOU WIN!':'YOUR FLEET IS SUNK';
 $('endgame-subtitle').textContent=won?'Enemy fleet destroyed. Victory is yours!':'The enemy has won. Your pirate flag flies over the wreckage.';
 const effects=$('endgame-effects');
 effects.replaceChildren();
 if(won){
  for(let i=0;i<12;i++){
   const fire=document.createElement('span');fire.className='firework';fire.textContent=i%3===0?'💥':'✦';fire.style.left=(8+(i*37)%84)+'%';fire.style.top=(8+(i*23)%65)+'%';fire.style.animationDelay=(i%6*.22)+'s';effects.append(fire);
  }
 }else{
  for(let i=0;i<3;i++){const flag=document.createElement('span');flag.className='pirate-flag';flag.textContent='🏴‍☠️';flag.style.left=(10+i*35)+'%';flag.style.animationDelay=(i*.3)+'s';effects.append(flag)}
 }
}
// The sonar is alive: a continuous sweep and only real, confirmed shots as blips.
// No unhit enemy ship location is ever used to populate the display.
// The sweep keeps rotating in CSS; this clock emits a visual echo each revolution.
// Audio is strictly opt-in to respect browser autoplay policies and shared spaces.
const SONAR_PERIOD_MS=4500;
let sonarSoundEnabled=false,sonarAudio=null,sonarSweepCount=0;
function sonarChime(){
 if(!sonarSoundEnabled||document.hidden||!state?.me||state.phase!=='battle')return;
 try{
  const Context=window.AudioContext||window.webkitAudioContext;
  if(!Context)return;
  if(!sonarAudio)sonarAudio=new Context();
  if(sonarAudio.state!=='running')return;
  const now=sonarAudio.currentTime,osc=sonarAudio.createOscillator(),gain=sonarAudio.createGain();
  osc.type='sine';osc.frequency.setValueAtTime(930,now);
  osc.frequency.exponentialRampToValueAtTime(510,now+.23);
  gain.gain.setValueAtTime(.0001,now);
  gain.gain.exponentialRampToValueAtTime(.035,now+.012);
  gain.gain.exponentialRampToValueAtTime(.0001,now+.34);
  osc.connect(gain);gain.connect(sonarAudio.destination);
  osc.start(now);osc.stop(now+.36);
 }catch(e){$('radar-audio-status').textContent='AUDIO UNAVAILABLE';sonarSoundEnabled=false;$('radar-sound').setAttribute('aria-pressed','false')}
}
function sonarPulse(){
 if(!state?.me||state.phase!=='battle'||document.hidden)return;
 const layer=$('radar-pings'),ring=document.createElement('span');
 ring.className='sonar-echo';
 // Replacing a finished echo, instead of accumulating DOM elements.
 layer.replaceChildren(ring);
 sonarSweepCount++;
 // One soft ping every two or three revolutions rather than continuous beeping.
 if(sonarSweepCount%5===0||sonarSweepCount%5===2)sonarChime();
}
setInterval(sonarPulse,SONAR_PERIOD_MS);
$('radar-sound').onclick=async()=>{
 sonarSoundEnabled=!sonarSoundEnabled;
 if(sonarSoundEnabled){
  try{
   const Context=window.AudioContext||window.webkitAudioContext;
   if(!Context)throw Error('Web Audio unavailable');
   if(!sonarAudio)sonarAudio=new Context();
   await sonarAudio.resume();
   if(sonarAudio.state!=='running')throw Error('Audio suspended');
   sonarChime();
  }catch(e){sonarSoundEnabled=false;$('radar-audio-status').textContent='AUDIO UNAVAILABLE'}
 }
 $('radar-sound').setAttribute('aria-pressed',String(sonarSoundEnabled));
 $('radar-sound').textContent=sonarSoundEnabled?'◖)) MUTE PING':'◖)) ENABLE PING';
 if(sonarSoundEnabled)$('radar-audio-status').textContent='AUDIO ON';
 else if($('radar-audio-status').textContent!=='AUDIO UNAVAILABLE')$('radar-audio-status').textContent='SOUND OFF';
};
function updateRadar(s){
 const b=s.board,contacts=$('radar-points'),points=[];
 const enemyHits=new Set(b.hitCells),ownHits=new Set(b.ships.flatMap(ship=>ship.hits));
 for(const cell of b.attacks)points.push({cell,kind:enemyHits.has(cell)?'hit':'miss',side:'outgoing'});
 for(const cell of b.incoming)points.push({cell,kind:ownHits.has(cell)?'hit':'miss',side:'incoming'});
 const signature=points.map(x=>x.cell+x.kind+x.side).join('|');
 if(contacts.dataset.signature!==signature){
  contacts.dataset.signature=signature;contacts.replaceChildren();
  for(const point of points){
   const [r,c]=point.cell.split(',').map(Number),dot=document.createElement('span');
   dot.className='radar-blip '+point.kind+' '+point.side;
   dot.style.left=((c+.5)*10)+'%';dot.style.top=((r+.5)*10)+'%';
   dot.title=(point.side==='outgoing'?'Your attack ':'Incoming attack ')+label(r,c)+' — '+point.kind;
   contacts.append(dot);
  }
 }
 $('radar-contacts').textContent=String(points.length).padStart(2,'0');
 $('radar-scan').textContent=s.phase==='battle'?'TRACKING':s.phase==='paused'?'HOLD':s.phase==='finished'?'COMPLETE':'STANDBY';
 $('radar').classList.toggle('radar-operating',s.phase==='battle');
}
function renderBattleLog(s){
 const el=$('history'),team=s.me.team,events=s.events||[];
 const signature=events.map(event=>event.id).join('|');
 if(el.dataset.signature===signature)return;
 el.dataset.signature=signature;el.replaceChildren();
 for(const event of events.slice(-15).reverse()){
  const own=event.team===team,row=document.createElement('div'),icon=document.createElement('span'),desc=document.createElement('div'),time=document.createElement('time');
  row.className='battle-event '+event.result.toLowerCase()+(own?' friendly':' hostile');
  icon.className='event-icon';icon.textContent=event.result==='MISS'?'◯':event.result==='SUNK'?'☠':'✕';
  desc.className='event-detail';
  const action=document.createElement('strong'),sub=document.createElement('small');
  const [r,c]=event.cell.split(',').map(Number);
  action.textContent=(own?'YOU':'ENEMY')+' · '+label(r,c);
  sub.textContent=event.result==='SUNK'?event.ship+' SUNK':event.result;
  desc.append(action,sub);
  time.className='event-time';time.dateTime=new Date(event.time).toISOString();
  time.textContent=new Date(event.time).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
  row.append(icon,desc,time);el.append(row);
 }
 if(!events.length){const idle=document.createElement('div');idle.className='log-empty';idle.textContent='AWAITING FIRST CONTACT…';el.append(idle)}
}
function renderFleet(s){
 const el=$('fleet');el.replaceChildren();
 const symbols=['▰','▰','▱','▱','▰'];
 for(const [i,ship] of s.board.ships.entries()){
  const line=document.createElement('div');line.className='fleet-entry';
  const head=document.createElement('span');head.className='fleet-name';head.textContent=(symbols[i]||'▰')+'  '+ship.name.toUpperCase();
  const life=document.createElement('span');life.className='fleet-health';
  for(let n=0;n<ship.length;n++){const bar=document.createElement('i');if(n<ship.hits.length)bar.className='damaged';life.append(bar)}
  const count=document.createElement('small');count.textContent=ship.hits.length===ship.length?'SUNK':(ship.length-ship.hits.length)+'/'+ship.length+' INTACT';
  line.append(head,life,count);el.append(line);
 }
 if(!s.board.ships.length){const placeholder=document.createElement('div');placeholder.className='log-empty';placeholder.textContent='AWAITING FLEET DEPLOYMENT';el.append(placeholder)}
}
function showVoteRoster(id,byCell,prefix){
 const el=$(id);el.replaceChildren();
 const entries=Object.entries(byCell||{});
 if(!entries.length){el.textContent=prefix+': none currently';return}
 for(const [cell,names] of entries){
  if(!names?.length)continue;
  const item=document.createElement('span');item.className='vote-roster-item';
  const [r,c]=cell.split(',').map(Number);
  item.textContent=label(r,c)+' — '+names.join(', ');
  el.append(item);
 }
}
function render(s){
 const b=s.board,team=s.me.team,opp=team==='Blue'?'Red':'Blue';
 $('identity').textContent='CAPTAIN '+s.me.name.toUpperCase();updateTurn(s);updateEndgame(s);
 $('timer').textContent=s.deadline?Math.max(0,Math.ceil((s.deadline-Date.now())/1000))+'s':'';
 const crew=s.teams[team].players;
 $('teammate-count').textContent='('+crew.filter(p=>p.online).length+'/'+crew.length+')';
 $('teammates').replaceChildren(...crew.map(p=>{
  const item=document.createElement('span');item.className='teammate'+(p.online?' online':' offline');
  const dot=document.createElement('span');dot.className='presence-dot';dot.setAttribute('aria-hidden','true');
  item.append(dot,document.createTextNode(p.name+(p.name===s.me.name?' • YOU':'')));
  item.title=p.online?'Online':'Offline';return item;
 }));
 const incomingHits=b.ships.flatMap(ship=>ship.hits);
 const attackEnabled=s.phase==='battle'&&s.turn===team;
 board($('own'),b.ships,b.incoming,incomingHits,[],[],null,{},b.size,b.latestIncoming,[],[],false,{opponentVoteNames:b.opponentVoteNames||{},opponentPeeks:b.opponentPeeks||[]});
 board($('enemy'),[],b.attacks,b.hitCells,b.sunkEnemy,attackEnabled?b.options:[],attackEnabled?b.myVote:null,attackEnabled?b.votes:{},b.size,null,b.locked||[],s.phase==='finished'?(b.revealedEnemyShips||[]):(b.sunkEnemyShips||[]),s.phase==='battle'||s.phase==='paused',{teamPeeks:b.teamPeeks||[],voteNames:b.voteNames||{},peekMode});
 $('peek-left').textContent=b.peekRemaining?'1 LEFT':'USED';
 $('peek-mode').disabled=!b.peekRemaining||!(s.phase==='battle'||s.phase==='paused');
 $('peek-mode').setAttribute('aria-pressed',String(peekMode));
 const ownPeek=b.privatePeeks?.[0];
 if(ownPeek){
  const pos=label(...ownPeek.cell.split(',').map(Number));
  $('peek-result').textContent='SHARED INTEL · '+pos+' · '+(ownPeek.hit?'HIT — ENEMY SHIP PRESENT':'MISS — OPEN WATER')+'. Visible to everyone.';
 }else if(!peekMode){
  $('peek-result').textContent='One Peek per player per game. Select PEEK and choose a square; all players see the result.';
 }
 $('peek-history').textContent=(b.teamPeeks||[]).map(p=>p.by+': '+label(...p.cell.split(',').map(Number))+' '+(p.hit?'HIT':'MISS')).join(' · ');
 showVoteRoster('vote-roster',b.voteNames,'Your team votes');
 showVoteRoster('opponent-vote-roster',b.opponentVoteNames,'Opponent votes');

 const opposingVoters=Object.values(b.opponentVoteNames||{}).flat();
 const opponentPeekReports=(b.opponentPeeks||[]).map(p=>p.by+' '+label(...p.cell.split(',').map(Number))+' '+(p.hit?'HIT':'MISS'));
 $('enemy-activity').textContent='OPPONENT TARGETING · '+(opposingVoters.length?opposingVoters.join(', '):'NO LIVE VOTES')+(opponentPeekReports.length?' · PEEKS: '+opponentPeekReports.join('; '):'');
 
 $('votestatus').textContent=attackEnabled?'VOTING · '+(Object.values(b.voteNames||{}).flat().join(', ')||'AWAITING VOTERS')+(b.myVote?' · YOUR TARGET '+label(...b.myVote.split(',').map(Number)):''):'TARGETING STANDBY · LOCK MODE AVAILABLE';
 const yourFloat=s.teams[team].placedCount-s.teams[team].sunk;
 const enemyFloat=s.teams[opp].placedCount-s.teams[opp].sunk;
 const status=$('teams');status.replaceChildren();
 for(const [heading,count,other] of [['YOU',yourFloat,false],['ENEMY',enemyFloat,true]]){
  const card=document.createElement('div');card.className='strength '+(other?'strength-enemy':'strength-you');
  const name=document.createElement('span');name.textContent=heading;
  const ships=document.createElement('strong');ships.textContent=count+' / 5';
  const caption=document.createElement('small');caption.textContent='SHIPS AFLOAT';
  card.append(name,ships,caption);status.append(card);
 }
 renderFleet(s);renderBattleLog(s);updateRadar(s);
}
setInterval(()=>{if(state?.deadline&&state.me)$('timer').textContent=`${Math.max(0,Math.ceil((state.deadline-Date.now())/1000))}s`;},250);
