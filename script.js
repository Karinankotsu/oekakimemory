import { sound, setScene, setupAudio } from './audio.js';
setupAudio();
import { auth, db } from './firebase.js';
import { signInAnonymously } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import { doc, collection, getDoc, getDocs, runTransaction, onSnapshot, setDoc } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
const $ = id => document.getElementById(id);
const TOPIC_POOL = ['犬','猫','車','自転車','サル','うさぎ','パンダ','ライオン','ペンギン','きりん','りんご','バナナ','ケーキ','ラーメン','アイス','電車','飛行機','船','ロケット','傘','時計','帽子','靴','花','木','太陽','月','星','家','城','魚','タコ','カメ','恐竜','ロボット','ギター','ピアノ','本','カメラ','雪だるま'];
const PAIR_OPTIONS = [4,6,8,10,12];
function newTopics(n){return shuffle([...TOPIC_POOL]).slice(0,n);}
function pairCount(){return room?.pairCount || 8;}
function drawingId(round,player,i){return `${round}_${player}_${i}`;}
// Each topic is drawn by two different players. Distribute slots fairly in rotation.
function assignedTopics(r, playerId){
 const ids=Object.keys(r.players).sort(); const pos=ids.indexOf(playerId); if(pos<0)return [];
 const assigned=[];
 for(let i=0;i<r.pairCount;i++){
   if((2*i)%ids.length===pos || (2*i+1)%ids.length===pos)assigned.push(i);
 }
 return assigned;
}
function myTopics(){return room?assignedTopics(room,uid):[];}
function validatePairs(docs, r){
 const counts=Array(r.pairCount).fill(0); const owners=Array.from({length:r.pairCount},()=>new Set());
 for(const d of docs){const x=d.data();if(x.round!==r.round||!Number.isInteger(x.pairId)||x.pairId<0||x.pairId>=r.pairCount||x.topic!==r.topics[x.pairId])throw Error('お題データが一致しません。新しいルームでやり直してください。');counts[x.pairId]++;owners[x.pairId].add(x.ownerId);}
 if(docs.length!==r.pairCount*2||counts.some((n,i)=>n!==2||owners[i].size!==2))throw Error('正しいペアが揃っていません。お題の割り当てを確認してください。');
}

function currentTopicIndex(){return myTopics()[index];}

function resetRound(){index=0;pictures={};loadingPictures=false;acting=false;lastMatchedCount=0;white();}
const panels = ['entry','lobby','prompts','drawing','waiting','ready','game','result'];
let uid, roomCode, room, unwatch, index = 0, saving = false, brush = 'pen', drawing = false;
let pictures = {}, loadingPictures = false, acting = false, lastPhase = '';
let lastMatchedCount = 0, seenRound = null;
const canvas = $('canvas'), ctx = canvas.getContext('2d');
function show(id){if(id!=='drawing')stopTimer();panels.forEach(x=>$(x).classList.toggle('hidden',x!==id));setScene(({entry:'lobby',lobby:'lobby',drawing:'drawing',waiting:'drawing',ready:'lobby',game:'game',result:'ended'})[id]||'lobby');}
function say(s){ $('status').textContent=s; }
function name(){return $('name').value.trim().slice(0,20);}
function code(){return String(Math.floor(100000+Math.random()*900000));}
function error(e){console.error(e);return e.code==='permission-denied'?'権限エラー：FirestoreのルールをSTEP 10用に更新してください。':e.code==='auth/operation-not-allowed'?'匿名認証を有効にしてください。':e.message||String(e);}
function white(){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);}
white();
function pos(e){const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height};}
canvas.addEventListener('pointerdown',e=>{if(saving||drawing)return;remember();drawing=true;canvas.setPointerCapture(e.pointerId);const p=pos(e);ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p.x+.01,p.y+.01);ctx.strokeStyle=brush==='eraser'?'#fff':$('color').value;ctx.lineWidth=brush==='eraser'?30:Number($('size').value);ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke();});
canvas.addEventListener('pointermove',e=>{if(!drawing)return;const p=pos(e);ctx.lineTo(p.x,p.y);ctx.stroke();});
['pointerup','pointercancel','lostpointercapture'].forEach(type=>canvas.addEventListener(type,()=>drawing=false));
$('pen').onclick=()=>{brush='pen';$('pen').classList.add('tool-selected');$('eraser').classList.remove('tool-selected');};$('eraser').onclick=()=>{brush='eraser';$('eraser').classList.add('tool-selected');$('pen').classList.remove('tool-selected');};$('pen').classList.add('tool-selected');$('clear').onclick=()=>{if(!saving){remember();white();}};
function drawScreen(){show('drawing');$('progress').textContent=`${index+1} / ${myTopics().length} 枚目`;$('topic').textContent=room.topics[currentTopicIndex()];$('drawingName').textContent=room.players[uid];white();undoStack=[];redoStack=[];historyButtons();startTimer();}
async function loadPictures(){if(loadingPictures)return;loadingPictures=true;try{const snap=await getDocs(collection(db,'rooms',roomCode,'drawings'));const next={};snap.forEach(s=>{if(s.id.startsWith(`${room.round}_`))next[s.id]=s.data();});validatePairs(snap.docs.filter(d=>d.id.startsWith(`${room.round}_`)),room);pictures=next;renderGame();}catch(e){say(error(e));}finally{loadingPictures=false;}}
function displayReady(){show('ready');$('readyStatus').textContent=room.hostId===uid?`${pairCount()*2}枚そろいました。開始ボタンを押してください。`:'ホストがゲームを開始するのを待っています。';$('readyTitle').textContent=`🃏 ${pairCount()*2}枚の絵が集まりました！`;$('beginGame').classList.toggle('hidden',room.hostId!==uid);}
function shuffle(arr){for(let i=arr.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[arr[i],arr[j]]=[arr[j],arr[i]];}return arr;}
function renderGame(){if(!room||!['playing','ended'].includes(room.phase))return;if(Object.keys(pictures).length!==pairCount()*2){loadPictures();return;}
 const g=room.game;if(!g)return;
 if(room.phase==='ended'&&$('board').dataset.round===roomCode+':'+room.round&&!$('game').classList.contains('hidden')&&resultShown!==room.round){$('board').querySelectorAll('.memory-card').forEach(c=>{c.classList.add('open','matched');c.disabled=true;});if(resultTimer===null)resultTimer=setTimeout(()=>{resultTimer=null;resultShown=room.round;renderGame();},700);return;}
 if(room.phase==='ended'){if(lastPhase!=='ended')sound('win');show('result');const entries=Object.entries(room.players);const max=Math.max(...entries.map(([id])=>g.scores[id]||0));const winners=entries.filter(([id])=>(g.scores[id]||0)===max).map(([,n])=>n);$('winner').textContent=winners.length>1?`🤝 ${winners.join('・')} の同点優勝！`:`🏆 ${winners[0]} の勝利！`;$('finalScores').replaceChildren(...entries.map(([id,n])=>scoreBox(n,g.scores[id]||0,false)));$('rematch').classList.toggle('hidden',room.hostId!==uid);$('backLobby').classList.toggle('hidden',room.hostId!==uid);$('resultInfo').textContent=room.hostId===uid?'再戦するか、ロビーに戻るか選んでください。':'ホストが再戦またはロビーへの移動を選ぶのを待っています。';return;}
 show('game');const myTurn=g.turn===uid;$('turn').textContent=`${room.players[g.turn]} のターン`;
 $('scores').replaceChildren(...Object.entries(room.players).map(([id,n])=>scoreBox(n,g.scores[id]||0,id===g.turn)));
 const opened=g.opened||[],matched=g.matched||[],pending=g.pending===true;
 $('gameMessage').textContent=pending?'ペアが違いました。2枚の絵を確認してから、現在のプレイヤーが「次のターンへ」を押してください。':myTurn?'あなたの番です。カードを2枚めくってください。':'相手がカードを選んでいます。';
 $('nextTurn').classList.toggle('hidden',!(pending&&myTurn));$('nextTurn').disabled=acting;
 const board=$('board');const key=roomCode+':'+room.round;
 if(board.dataset.round!==key){board.replaceChildren();board.dataset.round=key;}
 g.deck.forEach((id,i)=>{let card=board.children[i];if(!card){card=document.createElement('button');card.type='button';card.className='memory-card';card.setAttribute('aria-label',`${i+1}番のカード`);const inner=document.createElement('span');inner.className='flip-inner';const back=document.createElement('span');back.className='flip-back';back.textContent='✎';const front=document.createElement('span');front.className='flip-front';const img=document.createElement('img');img.src=pictures[id].image;img.alt=`${i+1}番の絵`;front.append(img);inner.append(back,front);card.append(inner);card.onclick=()=>flip(i);board.append(card);}const visible=opened.includes(i)||matched.includes(i);card.classList.toggle('open',visible);card.classList.toggle('matched',matched.includes(i));card.disabled=!myTurn||pending||visible||acting;});
}
function scoreBox(n,points,active){const d=document.createElement('div');d.className='score'+(active?' active':'');const label=document.createElement('div');label.textContent=n;const strong=document.createElement('strong');strong.textContent=`${points} 点`;d.append(label,strong);return d;}
function watch(c){reviewedSettings.clear();seenRound=null;roomCode=c;unwatch?.();$('roomCode').textContent=c;show('lobby');unwatch=onSnapshot(doc(db,'rooms',c),s=>{if(!s.exists()){say('ルームがありません。');return;}room=s.data();const roundChanged=seenRound!==room.round;if(roundChanged){seenRound=room.round;resetRound();}if(room.game){const count=(room.game.matched||[]).length;if(count>lastMatchedCount&&room.phase!=='ended')sound('match');lastMatchedCount=count;}const ps=Object.entries(room.players||{});$('count').textContent=`${ps.length} / 4`;$('players').replaceChildren(...ps.map(([id,n])=>{const li=document.createElement('li');li.textContent=n+(id===uid?'（あなた）':'');return li;}));$('pairCount').value=String(pairCount());$('pairCount').disabled=room.hostId!==uid||room.phase!=='lobby';renderPairChoices();renderSettings();$('pairHelp').textContent=`${ps.length}人で合計${pairCount()*2}枚を描きます。あなたの担当は${myTopics().length}枚です。`; $('lobbyStatus').textContent=ps.length>=2?`${ps.length}人参加中！ この人数で開始できます。`:'あと1人以上の参加を待っています…';$('start').classList.toggle('hidden',!(ps.length>=2&&room.hostId===uid&&room.phase==='lobby'));
 if(room.phase==='lobby')show('lobby');
 if(room.phase==='prompts')renderPrompts();
 if(room.phase==='drawing'){if((room.finished||{})[uid]){show('waiting');$('waitingText').textContent='相手の提出を待っています…';}else if(index<myTopics().length&&!saving&&(roundChanged||$('drawing').classList.contains('hidden')))drawScreen();}
 if(room.phase==='ready')displayReady();
 if(room.phase==='playing'||room.phase==='ended')renderGame();lastPhase=room.phase;
 },e=>say(error(e)));}
async function create(){if(!name()){say("プレイヤー名を入力してください。");$("name").focus();return;}if(!uid)return;try{$('create').disabled=true;for(let i=0;i<7;i++){const c=code(),ref=doc(db,'rooms',c);const ok=await runTransaction(db,async t=>{const s=await t.get(ref);if(s.exists())return false;t.set(ref,{hostId:uid,players:{[uid]:name()},phase:'lobby',finished:{},round:1,pairCount:8,drawTime:45,topicMode:'random',customReady:true,topics:newTopics(8),createdAt:Date.now()});return true;});if(ok){watch(c);say('ルームを作成しました。');return;}}throw Error('ルーム作成に失敗しました。');}catch(e){say(error(e));}finally{$('create').disabled=false;}}
async function join(){if(!name()){say("プレイヤー名を入力してください。");$("name").focus();return;}if(!uid)return;const c=$('code').value.trim();if(!/^\d{6}$/.test(c)){say('6桁のコードを入力してください。');return;}try{$('join').disabled=true;await runTransaction(db,async t=>{const ref=doc(db,'rooms',c),s=await t.get(ref);if(!s.exists())throw Error('ルームが見つかりません。');const r=s.data(),p=r.players||{};if(r.phase!=='lobby')throw Error('すでに開始したルームには参加できません。');if(p[uid])return;if(Object.keys(p).length>=4)throw Error('満員です。');t.update(ref,{players:{...p,[uid]:name()}});});watch(c);say('ルームに参加しました。');}catch(e){say(error(e));}finally{$('join').disabled=false;}}
$('create').onclick=create;$('join').onclick=join;
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText(roomCode);say('コードをコピーしました。');}catch{say(`コード：${roomCode}`);}};
$('start').onclick=async()=>{try{$('start').disabled=true;await runTransaction(db,async t=>{const ref=doc(db,'rooms',roomCode),s=await t.get(ref),r=s.data();if(r.hostId!==uid||r.phase!=='lobby'||Object.keys(r.players).length<2||Object.keys(r.players).length>4)throw Error('開始できません。');t.update(ref,{phase:r.topicMode==='custom'?'prompts':'drawing'});});}catch(e){say(error(e));}finally{$('start').disabled=false;}};
$('submit').onclick=async()=>{if(saving||index>=myTopics().length)return;saving=true;drawing=false;stopTimer();$('submit').disabled=true;try{const img=canvas.toDataURL('image/jpeg',0.55);if(img.length>130000)throw Error('画像サイズが大きすぎます。もう一度試してください。');await setDoc(doc(db,'rooms',roomCode,'drawings',drawingId(room.round,uid,currentTopicIndex())),{ownerId:uid,ownerName:room.players[uid],topic:room.topics[currentTopicIndex()],topicIndex:currentTopicIndex(),pairId:currentTopicIndex(),round:room.round,image:img});index++;sound('submit');if(index===myTopics().length){await runTransaction(db,async t=>{const ref=doc(db,'rooms',roomCode),s=await t.get(ref),r=s.data();if(r.phase!=='drawing')throw Error('お絵描き期間ではありません。');const finished={...r.finished,[uid]:true};t.update(ref,{finished,phase:Object.keys(finished).length===Object.keys(r.players).length?'ready':'drawing'});});show('waiting');say(`${myTopics().length}枚提出しました。`);}else{drawScreen();say(`${index}枚提出しました。`);}}catch(e){say(error(e));}finally{saving=false;$('submit').disabled=false;if(room?.phase==='ready')displayReady();}};
$('beginGame').onclick=async()=>{if(acting)return;acting=true;$('beginGame').disabled=true;try{const snap=await getDocs(collection(db,'rooms',roomCode,'drawings'));const roundDocs=snap.docs.filter(s=>s.id.startsWith(`${room.round}_`));validatePairs(roundDocs,room);const idsForRound=roundDocs.map(s=>s.id);const deck=shuffle(idsForRound);await runTransaction(db,async t=>{const ref=doc(db,'rooms',roomCode),s=await t.get(ref),r=s.data();if(r.hostId!==uid||r.phase!=='ready')throw Error('開始できません。');const ids=Object.keys(r.players);t.update(ref,{phase:'playing',game:{deck,turn:r.hostId,opened:[],matched:[],pending:false,scores:Object.fromEntries(ids.map(id=>[id,0]))}});});say('対戦を開始しました。');}catch(e){say(error(e));}finally{acting=false;$('beginGame').disabled=false;}};
async function flip(i){if(acting)return;acting=true;sound('flip');try{await runTransaction(db,async t=>{const ref=doc(db,'rooms',roomCode),s=await t.get(ref),r=s.data();if(r.phase!=='playing')throw Error('ゲーム中ではありません。');const g=r.game;if(g.turn!==uid||g.pending||g.opened.length>=2||g.opened.includes(i)||g.matched.includes(i))throw Error('今はこのカードをめくれません。');const opened=[...g.opened,i];let pending=false,matched=g.matched,scores=g.scores,phase='playing';if(opened.length===2){const a=g.deck[opened[0]],b=g.deck[opened[1]];if(pictures[a]?.pairId===pictures[b]?.pairId && pictures[a]?.ownerId!==pictures[b]?.ownerId){matched=[...g.matched,...opened];scores={...g.scores,[uid]:(g.scores[uid]||0)+1};opened.length=0;if(matched.length===r.pairCount*2)phase='ended';}else pending=true;}t.update(ref,{phase,game:{...g,opened,matched,scores,pending}});});}catch(e){say(error(e));}finally{acting=false;renderGame();}}
$('nextTurn').onclick=async()=>{if(acting)return;acting=true;sound('miss');try{await runTransaction(db,async t=>{const ref=doc(db,'rooms',roomCode),s=await t.get(ref),r=s.data();const g=r.game;if(r.phase!=='playing'||g.turn!==uid||!g.pending||g.opened.length!==2)throw Error('次のターンに進めません。');const ids=Object.keys(r.players).sort();const other=ids[(ids.indexOf(uid)+1)%ids.length];t.update(ref,{game:{...g,turn:other,opened:[],pending:false}});});}catch(e){say(error(e));}finally{acting=false;renderGame();}};
(async()=>{try{uid=(await signInAnonymously(auth)).user.uid;say('Firebaseに接続しました。');}catch(e){say(error(e));$('create').disabled=true;$('join').disabled=true;}})();

// 結果画面：ホストが全員を同じルームのロビーへ戻す
$('backLobby').onclick=async()=>{
 if(acting)return;acting=true;$('backLobby').disabled=true;
 try{await runTransaction(db,async t=>{const ref=doc(db,'rooms',roomCode),snap=await t.get(ref);if(!snap.exists())throw Error('ルームがありません。');const r=snap.data();if(r.hostId!==uid||r.phase!=='ended')throw Error('ホストだけが結果画面からロビーに戻せます。');t.update(ref,{phase:'lobby',round:r.round+1,topics:r.topicMode==='custom'?r.topics:newTopics(r.pairCount),finished:{},game:null});});say('ロビーに戻りました。新しいお題が選ばれました。');sound('submit');}
 catch(e){say(error(e));}finally{acting=false;$('backLobby').disabled=false;}
};
// 再戦：ホストが次のラウンドを作成し、そのままお絵描きを開始
$('rematch').onclick=async()=>{
 if(acting)return;acting=true;$('rematch').disabled=true;
 try{await runTransaction(db,async t=>{const ref=doc(db,'rooms',roomCode),snap=await t.get(ref);if(!snap.exists())throw Error('ルームがありません。');const r=snap.data();if(r.hostId!==uid||r.phase!=='ended')throw Error('ホストだけが再戦を開始できます。');t.update(ref,{phase:r.topicMode==='custom'?'prompts':'drawing',round:r.round+1,topics:r.topicMode==='custom'?r.topics:newTopics(r.pairCount),finished:{},game:null});});say('再戦開始！新しいお題でお絵描きしましょう。');sound('submit');}
 catch(e){say(error(e));}finally{acting=false;$('rematch').disabled=false;}
};

// ホストだけがロビーでペア数を変更。2人の画面はFirestoreで同期。
$('pairCount').addEventListener('change', async e=>{
 const n=Number(e.target.value);
 if(!PAIR_OPTIONS.includes(n)||!room||room.hostId!==uid||room.phase!=='lobby'){e.target.value=String(pairCount());return;}
 e.target.disabled=true;
 try{await runTransaction(db,async t=>{
   const ref=doc(db,'rooms',roomCode),snap=await t.get(ref);
   if(!snap.exists())throw Error('ルームがありません。');
   const r=snap.data();
   if(r.hostId!==uid||r.phase!=='lobby')throw Error('ロビーでのみ変更できます。');
   t.update(ref,{pairCount:n,topics:newTopics(n),customReady:true});
 });say(`${n}ペア（${n*2}枚）に設定しました。`);sound('submit');}
 catch(err){say(error(err));e.target.value=String(pairCount());}
 finally{e.target.disabled=room?.hostId!==uid||room?.phase!=='lobby';renderPairChoices();}
});

// STEP 8 POP: カスタム選択ボタン。Firestoreへの保存は従来のchange処理を利用。
const reviewedSettings=new Set();
function renderReview(){if(!room)return;document.querySelectorAll('.setting-section').forEach(el=>{const pending=room.hostId===uid&&room.phase==='lobby'&&!reviewedSettings.has(el.dataset.group);el.classList.toggle('needs-review',pending);el.querySelector('.review-note').classList.toggle('hidden',!pending);});}
function renderPairChoices(){
 const current=pairCount();
 const disabled=!room||room.hostId!==uid||room.phase!=='lobby'||$('pairCount').disabled;
 document.querySelectorAll('#pairChoices .pair-choice').forEach(button=>{
   const active=Number(button.dataset.pairs)===current;
   button.classList.toggle('is-selected',active);
   button.setAttribute('aria-pressed',String(active));
   button.disabled=disabled;
 });
}
document.querySelectorAll('#pairChoices .pair-choice').forEach(button=>button.addEventListener('click',()=>{
 if(button.disabled)return;
 reviewedSettings.add('pairCount');renderReview();
 if(Number(button.dataset.pairs)===pairCount())return;
 $('pairCount').value=button.dataset.pairs;
 document.querySelectorAll('#pairChoices .pair-choice').forEach(b=>b.disabled=true);
 $('pairCount').dispatchEvent(new Event('change',{bubbles:true}));
}));

let resultTimer=null,resultShown=null;
let undoStack=[],redoStack=[],timer=null,deadline=0;
function snapshot(){return ctx.getImageData(0,0,canvas.width,canvas.height);}
function historyButtons(){$('undo').disabled=!undoStack.length;$('redo').disabled=!redoStack.length;}
function remember(){undoStack.push(snapshot());if(undoStack.length>20)undoStack.shift();redoStack=[];historyButtons();}
$('undo').onclick=()=>{if(saving||drawing||!undoStack.length)return;redoStack.push(snapshot());ctx.putImageData(undoStack.pop(),0,0);historyButtons();};
$('redo').onclick=()=>{if(saving||drawing||!redoStack.length)return;undoStack.push(snapshot());ctx.putImageData(redoStack.pop(),0,0);historyButtons();};
for(const color of ['#253044','#ffffff','#e53935','#ff9800','#fdd835','#43a047','#00acc1','#1e88e5','#8e24aa','#ec407a','#795548','#9e9e9e']){const b=document.createElement('button');b.type='button';b.style.backgroundColor=color;b.setAttribute('aria-label',color);b.onclick=()=>{$('color').value=color;$('pen').click();};$('palette').append(b);}
function stopTimer(){clearInterval(timer);timer=null;}
function startTimer(){stopTimer();const seconds=room.drawTime??45;$('timerBox').classList.toggle('hidden',seconds===0);if(!seconds)return;deadline=Date.now()+seconds*1000;$('timerBar').max=seconds;const tick=()=>{const left=Math.max(0,Math.ceil((deadline-Date.now())/1000));$('timerText').textContent=`残り ${left} 秒`;$('timerBar').value=left;$('timerBox').classList.toggle('urgent',left<=10);if(!left&&!saving){stopTimer();$('submit').click();}};timer=setInterval(tick,200);tick();}
let settingsBusy=false,settingsKey='';
function renderSettings(){const host=room.hostId===uid&&room.phase==='lobby';const mode=room.topicMode||'random';$('drawTime').value=String(room.drawTime??45);$('topicMode').value=mode;$('customArea').classList.toggle('hidden',mode!=='custom');for(const id of ['drawTime','topicMode'])$(id).disabled=!host||settingsBusy;document.querySelectorAll('.setting-choice').forEach(b=>{const active=b.dataset.value===$(b.dataset.setting).value;b.classList.toggle('is-selected',active);b.setAttribute('aria-pressed',String(active));b.disabled=!host||settingsBusy;});renderReview();$('start').disabled=settingsBusy;$('start').textContent=mode==='custom'?'お題作成を開始する':'お絵描きを開始する';}
async function updateSettings(make){if(settingsBusy)return;settingsBusy=true;renderSettings();try{await runTransaction(db,async t=>{const ref=doc(db,'rooms',roomCode),snap=await t.get(ref),r=snap.data();if(r.hostId!==uid||r.phase!=='lobby')throw Error('ホストがロビーで変更してください。');t.update(ref,make(r));});say('設定を保存しました。');}catch(e){say(error(e));}finally{settingsBusy=false;renderSettings();}}
$('drawTime').onchange=e=>{const n=Number(e.target.value);updateSettings(()=>({drawTime:n}));};
$('topicMode').onchange=e=>{const mode=e.target.value;updateSettings(r=>({topicMode:mode,customReady:true,topics:newTopics(r.pairCount)}));};

function quota(r,id){const ids=Object.keys(r.players).sort();return Math.floor(r.pairCount/ids.length)+(ids.indexOf(id)<r.pairCount%ids.length?1:0);}
let promptKey='',promptBusy=false;
function renderPrompts(){show('prompts');const key=roomCode+':'+room.round;const done=!!room.finished[uid];if(promptKey!==key){promptKey=key;$('promptInputs').replaceChildren();for(let i=0;i<quota(room,uid);i++){const input=document.createElement('input');input.maxLength=20;input.placeholder=`お題 ${i+1}`;input.setAttribute('aria-label',input.placeholder);$('promptInputs').append(input);}}$('promptInputs').classList.toggle('hidden',done);$('sendPrompts').classList.toggle('hidden',done);$('sendPrompts').disabled=promptBusy;const n=Object.keys(room.finished).length,total=Object.keys(room.players).length;$('promptStatus').textContent=`${done?'提出済み・全員の提出を待っています。':'自由にお題を考えてください。'} (${n}/${total}人)`;$('collectPrompts').classList.toggle('hidden',room.hostId!==uid||n!==total);$('collectPrompts').disabled=promptBusy;}
$('sendPrompts').onclick=async()=>{if(promptBusy||room.phase!=='prompts')return;const ts=[...$('promptInputs').children].map(x=>x.value.trim());if(ts.some(x=>!x||x.length>20)||new Set(ts).size!==ts.length){say('空欄・重複なしで入力してください。');return;}promptBusy=true;renderPrompts();try{await runTransaction(db,async t=>{const ref=doc(db,'rooms',roomCode),r=(await t.get(ref)).data();if(r.phase!=='prompts'||r.finished[uid]||ts.length!==quota(r,uid))throw Error('提出できません。');t.set(doc(ref,'prompts',`${r.round}_${uid}`),{round:r.round,owner:uid,topics:ts});t.update(ref,{finished:{...r.finished,[uid]:true}});});say('お題を提出しました。');}catch(e){say(error(e));}finally{promptBusy=false;if(room.phase==='prompts')renderPrompts();}};
$('collectPrompts').onclick=async()=>{if(promptBusy)return;promptBusy=true;renderPrompts();try{await runTransaction(db,async t=>{const ref=doc(db,'rooms',roomCode),r=(await t.get(ref)).data();if(r.phase!=='prompts'||r.hostId!==uid||Object.keys(r.finished).length!==Object.keys(r.players).length)throw Error('全員の提出を待ってください。');const all=[];for(const id of Object.keys(r.players)){const d=await t.get(doc(ref,'prompts',`${r.round}_${id}`));if(!d.exists()||d.data().topics.length!==quota(r,id))throw Error('お題が不足しています。');all.push(...d.data().topics);}const ts=[...new Set(shuffle(all))];for(const x of newTopics(TOPIC_POOL.length)){if(ts.length===r.pairCount)break;if(!ts.includes(x))ts.push(x);}t.update(ref,{phase:'drawing',topics:shuffle(ts),finished:{}});});say('お絵描きを開始しました。');}catch(e){say(error(e));}finally{promptBusy=false;if(room.phase==='prompts')renderPrompts();}};

document.querySelectorAll('.setting-choice').forEach(b=>b.addEventListener('click',()=>{if(b.disabled)return;const id=b.dataset.setting;reviewedSettings.add(id);renderReview();if($(id).value===b.dataset.value)return;$(id).value=b.dataset.value;$(id).dispatchEvent(new Event('change',{bubbles:true}));}));
