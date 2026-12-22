const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('firebase-adapter.js','utf8');
(async () => {
  for (const stored of ['', 'saved@solotrade.ru', null, 'restored']) {
    let prompted = false, sent, used;
    const window = {
      PORTAL_CONFIG: {apiKey:'mock',authDomain:'mock',projectId:'mock',appId:'mock'},
      location: new URL('https://example.org/app?email=url@solotrade.ru&continueUrl=https://example.org/?email=nested@solotrade.ru'),
      localStorage: {getItem(){if(stored===null) throw Error(); return stored}, removeItem(){}, setItem(){}},
      prompt(){prompted=true; return 'typed@solotrade.ru'}
    };
    const auth = {
      currentUser: stored==='restored'?{email:'user@solotrade.ru',emailVerified:true}:null,
      isSignInWithEmailLink:()=>true,
      async signInWithEmailLink(email){used=email;return {user:{email}}},
      async sendSignInLinkToEmail(email,options){sent=options.url},
      onAuthStateChanged(cb){queueMicrotask(()=>cb(auth.currentUser));return ()=>{}}
    };
    const firebase={apps:[{}],auth:()=>auth,firestore:()=>({}),storage:()=>({})};
    vm.runInNewContext(source,{document:{getElementById:()=>null},window,firebase,URL,URLSearchParams,console});
    await window.portalAuthReady;
    if(stored==='restored'){
      assert.equal(prompted,false);
      assert.equal(used,undefined);
      continue;
    }
    assert.equal(used,stored || 'typed@solotrade.ru');
    assert.equal(prompted,!stored);
    await window.portalSendSignInLink('test@solotrade.ru');
    assert.equal(sent,'https://example.org/app?signIn=1');
  }
  console.log('4 scenarios passed');
})();
